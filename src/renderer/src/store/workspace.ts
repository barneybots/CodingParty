import { create } from 'zustand'
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type Viewport,
  type XYPosition
} from '@xyflow/react'
import {
  DEFAULT_GENERATOR,
  DEFAULT_PREFS,
  NODE_COLORS,
  migrateColor,
  type AgentKind,
  type AgentUsage,
  type BandNodeData,
  type BoardNodeData,
  type BoardUpdate,
  type ClaudeModel,
  type ComfyStatus,
  type EdgeData,
  type FileNodeData,
  type FlowStage,
  type GeneratorEvent,
  type GeneratorNodeData,
  type ImageSetupChoice,
  type ImageSetupProgress,
  type GuardRequest,
  type Partitura,
  type Prefs,
  type GroupNodeData,
  type NoteNodeData,
  type PortalNodeData,
  type Role,
  type Routine,
  type SavedNode,
  type ShapeKind,
  type ShapeNodeData,
  type TerminalHost,
  type TerminalNodeData,
  type Topology,
  type TreeNodeData,
  type WorkspaceFile,
  type WorkspaceMeta
} from '@shared/ipc'
import { t } from '@shared/i18n'
import { terminalSizeFor } from '../agents'
import { applyTheme } from '../components/theme'
import { celebrateBoard, flashNode, flashTaskCard, ghostOut, motionOn } from '../motion'
import type { TeamBlueprint } from '../canvas/teams'

export type TerminalFlowNode = Node<TerminalNodeData, 'terminal'>
export type NoteFlowNode = Node<NoteNodeData, 'note'>
export type GroupFlowNode = Node<GroupNodeData, 'frame'>
export type PortalFlowNode = Node<PortalNodeData, 'portal'>
export type ShapeFlowNode = Node<ShapeNodeData, 'shape'>
export type BoardFlowNode = Node<BoardNodeData, 'board'>
export type BandFlowNode = Node<BandNodeData, 'band'>
export type FileFlowNode = Node<FileNodeData, 'file'>
export type GeneratorFlowNode = Node<GeneratorNodeData, 'generator'>
export type TreeFlowNode = Node<TreeNodeData, 'tree'>
export type AppNode =
  | TerminalFlowNode
  | NoteFlowNode
  | GroupFlowNode
  | PortalFlowNode
  | ShapeFlowNode
  | BoardFlowNode
  | BandFlowNode
  | FileFlowNode
  | GeneratorFlowNode
  | TreeFlowNode

export type DrawTool = 'select' | ShapeKind

export const NOTE_SIZE = { width: 280, height: 220 }
export const GROUP_SIZE = { width: 760, height: 520 }
export const PORTAL_SIZE = { width: 900, height: 600 }
export const BOARD_SIZE = { width: 1060, height: 460 }
export const BAND_SIZE = { width: 1000, height: 560 }
export const FILE_SIZE = { width: 340, height: 260 }
export const GENERATOR_SIZE = { width: 520, height: 780 }
export const TREE_SIZE = { width: 360, height: 520 }
// Caminhos guardados no nó (as imagens continuam na pasta mesmo saindo da lista)
const MAX_GENERATOR_IMAGES = 60
// O estado do ComfyUI é conferido de novo depois disso
const COMFY_STALE_MS = 30_000
const COMFY_STARTING_POLL_MS = 2500
let comfyRequest: Promise<ComfyStatus> | null = null

// Banda de que o terminal faz parte (se fizer)
export function bandOf(nodes: AppNode[], terminalId: string): BandFlowNode | undefined {
  return nodes.find((n): n is BandFlowNode => n.type === 'band' && n.data.members.includes(terminalId))
}

// Membros de uma banda ficam escondidos no canvas (a banda os mostra); os demais terminais, visíveis
function withBandVisibility(nodes: AppNode[]): AppNode[] {
  const inBand = new Set(nodes.flatMap((n) => (n.type === 'band' ? n.data.members : [])))
  return nodes.map((n) => {
    if (n.type !== 'terminal') return n
    const hidden = inBand.has(n.id)
    return Boolean(n.hidden) === hidden ? n : { ...n, hidden, selected: false }
  })
}

// Quem coordena aparece primeiro na lista da banda
const MAESTRO_ROLES = new Set(['cerebro', 'lider', 'regente'])
export function bandOrder(members: TerminalFlowNode[], roles: Role[]): TerminalFlowNode[] {
  const isMaestro = (t: TerminalFlowNode): boolean =>
    MAESTRO_ROLES.has(t.data.roleId ?? '') || Boolean(roles.find((r) => r.id === t.data.roleId)?.coordinatorOnly)
  return [...members.filter(isMaestro), ...members.filter((t) => !isMaestro(t))]
}

// Fluxo padrão de um quadro novo: entrada, três etapas com responsável a escolher, e o fim
export function defaultStages(): FlowStage[] {
  const id = (): string => newId('s')
  const [todo, code, review, test, done] = [id(), id(), id(), id(), id()]
  return [
    { id: todo, name: t('panels.stageTodo') },
    { id: code, name: t('panels.stageCode'), done: t('panels.stageCodeDone') },
    { id: review, name: t('panels.stageReview'), done: t('panels.stageReviewDone'), onFail: code },
    { id: test, name: t('panels.stageTest'), done: t('panels.stageTestDone'), onFail: code },
    { id: done, name: t('panels.stageDone') }
  ]
}
const GROUP_PADDING = 40
const GROUP_HEADER = 44
const PULSE_MS = 1400
const ARRIVAL_MS = 760
const GAP = 40

// Uma linha do painel de atividade. from/to são ids de nós ("voce" = mensagem pelo Composer).
export interface ActivityEntry {
  id: number
  at: number
  from: string
  to: string
  fromTitle: string
  toTitle: string
  kind: 'message' | 'note' | 'portal' | 'task' | 'image' | 'composer'
  summary: string
  // Imagem pronta de um gerador (miniatura no cartão e no painel)
  image?: string
}

// O agente pediu uma imagem que ainda está na fila ou sendo gerada: ele está esperando o
// gerador, não você
export function waitingImage(generating: Record<string, GeneratorEvent>, terminalId: string): boolean {
  return Object.values(generating).some((e) => e.byId === terminalId && (e.state === 'queued' || e.state === 'running'))
}

const MAX_ACTIVITY = 300
let activitySeq = 0

interface Pulse {
  at: number
  from: string
  // Começo da mensagem, que viaja pelo cabo
  text?: string
}

interface DialogState {
  open: boolean
  // Centro do novo nó no canvas; sem valor, usa o centro da tela
  position?: XYPosition
}

export type AgentStatus = 'working' | 'idle'
// Modo foco: painel ao lado do canvas ou a tela toda
export type FocusLayout = 'panel' | 'full'
// Modo Mesa: os agentes em grade, em tamanho real (sem o zoom do canvas)
export type MesaLayout = 'auto' | 'colunas' | 'linhas' | 'destaque'
export interface Mesa {
  // Grupo de onde vieram os agentes (sem grupo: a seleção ou o workspace inteiro)
  groupId?: string
  execution?: { boardId: string; taskId: number }
  title: string
  ids: string[]
  layout: MesaLayout
  // Painel aberto sozinho, ocupando a mesa toda
  max: string | null
}
// Painel lateral à direita: uma aba por vez
export type SidePanel = 'activity' | 'team' | 'economy' | 'brain'

interface WorkspaceState {
  workspaceId: string
  workspaces: WorkspaceMeta[]
  loaded: boolean
  name: string
  nodes: AppNode[]
  edges: Edge[]
  viewport: Viewport
  lastCwd?: string
  lastKind: AgentKind
  lastRoleId?: string
  drafts: Record<string, string>
  roles: Role[]

  // Estado de tela (não é salvo)
  pulses: Record<string, Pulse>
  activity: ActivityEntry[]
  activityUnread: number
  activityOpen: boolean
  teamsDialogOpen: boolean
  status: Record<string, AgentStatus>
  // Desde quando cada agente está no estado atual (para "trabalhando há 3 min")
  statusSince: Record<string, number>
  terminalEpochs: Record<string, number>
  attention: Record<string, true>
  attentionTarget: { workspaceId: string; nodeId: string; taskId?: number } | null
  // Por que parou, quando o próprio agente disse (espera você ou terminou)
  stopReason: Record<string, 'waiting' | 'done'>
  // Terminal aberto grande, fora do canvas (modo foco)
  focused: string | null
  focusLayout: FocusLayout
  mesa: Mesa | null
  // Visão 3D dos andares (o workspace e as cópias dele em git worktrees)
  floorsOverviewOpen: boolean
  // Tela inicial por cima do canvas (os terminais continuam rodando embaixo dela)
  dashboardOpen: boolean
  executionDialogOpen: boolean
  // Workspace que o app abriria ao iniciar, ainda sem carregar: ao abrir na tela inicial, nada
  // liga até a pessoa entrar num workspace (ou fechar a tela inicial)
  pendingWorkspace: WorkspaceMeta | null
  //Quadro com o editor de fluxo aberto
  flowEditor: string | null
  // Grupo sendo salvo como equipe pronta
  saveTeamFrom: string | null
  // Painel lateral com todos os agentes do workspace
  teamPanelOpen: boolean
  // Aba aberta no painel lateral (activityOpen e teamPanelOpen acompanham)
  sidePanel: SidePanel | null
  // Consumo de contexto de cada agente (painel de economia)
  usage: Record<string, AgentUsage>
  // Pedidos da trava de segurança esperando resposta
  guardQueue: GuardRequest[]
  // Andamento de cada gerador de imagens (o último evento) e o estado do ComfyUI
  generating: Record<string, GeneratorEvent>
  comfy: ComfyStatus | null
  comfyCheckedAt: number
  // Janela de instalar a geração de imagens (ComfyUI e modelos)
  imageSetup: { open: boolean; choice?: ImageSetupChoice; autoStart?: boolean; progress?: ImageSetupProgress }
  // Janela de Primeiros passos (agentes instalados)
  onboardingOpen: boolean
  // Partitura sendo exportada (de um grupo ou do workspace) ou aberta
  partituraExport: { groupId?: string } | null
  partituraImport: { partitura: Partitura; path?: string } | null
  newAgentDialog: DialogState
  composerTarget: string | null
  paletteOpen: boolean
  rolesDialogOpen: boolean
  floorDialogOpen: boolean
  // Janela das cópias de segurança do workspace
  backupsDialogOpen: boolean
  promptsDialogOpen: boolean
  routinesDialogOpen: boolean
  landDialogOpen: boolean
  // Rotinas de todos os workspaces (quem roda é o main)
  routines: Routine[]
  settingsOpen: boolean
  prefs: Prefs
  drawTool: DrawTool
  drawColor: string
  floor?: WorkspaceFile['floor']

  hydrate(id: string, ws: WorkspaceFile | null, fallbackName: string): void
  // Nenhum workspace aberto: só a tela inicial (depois de descarregar o que estava aberto)
  closeWorkspace(): void
  toFile(): WorkspaceFile
  topology(): Topology
  setWorkspaces(list: WorkspaceMeta[]): void
  setName(name: string): void
  setRoles(roles: Role[]): void

  onNodesChange(changes: NodeChange<AppNode>[]): void
  onEdgesChange(changes: EdgeChange[]): void
  onConnect(c: Connection): void
  setViewport(v: Viewport): void
  setPositions(positions: Map<string, XYPosition>): void

  addTerminal(opts: {
    title: string
    kind: AgentKind
    cwd: string
    roleId?: string
    delegatedBy?: string
    host?: TerminalHost
    model?: ClaudeModel
    bypass?: boolean
    center: XYPosition
  }): string
  setTerminalModel(id: string, model: ClaudeModel | undefined): void
  setTerminalBypass(id: string, bypass: boolean): void
  setNodeWidth(id: string, width: number): void
  setNodeHeight(id: string, height: number): void
  addNote(center: XYPosition): string
  addBoard(center: XYPosition): string
  // Arquivos soltos no canvas, um ao lado do outro a partir do ponto
  addFiles(paths: string[], at: XYPosition): string[]
  setBoardData(id: string, patch: Partial<BoardNodeData>): void
  addGenerator(center: XYPosition): string
  addTree(center: XYPosition, root: string): string
  setGeneratorData(id: string, patch: Partial<GeneratorNodeData>): void
  applyGeneratorEvent(e: GeneratorEvent): void
  // Confere o ComfyUI (sem force, só se a última conferência for antiga)
  // start: false só confere, sem ligar o ComfyUI (Primeiros passos, janela de instalar)
  refreshComfy(force?: boolean, start?: boolean): Promise<ComfyStatus>
  openImageSetup(choice?: ImageSetupChoice, autoStart?: boolean): void
  setOnboardingOpen(open: boolean): void
  closeImageSetup(): void
  setImageSetupProgress(p: ImageSetupProgress): void
  applyBoardUpdate(u: BoardUpdate): void
  setEdgeData(id: string, data: EdgeData): void
  reverseEdge(id: string): void
  // Liga dois nós (se ainda não estiverem ligados), saindo do lado voltado para o outro
  link(a: string, b: string): void
  addGroup(center: XYPosition): string
  groupSelection(): string | null
  addConductor(groupId: string): string | null
  addTeam(team: TeamBlueprint, center: XYPosition): { groupId: string; ids: Map<string, string> }
  addPortal(center: XYPosition, url?: string): string
  setPortalUrl(id: string, url: string): void
  addShape(shape: ShapeKind, rect: { x: number; y: number; width: number; height: number }, points?: [number, number][]): string
  updateShape(id: string, patch: Partial<ShapeNodeData>): void
  removeNodes(ids: string[]): void
  renameNode(id: string, title: string): void
  setTerminalRole(id: string, roleId: string | undefined): void
  // Descarrega (encerra o processo e guarda o nó) ou traz de volta, continuando a conversa
  setUnloaded(ids: string[], unloaded: boolean): void
  reopenTerminals(ids: string[]): void
  setTerminalFolders(folders: Record<string, string>): void
  // Processos encerrados fora daqui: tira o estado deles e a próxima abertura continua a conversa
  forgetProcesses(ids: string[]): void
  setGroupColor(id: string, color: string): void
  setNoteText(id: string, text: string): void
  appendNote(id: string, text: string): void
  setDraft(id: string, text: string): void

  pulse(from: string, to: string, text?: string): void
  logActivity(entry: Pick<ActivityEntry, 'from' | 'to' | 'kind' | 'summary' | 'image'>): void
  setActivityOpen(open: boolean): void
  setTeamsDialogOpen(open: boolean): void
  setStatus(id: string, status: AgentStatus, notify: boolean, reason?: 'waiting' | 'done'): void
  clearAttention(id: string): void
  setFocused(id: string | null): void
  setFocusLayout(layout: FocusLayout): void
  openMesa(ids: string[], options?: { groupId?: string; title?: string; layout?: MesaLayout; execution?: Mesa['execution'] }): void
  setMesa(patch: Partial<Mesa>): void
  closeMesa(): void
  setFloorsOverviewOpen(open: boolean): void
  setDashboardOpen(open: boolean): void
  setFlowEditor(boardId: string | null): void
  setSaveTeamFrom(groupId: string | null): void
  setTeamPanelOpen(open: boolean): void
  setSidePanel(panel: SidePanel | null): void
  setUsage(report: AgentUsage[]): void
  addGuard(r: GuardRequest): void
  setPartituraExport(request: { groupId?: string } | null): void
  setPartituraImport(request: { partitura: Partitura; path?: string } | null): void
  resolveGuard(id: string): void
  createBand(memberIds: string[], title?: string): string | null
  setBandActive(bandId: string, memberId: string): void
  addToBand(bandId: string, terminalId: string): void
  removeFromBand(bandId: string, terminalId: string): void
  dissolveBand(bandId: string): void

  openNewAgentDialog(position?: XYPosition): void
  closeNewAgentDialog(): void
  openComposer(targetId: string): void
  closeComposer(): void
  setPaletteOpen(open: boolean): void
  setRolesDialogOpen(open: boolean): void
  setFloorDialogOpen(open: boolean): void
  setBackupsDialogOpen(open: boolean): void
  setPromptsDialogOpen(open: boolean): void
  setRoutinesDialogOpen(open: boolean): void
  setLandDialogOpen(open: boolean): void
  setRoutines(routines: Routine[]): void
  setDrawTool(tool: DrawTool): void
  setDrawColor(color: string): void
  setSettingsOpen(open: boolean): void
  setPrefs(patch: Partial<Prefs>): void
}

const newId = (prefix: string): string => `${prefix}-${crypto.randomUUID().slice(0, 8)}`

// Terminais criados agora (não vieram de um workspace salvo): esses começam conversa nova
// em vez de continuar a última da pasta.
const createdThisSession = new Set<string>()
export const wasCreatedThisSession = (id: string): boolean => createdThisSession.has(id)

// Terminais recarregados: o próximo início continua a conversa, mesmo depois de um reinício
const reloading = new Set<string>()
export const takeReloading = (id: string): boolean => reloading.delete(id)

// Primeira tarefa de um terminal criado por outro agente: vai junto na abertura (uma vez só)
const pendingPrompts = new Map<string, string>()
export const setPendingPrompt = (id: string, prompt: string): void => void pendingPrompts.set(id, prompt)
export const takePendingPrompt = (id: string): string | undefined => {
  const prompt = pendingPrompts.get(id)
  pendingPrompts.delete(id)
  return prompt
}

// Ligações feitas agora: o cabo dá um tranco ao nascer (ver NeonEdge)
const justLinked = new Set<string>()
export const takeJustLinked = (id: string): boolean => justLinked.delete(id)

export const nodeSize = (n: AppNode): { width: number; height: number } => ({
  width: n.width ?? n.measured?.width ?? 0,
  height: n.height ?? n.measured?.height ?? 0
})

// Nomes únicos: o nome é como os agentes se chamam na CLI.
function uniqueTitle(base: string, nodes: AppNode[], exceptId?: string): string {
  const taken = new Set(
    nodes.filter((n) => n.id !== exceptId).map((n) => n.data.title.trim().toLowerCase())
  )
  const clean = base.trim() || t('panels.untitled')
  if (!taken.has(clean.toLowerCase())) return clean
  for (let i = 2; ; i++) {
    const candidate = `${clean} ${i}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}

function nextDefaultTitle(prefix: string, nodes: AppNode[]): string {
  return uniqueTitle(`${prefix} ${nodes.filter((n) => n.data.title.startsWith(prefix)).length + 1}`, nodes)
}

export function defaultAgentTitle(nodes: AppNode[]): string {
  return nextDefaultTitle(t('panels.defaultAgent'), nodes)
}

// Procura, em espiral a partir do centro pedido, um lugar onde o nó novo não cubra nenhum outro.
// Grupos e desenhos não contam: um nó pode nascer em cima deles. Devolve o canto superior esquerdo.
// avoidGroups: uma equipe nova (que vem dentro de um grupo) também não pode cair dentro de outro grupo
function freeSpot(
  center: XYPosition,
  size: { width: number; height: number },
  nodes: AppNode[],
  avoidGroups = false
): XYPosition {
  const rects = nodes
    .filter((n) => n.type !== 'shape' && !n.hidden && (avoidGroups || n.type !== 'frame'))
    .map((n) => ({ ...n.position, ...nodeSize(n) }))
  const fits = (x: number, y: number): boolean =>
    rects.every(
      (r) =>
        x + size.width + GAP <= r.x ||
        r.x + r.width + GAP <= x ||
        y + size.height + GAP <= r.y ||
        r.y + r.height + GAP <= y
    )
  const origin = { x: center.x - size.width / 2, y: center.y - size.height / 2 }
  const stepX = (size.width + GAP) / 2
  const stepY = (size.height + GAP) / 2
  for (let ring = 0; ring <= 8; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue
        const x = origin.x + dx * stepX
        const y = origin.y + dy * stepY
        if (fits(x, y)) return { x, y }
      }
    }
  }
  return origin
}

// Grupos ficam atrás de tudo. Desenhos arrastam por qualquer ponto; os demais, pelo cabeçalho.
// Grupos e desenhos salvos com as cores neon antigas ganham a equivalente sóbria.
function withNodeDefaults(n: SavedNode | AppNode): AppNode {
  const color = (n.data as { color?: string }).color
  return {
    ...n,
    ...(color && migrateColor(color) !== color ? { data: { ...n.data, color: migrateColor(color) } } : {}),
    ...(n.type === 'shape' ? {} : { dragHandle: '.node-drag' }),
    ...(n.type === 'frame' ? { zIndex: -1, className: 'group-wrapper' } : {})
  } as AppNode
}

// Terminais inteiramente dentro de um grupo
function terminalsInside(group: AppNode, nodes: AppNode[]): TerminalFlowNode[] {
  const g = { ...group.position, ...nodeSize(group) }
  return nodes.filter((n): n is TerminalFlowNode => {
    if (n.type !== 'terminal') return false
    const s = nodeSize(n)
    return (
      n.position.x >= g.x &&
      n.position.y >= g.y &&
      n.position.x + s.width <= g.x + g.width &&
      n.position.y + s.height <= g.y + g.height
    )
  })
}

export { terminalsInside }

// Tira da mesa os terminais que saíram do canvas (sem nenhum, a mesa fecha)
function withoutMesa(mesa: Mesa | null, gone: Set<string>): Mesa | null {
  if (!mesa) return null
  const ids = mesa.ids.filter((id) => !gone.has(id))
  if (!ids.length) return null
  return { ...mesa, ids, max: gone.has(mesa.max ?? '') ? null : mesa.max }
}

// Onde o terminal está aberto fora do canvas: no modo foco ou na mesa
export function openElsewhere(s: { focused: string | null; mesa: Mesa | null }, id: string): 'focus' | 'mesa' | null {
  if (s.focused === id) return 'focus'
  if (s.mesa?.ids.includes(id)) return 'mesa'
  return null
}

// Ligação nova entre dois nós, saindo do lado voltado para o outro
function edgeBetween(na: AppNode, nb: AppNode): Edge {
  const center = (n: AppNode): XYPosition => ({ x: n.position.x + nodeSize(n).width / 2, y: n.position.y + nodeSize(n).height / 2 })
  const [ca, cb] = [center(na), center(nb)]
  const horizontal = Math.abs(cb.x - ca.x) > Math.abs(cb.y - ca.y)
  return {
    id: newId('e'),
    source: na.id,
    target: nb.id,
    sourceHandle: horizontal ? (cb.x > ca.x ? 'r' : 'l') : cb.y > ca.y ? 'b' : 't',
    targetHandle: horizontal ? (cb.x > ca.x ? 'l' : 'r') : cb.y > ca.y ? 't' : 'b',
    type: 'neon'
  }
}

function toSaved(n: AppNode): SavedNode {
  return { id: n.id, type: n.type, position: n.position, ...nodeSize(n), data: n.data }
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  workspaceId: '',
  workspaces: [],
  loaded: false,
  name: '',
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
  lastKind: 'claude',
  drafts: {},
  roles: [],
  pulses: {},
  activity: [],
  activityUnread: 0,
  activityOpen: false,
  teamsDialogOpen: false,
  status: {},
  statusSince: {},
  terminalEpochs: {},
  attention: {},
  attentionTarget: null,
  stopReason: {},
  focused: null,
  focusLayout: 'panel',
  mesa: null,
  floorsOverviewOpen: false,
  dashboardOpen: false,
  executionDialogOpen: false,
  pendingWorkspace: null,
  flowEditor: null,
  saveTeamFrom: null,
  teamPanelOpen: false,
  sidePanel: null,
  usage: {},
  guardQueue: [],
  generating: {},
  comfy: null,
  comfyCheckedAt: 0,
  imageSetup: { open: false },
  onboardingOpen: false,
  partituraExport: null,
  partituraImport: null,
  newAgentDialog: { open: false },
  composerTarget: null,
  paletteOpen: false,
  rolesDialogOpen: false,
  floorDialogOpen: false,
  backupsDialogOpen: false,
  promptsDialogOpen: false,
  routinesDialogOpen: false,
  landDialogOpen: false,
  routines: [],
  drawTool: 'select',
  drawColor: NODE_COLORS[0],
  settingsOpen: false,
  prefs: DEFAULT_PREFS,

  closeWorkspace() {
    set({
      loaded: false,
      workspaceId: '',
      floor: undefined,
      focused: null,
      mesa: null,
      drawTool: 'select',
      nodes: [],
      edges: [],
      drafts: {},
      composerTarget: null,
      newAgentDialog: { open: false },
      dashboardOpen: true
    })
  },

  hydrate(id, ws, fallbackName) {
    set({
      loaded: true,
      workspaceId: id,
      name: ws?.name ?? fallbackName,
      floor: ws?.floor,
      focused: null,
      mesa: null,
      drawTool: 'select',
      viewport: ws?.viewport ?? { x: 0, y: 0, zoom: 1 },
      lastCwd: ws?.settings.lastCwd,
      lastKind: ws?.settings.lastKind ?? 'claude',
      lastRoleId: ws?.settings.lastRoleId,
      nodes: withBandVisibility((ws?.nodes ?? []).map(withNodeDefaults)),
      edges: (ws?.edges ?? []).map((e) => ({ ...e, type: 'neon' })),
      drafts: ws?.drafts ?? {},
      composerTarget: null,
      newAgentDialog: { open: false }
    })
  },

  toFile() {
    const s = get()
    return {
      version: 1,
      name: s.name,
      viewport: s.viewport,
      nodes: s.nodes.map(toSaved),
      edges: s.edges.map(({ id, source, target, sourceHandle, targetHandle, data }) => ({
        id,
        source,
        target,
        sourceHandle,
        targetHandle,
        ...(data && Object.keys(data).length ? { data: data as EdgeData } : {})
      })),
      drafts: s.drafts,
      settings: { lastCwd: s.lastCwd, lastKind: s.lastKind, lastRoleId: s.lastRoleId },
      ...(s.floor ? { floor: s.floor } : {})
    }
  },

  topology() {
    const { nodes, edges, roles } = get()
    const terminals: Topology['terminals'] = []
    const notes: Topology['notes'] = []
    const portals: Topology['portals'] = []
    const boards: Topology['boards'] = []
    const files: NonNullable<Topology['files']> = []
    const generators: NonNullable<Topology['generators']> = []
    for (const n of nodes) {
      if (n.type === 'terminal') {
        const role = roles.find((r) => r.id === n.data.roleId)?.name
        const remote = n.data.host && n.data.host.type !== 'local' ? n.data.host.type : undefined
        terminals.push({ id: n.id, title: n.data.title, kind: n.data.kind, role, roleId: n.data.roleId, remote, delegatedBy: n.data.delegatedBy })
      } else if (n.type === 'note') {
        notes.push({ id: n.id, title: n.data.title, text: n.data.text })
      } else if (n.type === 'portal') {
        portals.push({ id: n.id, title: n.data.title, url: n.data.url })
      } else if (n.type === 'board') {
        boards.push({ id: n.id, ...n.data })
      } else if (n.type === 'file') {
        files.push({ id: n.id, title: n.data.title, path: n.data.path })
      } else if (n.type === 'tree') {
        files.push({ id: n.id, title: n.data.title, path: n.data.root })
      } else if (n.type === 'generator') {
        const { title, images, prompt, negative, checkpoint, width, height, steps, cfg, seed } = n.data
        generators.push({ id: n.id, title, images: images.slice(0, 3), settings: { prompt, negative, checkpoint, width, height, steps, cfg, seed } })
      }
    }
    const linkOf = (e: Edge): Topology['edges'][number] => {
      const d = (e.data ?? {}) as EdgeData
      return { a: e.source, b: e.target, ...(d.kind === 'comanda' ? { kind: 'comanda' } : {}), ...(d.readOnly ? { readOnly: true } : {}) }
    }
    const membersOf = new Map(nodes.flatMap((n) => (n.type === 'band' ? [[n.id, n.data.members] as const] : [])))
    const expand = (id: string): string[] => membersOf.get(id) ?? [id]
    const links = edges.flatMap((e) => {
      const link = linkOf(e)
      return expand(e.source).flatMap((a) => expand(e.target).filter((b) => b !== a).map((b) => ({ ...link, a, b })))
    })
    return { terminals, notes, portals, boards, files, generators, edges: links }
  },

  setWorkspaces(workspaces) {
    set({ workspaces })
  },

  setName(name) {
    const { workspaceId, workspaces } = get()
    set({ name, workspaces: workspaces.map((w) => (w.id === workspaceId ? { ...w, name } : w)) })
  },

  setRoles(roles) {
    set({ roles })
  },

  onNodesChange(changes) {
    const removed = changes.filter((c) => c.type === 'remove').map((c) => c.id)
    if (removed.length) get().removeNodes(removed)
    const rest = changes.filter((c) => c.type !== 'remove')
    if (rest.length) set({ nodes: applyNodeChanges(rest, get().nodes) })
  },

  onEdgesChange(changes) {
    set({ edges: applyEdgeChanges(changes, get().edges) })
  },

  onConnect(c) {
    if (!c.source || !c.target || c.source === c.target) return
    const already = get().edges.some(
      (e) =>
        (e.source === c.source && e.target === c.target) ||
        (e.source === c.target && e.target === c.source)
    )
    if (already) return
    const id = newId('e')
    justLinked.add(id)
    set({ edges: addEdge({ ...c, id, type: 'neon' }, get().edges) })
  },

  setViewport(viewport) {
    set({ viewport })
  },

  setPositions(positions) {
    set({
      nodes: get().nodes.map((n) => {
        const p = positions.get(n.id)
        return p ? { ...n, position: p } : n
      })
    })
  },

  addTerminal({ title, kind, cwd, roleId, delegatedBy, host, model, bypass, center }) {
    const id = newId('t')
    createdThisSession.add(id)
    const { terminalSize, terminalFontSize } = get().prefs
    const size = terminalSizeFor(kind, terminalSize, terminalFontSize)
    const node = withNodeDefaults({
      id,
      type: 'terminal',
      position: freeSpot(center, size, get().nodes),
      ...size,
      data: {
        title: uniqueTitle(title, get().nodes),
        kind,
        cwd,
        roleId,
        ...(delegatedBy ? { delegatedBy } : {}),
        ...(host && host.type !== 'local' ? { host } : {}),
        ...(kind === 'claude' && model ? { model } : {}),
        ...(bypass ? { bypass: true } : {})
      }
    })
    // A "última pasta" lembrada é sempre do Windows; pastas remotas ficam só no nó
    const isRemote = host !== undefined && host.type !== 'local'
    set({ nodes: [...get().nodes, node], lastCwd: isRemote ? get().lastCwd : cwd, lastKind: kind, lastRoleId: roleId })
    return id
  },

  addFiles(paths, at) {
    const created: AppNode[] = []
    paths.forEach((path, i) => {
      const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path
      created.push(
        withNodeDefaults({
          id: newId('f'),
          type: 'file',
          position: { x: at.x + i * (FILE_SIZE.width + GAP), y: at.y },
          ...FILE_SIZE,
          data: { title: uniqueTitle(name, [...get().nodes, ...created]), path }
        })
      )
    })
    set({ nodes: [...get().nodes.map((n) => ({ ...n, selected: false })), ...created] })
    return created.map((n) => n.id)
  },

  addBoard(center) {
    const id = newId('q')
    const node = withNodeDefaults({
      id,
      type: 'board',
      position: freeSpot(center, BOARD_SIZE, get().nodes),
      ...BOARD_SIZE,
      data: { title: nextDefaultTitle(t('panels.defaultBoard'), get().nodes), stages: defaultStages(), tasks: [], nextId: 1 }
    })
    set({ nodes: [...get().nodes.map((n) => ({ ...n, selected: false })), node] })
    return id
  },

  setBoardData(id, patch) {
    set({
      nodes: get().nodes.map((n) => (n.id === id && n.type === 'board' ? ({ ...n, data: { ...n.data, ...patch } } as AppNode) : n))
    })
  },

  addGenerator(center) {
    const id = newId('i')
    const node = withNodeDefaults({
      id,
      type: 'generator',
      position: freeSpot(center, GENERATOR_SIZE, get().nodes),
      ...GENERATOR_SIZE,
      data: { title: nextDefaultTitle(t('panels.defaultGenerator'), get().nodes), ...DEFAULT_GENERATOR, images: [] }
    })
    set({ nodes: [...get().nodes.map((n) => ({ ...n, selected: false })), node] })
    return id
  },

  addTree(center, root) {
    const id = newId('v')
    const name = root.split(/[\\/]/).filter(Boolean).pop() ?? root
    const node = withNodeDefaults({
      id,
      type: 'tree',
      position: freeSpot(center, TREE_SIZE, get().nodes),
      ...TREE_SIZE,
      data: { title: uniqueTitle(name, get().nodes), root }
    })
    set({ nodes: [...get().nodes.map((n) => ({ ...n, selected: false })), node] })
    return id
  },

  setGeneratorData(id, patch) {
    set({
      nodes: get().nodes.map((n) => (n.id === id && n.type === 'generator' ? { ...n, data: { ...n.data, ...patch } } : n))
    })
  },

  // Imagens prontas entram no começo da lista; o prompt pedido por um agente aparece no nó
  applyGeneratorEvent(e) {
    set({ generating: { ...get().generating, [e.nodeId]: e } })
    const node = get().nodes.find((n): n is GeneratorFlowNode => n.id === e.nodeId && n.type === 'generator')
    if (!node) return
    if (e.state === 'done' && e.images?.length) {
      get().setGeneratorData(e.nodeId, { images: [...e.images, ...node.data.images].slice(0, MAX_GENERATOR_IMAGES) })
    } else if (e.state === 'queued' && e.by && e.prompt !== undefined) {
      get().setGeneratorData(e.nodeId, { prompt: e.prompt })
    }
  },

  refreshComfy(force = false, start = true) {
    const { comfy, comfyCheckedAt } = get()
    if (!force && comfy && Date.now() - comfyCheckedAt < COMFY_STALE_MS) return Promise.resolve(comfy)
    // Vários nós abrindo juntos fazem uma pergunta só
    comfyRequest ??= window.spacepart.generator
      .status(start)
      .then((status) => {
        set({ comfy: status, comfyCheckedAt: Date.now() })
        return status
      })
      .finally(() => {
        comfyRequest = null
        // O app está ligando o ComfyUI: confere de novo até ele responder (ou cair)
        if (get().comfy?.starting) setTimeout(() => void get().refreshComfy(true), COMFY_STARTING_POLL_MS)
      })
    return comfyRequest
  },

  openImageSetup(choice, autoStart = false) {
    // Instalando: só reabre a janela, com o andamento
    const { progress } = get().imageSetup
    set({ imageSetup: progress?.state === 'running' ? { ...get().imageSetup, open: true } : { open: true, choice, autoStart } })
  },

  setOnboardingOpen(onboardingOpen) {
    set({ onboardingOpen })
  },

  closeImageSetup() {
    set({ imageSetup: { ...get().imageSetup, open: false } })
  },

  setImageSetupProgress(progress) {
    set({ imageSetup: { ...get().imageSetup, progress } })
    // Terminou: o ComfyUI e os modelos novos aparecem nos geradores
    if (progress.state === 'done') void get().refreshComfy(true)
  },

  // As tarefas mudam no bus (agentes e ações da interface); aqui só se atualiza o que aparece
  applyBoardUpdate({ workspaceId, boardId, data, restoreStages }) {
    const board = get().nodes.find((n): n is BoardFlowNode => n.id === boardId && n.type === 'board')
    if (!board) return
    const previous = new Map(board.data.tasks.map((task) => [task.id, task]))
    set({
      nodes: get().nodes.map((n) =>
        n.id === boardId && n.type === 'board' ? ({ ...n, data: { ...n.data, tasks: data.tasks, nextId: data.nextId, ...(restoreStages ? { stages: data.stages } : {}) } } as AppNode) : n
      )
    })
    if (!motionOn() || document.hidden || get().dashboardOpen || get().mesa) return
    const lastStage = board.data.stages.at(-1)?.id
    const finished = data.tasks.length > 0 && data.tasks.every((task) => task.stage === lastStage) &&
      data.tasks.some((task) => previous.has(task.id) && previous.get(task.id)?.stage !== lastStage)
    const transfers = data.tasks.flatMap((task) => {
      const old = previous.get(task.id)
      if (!old) return []
      const oldHolder = old.attempt?.holder ?? old.assignee ?? board.data.stages.find((stage) => stage.id === old.stage)?.owner
      const holder = task.attempt?.holder ?? task.assignee ?? board.data.stages.find((stage) => stage.id === task.stage)?.owner
      const moved = old.stage !== task.stage || oldHolder !== holder
      const returned = task.returned && task.returned.at !== old.returned?.at
      const accepted = task.attempt?.state === 'accepted' && old.attempt?.state !== 'accepted'
      const uncertain = task.attempt?.state === 'uncertain' && old.attempt?.state !== 'uncertain'
      if (!moved && !returned && !accepted && !uncertain) return []
      return [{ task, from: oldHolder ?? boardId, to: holder ?? boardId, moved: moved || Boolean(returned),
        signal: returned || uncertain ? 'attention' as const : accepted ? 'accepted' as const : 'transfer' as const }]
    })
    if (finished || transfers.length) requestAnimationFrame(() => {
      if (get().workspaceId !== workspaceId || !get().nodes.some((node) => node.id === boardId)) return
      if (finished) celebrateBoard(boardId)
      for (const { task, from, to, moved, signal } of transfers) {
        flashTaskCard(boardId, task.id, signal)
        if (!moved || from === to) continue
        const label = `#${task.id} ${task.title}`
        const linked = get().edges.some((edge) => (edge.source === from && edge.target === to) || (edge.source === to && edge.target === from))
        if (linked) get().pulse(from, to, label)
        else if (to !== boardId) get().pulse(boardId, to, label)
      }
    })
  },

  setEdgeData(id, data) {
    set({ edges: get().edges.map((e) => (e.id === id ? { ...e, data: { ...(e.data ?? {}), ...data } } : e)) })
  },

  // Inverte a direção (quem manda em quem, numa ligação de comando)
  reverseEdge(id) {
    set({
      edges: get().edges.map((e) =>
        e.id === id
          ? { ...e, source: e.target, target: e.source, sourceHandle: e.targetHandle, targetHandle: e.sourceHandle }
          : e
      )
    })
  },

  link(a, b) {
    const { nodes, edges } = get()
    if (a === b || edges.some((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a))) return
    const [na, nb] = [nodes.find((n) => n.id === a), nodes.find((n) => n.id === b)]
    if (!na || !nb) return
    const edge = edgeBetween(na, nb)
    justLinked.add(edge.id)
    set({ edges: [...edges, edge] })
  },

  addNote(center) {
    const id = newId('n')
    const node = withNodeDefaults({
      id,
      type: 'note',
      position: freeSpot(center, NOTE_SIZE, get().nodes),
      ...NOTE_SIZE,
      data: { title: nextDefaultTitle(t('panels.defaultNote'), get().nodes), text: '' }
    })
    set({ nodes: [...get().nodes, node] })
    return id
  },

  addGroup(center) {
    const id = newId('g')
    const nodes = get().nodes
    const node = withNodeDefaults({
      id,
      type: 'frame',
      position: { x: center.x - GROUP_SIZE.width / 2, y: center.y - GROUP_SIZE.height / 2 },
      ...GROUP_SIZE,
      data: {
        title: nextDefaultTitle(t('panels.defaultGroup'), nodes),
        color: NODE_COLORS[nodes.filter((n) => n.type === 'frame').length % NODE_COLORS.length]
      }
    })
    // Grupos vão para o começo da lista para ficarem atrás dos outros nós
    set({ nodes: [node, ...nodes] })
    return id
  },

  // Cria um grupo em volta dos nós selecionados.
  groupSelection() {
    const nodes = get().nodes
    const selected = nodes.filter((n) => n.selected && n.type !== 'frame')
    if (selected.length === 0) return null
    const minX = Math.min(...selected.map((n) => n.position.x))
    const minY = Math.min(...selected.map((n) => n.position.y))
    const maxX = Math.max(...selected.map((n) => n.position.x + nodeSize(n).width))
    const maxY = Math.max(...selected.map((n) => n.position.y + nodeSize(n).height))
    const id = newId('g')
    const node = withNodeDefaults({
      id,
      type: 'frame',
      position: { x: minX - GROUP_PADDING, y: minY - GROUP_PADDING - GROUP_HEADER },
      width: maxX - minX + GROUP_PADDING * 2,
      height: maxY - minY + GROUP_PADDING * 2 + GROUP_HEADER,
      data: {
        title: nextDefaultTitle(t('panels.defaultGroup'), nodes),
        color: NODE_COLORS[nodes.filter((n) => n.type === 'frame').length % NODE_COLORS.length]
      }
    })
    set({ nodes: [node, ...nodes.map((n) => ({ ...n, selected: false }))] })
    return id
  },

  // Regente: um agente com o papel "regente", dentro do grupo e ligado a todos os terminais dele.
  // O grupo cresce para o primeiro lado livre (direita, baixo, esquerda, cima) para caber o regente.
  addConductor(groupId) {
    const { nodes, lastKind, lastCwd } = get()
    const group = nodes.find((n): n is GroupFlowNode => n.id === groupId && n.type === 'frame')
    if (!group) return null
    const members = terminalsInside(group, nodes)
    const { x, y } = group.position
    const { width: w, height: h } = nodeSize(group)
    const kind: AgentKind = lastKind === 'shell' ? 'claude' : lastKind
    const T = terminalSizeFor(kind, get().prefs.terminalSize, get().prefs.terminalFontSize)
    const inner = GROUP_HEADER + GROUP_PADDING

    // Para cada lado: onde o regente fica e como o grupo fica depois de crescer
    // handles: ponto do regente e ponto dos membros usados nas ligações
    const sides = [
      { handles: ['l', 'r'], pos: { x: x + w, y: y + inner }, box: { x, y, width: w + T.width + GROUP_PADDING, height: Math.max(h, T.height + inner + GROUP_PADDING) } },
      { handles: ['t', 'b'], pos: { x: x + GROUP_PADDING, y: y + h }, box: { x, y, width: Math.max(w, T.width + GROUP_PADDING * 2), height: h + T.height + GROUP_PADDING } },
      { handles: ['r', 'l'], pos: { x: x - T.width - GROUP_PADDING, y: y + inner }, box: { x: x - T.width - GROUP_PADDING * 2, y, width: w + T.width + GROUP_PADDING * 2, height: Math.max(h, T.height + inner + GROUP_PADDING) } },
      { handles: ['b', 't'], pos: { x: x + GROUP_PADDING, y: y - T.height - GROUP_PADDING }, box: { x, y: y - T.height - GROUP_PADDING * 2, width: Math.max(w, T.width + GROUP_PADDING * 2), height: h + T.height + GROUP_PADDING * 2 } }
    ]
    const insideIds = new Set([group.id, ...members.map((m) => m.id)])
    const others = nodes.filter((n) => !insideIds.has(n.id) && n.type !== 'shape' && n.type !== 'frame')
    const free = (pos: XYPosition): boolean =>
      others.every((n) => {
        const s = nodeSize(n)
        return (
          pos.x + T.width + GAP <= n.position.x ||
          n.position.x + s.width + GAP <= pos.x ||
          pos.y + T.height + GAP <= n.position.y ||
          n.position.y + s.height + GAP <= pos.y
        )
      })
    const side = sides.find((s) => free(s.pos)) ?? sides[0]

    const id = newId('t')
    createdThisSession.add(id)
    const conductor = withNodeDefaults({
      id,
      type: 'terminal',
      position: side.pos,
      ...T,
      data: {
        title: uniqueTitle(t('panels.conductorTitle', { group: group.data.title }), nodes),
        kind,
        cwd: members[0]?.data.cwd ?? lastCwd ?? '',
        roleId: 'regente'
      }
    })
    const grown: GroupFlowNode = {
      ...group,
      position: { x: side.box.x, y: side.box.y },
      width: side.box.width,
      height: side.box.height
    }
    const edges: Edge[] = members.map((m) => ({
      id: newId('e'),
      source: id,
      target: m.id,
      sourceHandle: side.handles[0],
      targetHandle: side.handles[1],
      type: 'neon'
    }))
    set({
      nodes: [...nodes.map((n) => (n.id === groupId ? grown : n)), conductor],
      edges: [...get().edges, ...edges]
    })
    return id
  },

  // Cria uma equipe pronta (ver canvas/teams.ts) dentro de um grupo, centrada no ponto pedido.
  addTeam(team, center) {
    let nodes = get().nodes
    const ids = new Map<string, string>()
    const xs = team.items.flatMap((it) => [it.x, it.x + it.width])
    const ys = team.items.flatMap((it) => [it.y, it.y + it.height])
    const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
    // Num lugar livre perto do ponto pedido: a equipe não cai em cima de outra (o grupo dela
    // engoliria os nós que estivessem embaixo)
    const outer = { width: box.w + GROUP_PADDING * 2, height: box.h + GROUP_PADDING * 2 + GROUP_HEADER }
    const spot = freeSpot(center, outer, nodes, true)
    const dx = spot.x + GROUP_PADDING - box.x
    const dy = spot.y + GROUP_PADDING + GROUP_HEADER - box.y

    const created: AppNode[] = []
    for (const it of team.items) {
      const prefix = { terminal: 't', note: 'n', portal: 'p', board: 'q', generator: 'i' }[it.type]
      const id = newId(prefix)
      if (it.type === 'terminal') createdThisSession.add(id)
      ids.set(it.key, id)
      const node = withNodeDefaults({
        id,
        type: it.type,
        position: { x: it.x + dx, y: it.y + dy },
        width: it.width,
        height: it.height,
        data: { ...it.data, title: uniqueTitle(it.data.title, [...nodes, ...created]) }
      } as SavedNode)
      created.push(node)
    }

    // Responsáveis das etapas de um quadro vêm como a key do membro: viram o id criado
    for (const n of created) {
      if (n.type !== 'board') continue
      n.data = { ...n.data, stages: n.data.stages.map((st) => (st.owner ? { ...st, owner: ids.get(st.owner) } : st)) }
    }

    const edges: Edge[] = team.links.map(([a, b, data]) => {
      const [na, nb] = [created.find((n) => n.id === ids.get(a))!, created.find((n) => n.id === ids.get(b))!]
      return { ...edgeBetween(na, nb), ...(data ? { data } : {}) }
    })

    const groupId = newId('g')
    const group = withNodeDefaults({
      id: groupId,
      type: 'frame',
      position: { x: box.x + dx - GROUP_PADDING, y: box.y + dy - GROUP_PADDING - GROUP_HEADER },
      width: box.w + GROUP_PADDING * 2,
      height: box.h + GROUP_PADDING * 2 + GROUP_HEADER,
      data: {
        title: uniqueTitle(team.name, nodes),
        color: NODE_COLORS[nodes.filter((n) => n.type === 'frame').length % NODE_COLORS.length]
      }
    })
    nodes = [group, ...nodes.map((n) => ({ ...n, selected: false })), ...created]
    set({ nodes, edges: [...get().edges, ...edges] })
    return { groupId, ids }
  },

  addPortal(center, url = '') {
    const id = newId('p')
    const node = withNodeDefaults({
      id,
      type: 'portal',
      position: freeSpot(center, PORTAL_SIZE, get().nodes),
      ...PORTAL_SIZE,
      data: { title: nextDefaultTitle(t('panels.defaultPortal'), get().nodes), url }
    })
    set({ nodes: [...get().nodes, node] })
    return id
  },

  setPortalUrl(id, url) {
    set({
      nodes: get().nodes.map((n) => (n.id === id && n.type === 'portal' ? { ...n, data: { ...n.data, url } } : n))
    })
  },

  addShape(shape, rect, points) {
    const id = newId('s')
    const node = withNodeDefaults({
      id,
      type: 'shape',
      position: { x: rect.x, y: rect.y },
      width: rect.width,
      height: rect.height,
      data: {
        shape,
        color: get().drawColor,
        title: nextDefaultTitle(t('panels.defaultShape'), get().nodes),
        ...(points ? { points } : {}),
        ...(shape === 'text' ? { text: '' } : {})
      }
    })
    set({ nodes: [...get().nodes.map((n) => ({ ...n, selected: false })), { ...node, selected: true }] })
    return id
  },

  updateShape(id, patch) {
    set({
      nodes: get().nodes.map((n) => (n.id === id && n.type === 'shape' ? { ...n, data: { ...n.data, ...patch } } : n))
    })
  },

  removeNodes(ids) {
    // Apagar uma banda não apaga os agentes: eles voltam ao canvas
    for (const id of ids) if (get().nodes.some((n) => n.id === id && n.type === 'band')) get().dissolveBand(id)
    const gone = new Set(ids)
    for (const id of ids) ghostOut(id)
    const drafts = { ...get().drafts }
    for (const n of get().nodes) {
      if (!gone.has(n.id)) continue
      // Gerador apagado: o que estava na fila dele para
      if (n.type === 'generator') window.spacepart.generator.cancel(n.id)
      if (n.type !== 'terminal') continue
      window.spacepart.pty.kill(n.id)
      delete drafts[n.id]
    }
    const remaining = get()
      .nodes.filter((n) => !gone.has(n.id))
      .map((n) => {
        if (n.type !== 'band' || !n.data.members.some((m) => gone.has(m))) return n
        const members = n.data.members.filter((m) => !gone.has(m))
        return { ...n, data: { ...n.data, members, active: gone.has(n.data.active ?? '') ? members[0] : n.data.active } } as AppNode
      })
      .filter((n) => n.type !== 'band' || n.data.members.length > 0)
    set({
      nodes: remaining,
      edges: get().edges.filter((e) => !gone.has(e.source) && !gone.has(e.target)),
      drafts,
      focused: gone.has(get().focused ?? '') ? null : get().focused,
      mesa: withoutMesa(get().mesa, gone),
      composerTarget: gone.has(get().composerTarget ?? '') ? null : get().composerTarget
    })
  },

  renameNode(id, title) {
    const nodes = get().nodes
    const unique = uniqueTitle(title, nodes, id)
    set({
      nodes: nodes.map((n) => (n.id === id ? ({ ...n, data: { ...n.data, title: unique } } as AppNode) : n))
    })
  },

  setTerminalRole(id, roleId) {
    set({
      nodes: get().nodes.map((n) =>
        n.id === id && n.type === 'terminal' ? { ...n, data: { ...n.data, roleId } } : n
      )
    })
  },

  setTerminalFolders(folders) {
    set({ nodes: get().nodes.map((node) => node.type === 'terminal' && Object.hasOwn(folders, node.id)
      ? { ...node, data: { ...node.data, cwd: folders[node.id] } } : node) })
  },

  reopenTerminals(ids) {
    const terminals = get().nodes.filter((node) => node.type === 'terminal' && ids.includes(node.id)).map((node) => node.id)
    if (!terminals.length) return
    get().setUnloaded(terminals, false)
    const terminalEpochs = { ...get().terminalEpochs }
    for (const id of terminals) terminalEpochs[id] = (terminalEpochs[id] ?? 0) + 1
    set({ terminalEpochs })
  },

  setUnloaded(ids, unloaded) {
    const targets = new Set(ids)
    if (unloaded) {
      for (const id of ids) window.spacepart.pty.kill(id)
      get().forgetProcesses(ids)
    } else for (const id of ids) reloading.add(id)
    const { focused, mesa } = get()
    set({
      nodes: get().nodes.map((n) => (n.type === 'terminal' && targets.has(n.id) ? { ...n, data: { ...n.data, unloaded: unloaded || undefined } } : n)),
      focused: unloaded && targets.has(focused ?? '') ? null : focused,
      mesa: unloaded ? withoutMesa(mesa, targets) : mesa
    })
  },

  forgetProcesses(ids) {
    const [status, statusSince, attention] = [{ ...get().status }, { ...get().statusSince }, { ...get().attention }]
    for (const id of ids) {
      delete status[id]
      delete statusSince[id]
      delete attention[id]
      createdThisSession.delete(id)
    }
    set({ status, statusSince, attention })
  },

  setNodeWidth(id, width) {
    set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, width } : n)) })
  },

  setNodeHeight(id, height) {
    set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, height } : n)) })
  },

  setTerminalBypass(id, bypass) {
    set({
      nodes: get().nodes.map((n) => {
        if (n.id !== id || n.type !== 'terminal') return n
        const data = { ...n.data }
        if (bypass) data.bypass = true
        else delete data.bypass
        return { ...n, data }
      })
    })
  },

  setTerminalModel(id, model) {
    set({
      nodes: get().nodes.map((n) =>
        n.id === id && n.type === 'terminal' ? { ...n, data: { ...n.data, model } } : n
      )
    })
  },

  // Cor de um grupo ou de uma nota (nas notas, o tom do cartão)
  setGroupColor(id, color) {
    set({
      nodes: get().nodes.map((n) => (n.id === id && (n.type === 'frame' || n.type === 'note') ? ({ ...n, data: { ...n.data, color } } as AppNode) : n))
    })
  },

  setNoteText(id, text) {
    set({
      nodes: get().nodes.map((n) => (n.id === id && n.type === 'note' ? { ...n, data: { ...n.data, text } } : n))
    })
  },

  appendNote(id, text) {
    const note = get().nodes.find((n): n is NoteFlowNode => n.id === id && n.type === 'note')
    if (!note) return
    get().setNoteText(id, note.data.text ? `${note.data.text}\n${text}` : text)
  },

  setDraft(id, text) {
    const drafts = { ...get().drafts }
    if (text) drafts[id] = text
    else delete drafts[id]
    set({ drafts })
  },

  logActivity({ from, to, kind, summary, image }) {
    const { nodes, activity, activityOpen, activityUnread } = get()
    // Guarda os nomes do momento (o nó pode ser renomeado ou apagado depois)
    const titleOf = (id: string): string => (id === 'voce' ? t('panels.you') : nodes.find((n) => n.id === id)?.data.title ?? '?')
    const entry: ActivityEntry = {
      id: ++activitySeq,
      at: Date.now(),
      from,
      to,
      fromTitle: titleOf(from),
      toTitle: titleOf(to),
      kind,
      summary: summary.replace(/\s+/g, ' ').trim().slice(0, 500),
      ...(image ? { image } : {})
    }
    set({
      activity: [entry, ...activity].slice(0, MAX_ACTIVITY),
      activityUnread: activityOpen ? 0 : activityUnread + 1
    })
  },

  setActivityOpen(open) {
    const { sidePanel } = get()
    get().setSidePanel(open ? 'activity' : sidePanel === 'activity' ? null : sidePanel)
  },

  setTeamsDialogOpen(teamsDialogOpen) {
    set({ teamsDialogOpen })
  },

  pulse(from, to, text) {
    const edge = get().edges.find(
      (e) => (e.source === from && e.target === to) || (e.source === to && e.target === from)
    )
    if (!edge) return
    const at = Date.now()
    set({ pulses: { ...get().pulses, [edge.id]: { at, from, text } } })
    // A luz chega ao destino quase no fim da viagem da mensagem pela ligação
    flashNode(bandOf(get().nodes, to)?.id ?? to, ARRIVAL_MS)
    setTimeout(() => {
      if (get().pulses[edge.id]?.at !== at) return
      const { [edge.id]: _, ...rest } = get().pulses
      set({ pulses: rest })
    }, PULSE_MS)
  },

  setStatus(id, status, notify, reason) {
    const stopReason = { ...get().stopReason }
    if (status === 'idle' && reason) stopReason[id] = reason
    else delete stopReason[id]
    const attention = { ...get().attention }
    if (status === 'working') delete attention[id]
    // Pede atenção se parou depois de trabalhar e você não está olhando para ele
    const focusedTerminal = document.activeElement?.closest<HTMLElement>('[data-terminal-id]')?.dataset.terminalId
    // Parou porque pediu uma imagem e está esperando o gerador: não é com você
    const onImage = waitingImage(get().generating, id)
    if (status === 'idle' && notify && !onImage && (focusedTerminal !== id || !document.hasFocus())) attention[id] = true
    const statusSince = get().status[id] === status ? get().statusSince : { ...get().statusSince, [id]: Date.now() }
    set({ status: { ...get().status, [id]: status }, statusSince, attention, stopReason })
  },

  clearAttention(id) {
    if (!get().attention[id]) return
    const { [id]: _, ...rest } = get().attention
    set({ attention: rest })
  },

  setFocused(focused) {
    // Terminal que está na mesa: "abrir grande" é ocupar a mesa toda
    const mesa = get().mesa
    if (focused && mesa?.ids.includes(focused)) {
      set({ mesa: { ...mesa, max: focused } })
      get().clearAttention(focused)
      return
    }
    set({ focused })
    if (focused) get().clearAttention(focused)
  },

  setFocusLayout(focusLayout) {
    set({ focusLayout })
  },

  // O mesmo processo não pode estar em dois lugares: abrir a mesa fecha o modo foco
  openMesa(ids, options = {}) {
    const terminals = new Set(get().nodes.filter((n) => n.type === 'terminal').map((n) => n.id))
    const valid = [...new Set(ids)].filter((id) => terminals.has(id))
    if (!valid.length && !options.execution) return
    set({
      focused: null,
      mesa: {
        groupId: options.groupId,
        execution: options.execution,
        title: options.title ?? t('panels.mesa'),
        ids: valid,
        layout: options.layout ?? 'auto',
        max: null
      }
    })
    for (const id of valid) get().clearAttention(id)
  },

  setMesa(patch) {
    const mesa = get().mesa
    if (mesa) set({ mesa: { ...mesa, ...patch } })
  },

  closeMesa() {
    set({ mesa: null })
  },

  setFloorsOverviewOpen(floorsOverviewOpen) {
    set({ floorsOverviewOpen })
  },

  setDashboardOpen(dashboardOpen) {
    // Ao abrir, sai das telas que cobrem o canvas e das ferramentas que estavam em uso
    if (dashboardOpen) set({ dashboardOpen, focused: null, mesa: null, floorsOverviewOpen: false, flowEditor: null, composerTarget: null, drawTool: 'select' })
    else set({ dashboardOpen })
  },

  setFlowEditor(flowEditor) {
    set({ flowEditor })
  },

  setSaveTeamFrom(saveTeamFrom) {
    set({ saveTeamFrom })
  },

  setTeamPanelOpen(open) {
    const { sidePanel } = get()
    get().setSidePanel(open ? 'team' : sidePanel === 'team' ? null : sidePanel)
  },

  // Os painéis ocupam o mesmo lado: abrir um fecha o outro
  setSidePanel(sidePanel) {
    set({
      sidePanel,
      activityOpen: sidePanel === 'activity',
      teamPanelOpen: sidePanel === 'team',
      ...(sidePanel === 'activity' ? { activityUnread: 0 } : {})
    })
  },

  setPartituraExport(partituraExport) {
    set({ partituraExport })
  },

  setPartituraImport(partituraImport) {
    set({ partituraImport })
  },

  addGuard(r) {
    set({ guardQueue: [...get().guardQueue.filter((g) => g.id !== r.id), r] })
  },

  resolveGuard(id) {
    set({ guardQueue: get().guardQueue.filter((g) => g.id !== id) })
  },

  setUsage(report) {
    set({ usage: Object.fromEntries(report.map((u) => [u.id, u])) })
  },

  createBand(memberIds, title) {
    const nodes = get().nodes
    const terminals = memberIds
      .map((id) => nodes.find((n): n is TerminalFlowNode => n.id === id && n.type === 'terminal'))
      .filter((t): t is TerminalFlowNode => Boolean(t))
    if (terminals.length === 0) return null
    const ids = terminals.map((t) => t.id)
    // Quem já estava noutra banda sai dela
    const cleaned = nodes
      .map((n) => (n.type === 'band' ? ({ ...n, data: { ...n.data, members: n.data.members.filter((m) => !ids.includes(m)) } } as AppNode) : n))
      .filter((n) => n.type !== 'band' || n.data.members.length > 0)
    const x = Math.min(...terminals.map((t) => t.position.x))
    const y = Math.min(...terminals.map((t) => t.position.y))
    const ordered = bandOrder(terminals, get().roles)
    const id = newId('b')
    const band = withNodeDefaults({
      id,
      type: 'band',
      position: { x, y },
      ...BAND_SIZE,
      data: { title: uniqueTitle(title ?? nextDefaultTitle(t('panels.defaultBand'), nodes), nodes), members: ordered.map((t) => t.id), active: ordered[0].id }
    })
    set({
      nodes: withBandVisibility([...cleaned.map((n) => ({ ...n, selected: false })), band]),
      focused: ids.includes(get().focused ?? '') ? null : get().focused
    })
    return id
  },

  setBandActive(bandId, memberId) {
    set({
      nodes: get().nodes.map((n) =>
        n.id === bandId && n.type === 'band' && n.data.members.includes(memberId) ? ({ ...n, data: { ...n.data, active: memberId } } as AppNode) : n
      )
    })
    get().clearAttention(memberId)
  },

  addToBand(bandId, terminalId) {
    const nodes = get().nodes
    if (!nodes.some((n) => n.id === terminalId && n.type === 'terminal')) return
    const updated = nodes
      .map((n) => {
        if (n.type !== 'band') return n
        const members = n.data.members.filter((m) => m !== terminalId)
        return { ...n, data: { ...n.data, members: n.id === bandId ? [...members, terminalId] : members } } as AppNode
      })
      .filter((n) => n.type !== 'band' || n.data.members.length > 0)
    set({ nodes: withBandVisibility(updated) })
  },

  // Sai da banda e volta a ser um terminal no canvas, ao lado dela
  removeFromBand(bandId, terminalId) {
    const nodes = get().nodes
    const band = nodes.find((n): n is BandFlowNode => n.id === bandId && n.type === 'band')
    if (!band) return
    const members = band.data.members.filter((m) => m !== terminalId)
    if (members.length === 0) return get().dissolveBand(bandId)
    const term = nodes.find((n) => n.id === terminalId)
    const spot = term ? freeSpot({ x: band.position.x + nodeSize(band).width + 400, y: band.position.y + 200 }, nodeSize(term), nodes) : undefined
    set({
      nodes: withBandVisibility(
        nodes.map((n) => {
          if (n.id === bandId) return { ...n, data: { ...band.data, members, active: band.data.active === terminalId ? members[0] : band.data.active } } as AppNode
          if (n.id === terminalId && spot) return { ...n, position: spot }
          return n
        })
      )
    })
  },

  // Desfaz a banda: os terminais voltam ao canvas, lado a lado onde ela estava
  dissolveBand(bandId) {
    const nodes = get().nodes
    const band = nodes.find((n): n is BandFlowNode => n.id === bandId && n.type === 'band')
    if (!band) return
    let x = band.position.x
    const places = new Map<string, XYPosition>()
    for (const id of band.data.members) {
      const t = nodes.find((n) => n.id === id)
      if (!t) continue
      places.set(id, { x, y: band.position.y })
      x += nodeSize(t).width + GAP
    }
    set({
      nodes: withBandVisibility(
        nodes.filter((n) => n.id !== bandId).map((n) => (places.has(n.id) ? { ...n, position: places.get(n.id)! } : n))
      )
    })
  },

  openNewAgentDialog(position) {
    set({ newAgentDialog: { open: true, position } })
  },

  closeNewAgentDialog() {
    set({ newAgentDialog: { open: false } })
  },

  openComposer(targetId) {
    set({ composerTarget: targetId })
  },

  closeComposer() {
    set({ composerTarget: null })
  },

  setPaletteOpen(paletteOpen) {
    set({ paletteOpen })
  },

  setRolesDialogOpen(rolesDialogOpen) {
    set({ rolesDialogOpen })
  },

  setBackupsDialogOpen(backupsDialogOpen) {
    set({ backupsDialogOpen })
  },

  setPromptsDialogOpen(promptsDialogOpen) {
    set({ promptsDialogOpen })
  },

  setRoutinesDialogOpen(routinesDialogOpen) {
    set({ routinesDialogOpen })
  },

  setLandDialogOpen(landDialogOpen) {
    set({ landDialogOpen })
  },

  setRoutines(routines) {
    set({ routines })
  },

  setFloorDialogOpen(floorDialogOpen) {
    set({ floorDialogOpen })
  },

  setDrawTool(drawTool) {
    set({ drawTool })
  },

  setSettingsOpen(settingsOpen) {
    set({ settingsOpen })
  },

  setPrefs(patch) {
    const prefs = { ...get().prefs, ...patch }
    if (patch.theme || patch.accent) applyTheme(prefs.theme, prefs.accent)
    set({ prefs })
    window.spacepart.prefs.set(patch)
  },

  setDrawColor(drawColor) {
    set({ drawColor })
  }
}))
