import { create } from 'zustand'
import {
  DEFAULT_GENERATOR,
  DEFAULT_PREFS,
  type ActivityEntry,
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
  type GuardRequest,
  type ImageSetupChoice,
  type ImageSetupProgress,
  type NoteNodeData,
  type Partitura,
  type PortalNodeData,
  type Prefs,
  type ProjectView,
  type Role,
  type Routine,
  type SavedEdge,
  type TerminalHost,
  type TerminalNodeData,
  type Topology,
  type TreeNodeData,
  type WorkspaceFile,
  type WorkspaceMeta
} from '@shared/ipc'
import { t } from '@shared/i18n'
import { appendLine, buildTopology, hasEntry, maestrosFirst, MAX_GENERATOR_IMAGES, uniqueName } from '@shared/project'
import { applyTheme } from '../components/theme'
import type { TeamBlueprint } from '../teams/blueprint'

// O projeto aberto (o que ele tem e quem alcança o quê) e o que a tela precisa saber dele agora

interface Item<Type extends string, Data> { id: string; type: Type; data: Data }
export type TerminalFlowNode = Item<'terminal', TerminalNodeData>
export type NoteFlowNode = Item<'note', NoteNodeData>
export type PortalFlowNode = Item<'portal', PortalNodeData>
export type BoardFlowNode = Item<'board', BoardNodeData>
export type BandFlowNode = Item<'band', BandNodeData>
export type FileFlowNode = Item<'file', FileNodeData>
export type GeneratorFlowNode = Item<'generator', GeneratorNodeData>
export type TreeFlowNode = Item<'tree', TreeNodeData>
export type AppNode =
  | TerminalFlowNode
  | NoteFlowNode
  | PortalFlowNode
  | BoardFlowNode
  | BandFlowNode
  | FileFlowNode
  | GeneratorFlowNode
  | TreeFlowNode

type NodeOf<T extends AppNode['type']> = Extract<AppNode, { type: T }>

// O estado do ComfyUI é conferido de novo depois disso
const COMFY_STALE_MS = 30_000
const COMFY_STARTING_POLL_MS = 2500
let comfyRequest: Promise<ComfyStatus> | null = null

const MAX_ACTIVITY = 300

// Fluxo padrão de um quadro novo
function defaultStages(): FlowStage[] {
  const [doing, review, done] = [newId('s'), newId('s'), newId('s')]
  return [
    { id: doing, name: t('panels.stageDoing') },
    { id: review, name: t('panels.stageReview'), onFail: doing },
    { id: done, name: t('panels.stageDone') }
  ]
}

// O agente pediu uma imagem que ainda está na fila ou sendo gerada: ele espera o gerador, não você
const waitingImage = (generating: Record<string, GeneratorEvent>, terminalId: string): boolean =>
  Object.values(generating).some((e) => e.byId === terminalId && (e.state === 'queued' || e.state === 'running'))

export type AgentStatus = 'working' | 'idle'

interface WorkspaceState {
  workspaceId: string
  workspaces: WorkspaceMeta[]
  loaded: boolean
  name: string
  nodes: AppNode[]
  edges: SavedEdge[]
  lastCwd?: string
  lastKind: AgentKind
  lastRoleId?: string
  drafts: Record<string, string>
  // Aba, divisórias e destino, guardados com o projeto
  view: ProjectView
  roles: Role[]
  floor?: WorkspaceFile['floor']

  // Estado de tela (não é salvo com o projeto)
  activity: ActivityEntry[]
  status: Record<string, AgentStatus>
  terminalEpochs: Record<string, number>
  attention: Record<string, true>
  attentionTarget: { workspaceId: string; nodeId: string; taskId?: number } | null
  // Por que parou, quando o próprio agente disse (espera você ou terminou)
  stopReason: Record<string, 'waiting' | 'done'>
  // Projeto que o app abriria ao iniciar: nada liga até a pessoa entrar nele
  pendingWorkspace: WorkspaceMeta | null
  // Consumo de contexto de cada agente
  usage: Record<string, AgentUsage>
  // Pedidos da trava de segurança esperando resposta
  guardQueue: GuardRequest[]
  // Andamento de cada gerador de imagens (o último evento) e o estado do ComfyUI
  generating: Record<string, GeneratorEvent>
  comfy: ComfyStatus | null
  comfyCheckedAt: number
  // Janela de instalar a geração de imagens (ComfyUI e modelos)
  imageSetup: { open: boolean; choice?: ImageSetupChoice; autoStart?: boolean; progress?: ImageSetupProgress }
  // Rotinas de todos os projetos (quem roda é o motor)
  routines: Routine[]
  prefs: Prefs

  // Janelas abertas
  executionDialogOpen: boolean
  teamsDialogOpen: boolean
  flowEditor: string | null
  partituraExport: { groupId?: string } | null
  partituraImport: { partitura: Partitura; path?: string } | null
  rolesDialogOpen: boolean
  floorDialogOpen: boolean
  backupsDialogOpen: boolean
  promptsDialogOpen: boolean
  routinesDialogOpen: boolean
  landDialogOpen: boolean
  settingsOpen: boolean

  hydrate(id: string, ws: WorkspaceFile | null, fallbackName: string): void
  // Nenhum projeto aberto: só a tela inicial (depois de descarregar o que estava aberto)
  closeWorkspace(): void
  toFile(): WorkspaceFile
  topology(): Topology
  setWorkspaces(list: WorkspaceMeta[]): void
  setName(name: string): void
  setRoles(roles: Role[]): void

  addTerminal(opts: {
    title: string
    kind: AgentKind
    cwd: string
    roleId?: string
    delegatedBy?: string
    host?: TerminalHost
    model?: ClaudeModel
    bypass?: boolean
  }): string
  setTerminalModel(id: string, model: ClaudeModel | undefined): void
  patchTerminal(id: string, patch: Partial<TerminalNodeData>): void
  setTerminalBypass(id: string, bypass: boolean): void
  setTerminalRole(id: string, roleId: string | undefined): void
  setTerminalFolders(folders: Record<string, string>): void
  addNote(): string
  addBoard(): string
  addGenerator(): string
  addPortal(url?: string): string
  addFiles(paths: string[]): string[]
  addTree(root: string): string
  setBoardData(id: string, patch: Partial<BoardNodeData>): void
  setGeneratorData(id: string, patch: Partial<GeneratorNodeData>): void
  setPortalUrl(id: string, url: string): void
  setNoteText(id: string, text: string): void
  appendNote(id: string, text: string): void
  renameNode(id: string, title: string): void
  removeNodes(ids: string[]): void
  // Cria os itens de uma equipe pronta e junta os agentes dela
  addTeam(team: TeamBlueprint): { teamId: string | null; ids: Map<string, string> }
  createBand(memberIds: string[], title?: string): string | null
  addToBand(bandId: string, terminalId: string): void
  removeFromBand(bandId: string, terminalId: string): void
  dissolveBand(bandId: string): void

  // Descarrega (encerra o processo e guarda o agente) ou traz de volta, continuando a conversa
  setUnloaded(ids: string[], unloaded: boolean): void
  // Liga de novo, continuando a conversa; com fresh, começa uma nova
  reopenTerminals(ids: string[], fresh?: boolean): void
  // Processos encerrados fora daqui: tira o estado deles e a próxima abertura continua a conversa
  forgetProcesses(ids: string[]): void

  applyBoardUpdate(u: BoardUpdate): void
  applyGeneratorEvent(e: GeneratorEvent): void
  // Confere o ComfyUI (sem force, só se a última conferência for antiga)
  // start: false só confere, sem ligar o ComfyUI
  refreshComfy(force?: boolean, start?: boolean): Promise<ComfyStatus>
  openImageSetup(choice?: ImageSetupChoice, autoStart?: boolean): void
  closeImageSetup(): void
  setImageSetupProgress(p: ImageSetupProgress): void
  setDraft(id: string, text: string): void
  setView(patch: ProjectView): void
  logActivity(entry: Pick<ActivityEntry, 'from' | 'to' | 'kind' | 'summary'>): void
  addActivity(entry: ActivityEntry): void
  setStatus(id: string, status: AgentStatus, notify: boolean, reason?: 'waiting' | 'done'): void
  clearAttention(id: string): void
  setUsage(report: AgentUsage[]): void
  addGuard(r: GuardRequest): void
  resolveGuard(id: string): void
  setRoutines(routines: Routine[]): void
  setPrefs(patch: Partial<Prefs>): void

  setTeamsDialogOpen(open: boolean): void
  setFlowEditor(boardId: string | null): void
  setPartituraExport(request: { groupId?: string } | null): void
  setPartituraImport(request: { partitura: Partitura; path?: string } | null): void
  setRolesDialogOpen(open: boolean): void
  setFloorDialogOpen(open: boolean): void
  setBackupsDialogOpen(open: boolean): void
  setPromptsDialogOpen(open: boolean): void
  setRoutinesDialogOpen(open: boolean): void
  setLandDialogOpen(open: boolean): void
  setSettingsOpen(open: boolean): void
}

export const newId = (prefix: string): string => `${prefix}-${crypto.randomUUID().slice(0, 8)}`

// Agentes criados agora (não vieram de um projeto salvo): começam conversa nova em vez de
// continuar a última da pasta
const createdThisSession = new Set<string>()

// Agentes recarregados: o próximo início continua a conversa, mesmo depois de um reinício
const reloading = new Set<string>()

// Ao reabrir o app, o agente continua a conversa; o novo ou reiniciado começa do zero
export function startsFresh(id: string, restarted = false): boolean {
  if (reloading.delete(id)) return false
  return restarted || createdThisSession.has(id)
}

// Primeira tarefa de um agente: vai junto na abertura (uma vez só)
const pendingPrompts = new Map<string, string>()
export const setPendingPrompt = (id: string, prompt: string): void => void pendingPrompts.set(id, prompt)
export const takePendingPrompt = (id: string): string | undefined => {
  const prompt = pendingPrompts.get(id)
  pendingPrompts.delete(id)
  return prompt
}

// Nomes únicos: o nome é como os agentes se chamam na CLI
const uniqueTitle = (base: string, nodes: AppNode[], exceptId?: string): string =>
  uniqueName(base.trim() || t('panels.untitled'), nodes.filter((n) => n.id !== exceptId).map((n) => n.data.title))

const nextTitle = (prefix: string, nodes: AppNode[]): string =>
  uniqueTitle(`${prefix} ${nodes.filter((n) => n.data.title.startsWith(prefix)).length + 1}`, nodes)

const fileName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path

const KNOWN = new Set<string>(['terminal', 'note', 'portal', 'board', 'band', 'file', 'generator', 'tree'])

// Tira agentes das equipes; a equipe que ficar vazia some
const withoutMembers = (nodes: AppNode[], gone: Set<string>): AppNode[] => nodes.flatMap((node): AppNode[] => {
  if (node.type !== 'band' || !node.data.members.some((id) => gone.has(id))) return [node]
  const members = node.data.members.filter((id) => !gone.has(id))
  const lead = gone.has(node.data.lead ?? '') ? undefined : node.data.lead
  return members.length ? [{ ...node, data: { ...node.data, members, lead } }] : []
})

export const useWorkspace = create<WorkspaceState>((set, get) => {
  // Muda os dados de um item, se ele for do tipo esperado
  const change = <T extends AppNode['type']>(id: string, type: T, update: (data: NodeOf<T>['data']) => Partial<NodeOf<T>['data']>): void =>
    set({ nodes: get().nodes.map((node) => (node.id === id && node.type === type ? { ...node, data: { ...node.data, ...update(node.data as NodeOf<T>['data']) } } as AppNode : node)) })

  const add = <T extends AppNode['type']>(prefix: string, type: T, data: NodeOf<T>['data']): string => {
    const id = newId(prefix)
    set({ nodes: [...get().nodes, { id, type, data } as unknown as AppNode] })
    return id
  }

  return {
    workspaceId: '',
    workspaces: [],
    loaded: false,
    name: '',
    nodes: [],
    edges: [],
    lastKind: 'claude',
    drafts: {},
    view: {},
    roles: [],
    activity: [],
    status: {},
    terminalEpochs: {},
    attention: {},
    attentionTarget: null,
    stopReason: {},
    pendingWorkspace: null,
    usage: {},
    guardQueue: [],
    generating: {},
    comfy: null,
    comfyCheckedAt: 0,
    imageSetup: { open: false },
    routines: [],
    prefs: DEFAULT_PREFS,
    executionDialogOpen: false,
    teamsDialogOpen: false,
    flowEditor: null,
    partituraExport: null,
    partituraImport: null,
    rolesDialogOpen: false,
    floorDialogOpen: false,
    backupsDialogOpen: false,
    promptsDialogOpen: false,
    routinesDialogOpen: false,
    landDialogOpen: false,
    settingsOpen: false,

    closeWorkspace: () => set({ loaded: false, workspaceId: '', floor: undefined, nodes: [], edges: [], drafts: {}, view: {}, activity: [] }),

    hydrate: (id, ws, fallbackName) => set({
      loaded: true,
      workspaceId: id,
      name: ws?.name ?? fallbackName,
      floor: ws?.floor,
      lastCwd: ws?.settings.lastCwd,
      lastKind: ws?.settings.lastKind ?? 'claude',
      lastRoleId: ws?.settings.lastRoleId,
      nodes: (ws?.nodes ?? []).filter(({ type }) => KNOWN.has(type)).map(({ id, type, data }) => ({ id, type, data }) as AppNode),
      edges: ws?.edges ?? [],
      drafts: ws?.drafts ?? {},
      view: ws?.settings.view ?? {}
    }),

    toFile() {
      const { name, nodes, edges, drafts, lastCwd, lastKind, lastRoleId, view, floor } = get()
      return { version: 1, name, nodes, edges, drafts, settings: { lastCwd, lastKind, lastRoleId, view }, ...(floor ? { floor } : {}) }
    },

    topology: () => buildTopology(get().nodes, get().edges, get().roles),
    setWorkspaces: (workspaces) => set({ workspaces }),
    setName: (name) => set({ name, workspaces: get().workspaces.map((w) => (w.id === get().workspaceId ? { ...w, name } : w)) }),
    setRoles: (roles) => set({ roles }),

    addTerminal({ title, kind, cwd, roleId, delegatedBy, host, model, bypass }) {
      const remote = host !== undefined && host.type !== 'local'
      const id = add('t', 'terminal', {
        title: uniqueTitle(title, get().nodes),
        kind,
        cwd,
        roleId,
        ...(delegatedBy ? { delegatedBy } : {}),
        ...(remote ? { host } : {}),
        ...(kind === 'claude' && model ? { model } : {}),
        ...(bypass ? { bypass: true } : {})
      })
      createdThisSession.add(id)
      // A última pasta lembrada é sempre do Windows; as remotas ficam só no agente
      set({ lastCwd: remote ? get().lastCwd : cwd, lastKind: kind, lastRoleId: roleId })
      return id
    },

    setTerminalModel: (id, model) => change(id, 'terminal', () => ({ model })),
    setTerminalBypass: (id, bypass) => change(id, 'terminal', () => ({ bypass: bypass || undefined })),
    setTerminalRole: (id, roleId) => change(id, 'terminal', () => ({ roleId })),
    setTerminalFolders: (folders) => {
      for (const [id, cwd] of Object.entries(folders)) change(id, 'terminal', () => ({ cwd }))
    },

    addNote: () => add('n', 'note', { title: nextTitle(t('panels.defaultNote'), get().nodes), text: '' }),
    addBoard: () => add('q', 'board', { title: nextTitle(t('panels.defaultBoard'), get().nodes), stages: defaultStages(), tasks: [], nextId: 1 }),
    addGenerator: () => add('i', 'generator', { title: nextTitle(t('panels.defaultGenerator'), get().nodes), ...DEFAULT_GENERATOR, images: [] }),
    addPortal: (url = '') => add('p', 'portal', { title: nextTitle(t('panels.defaultPortal'), get().nodes), url }),
    addFiles: (paths) => paths.map((path) => add('f', 'file', { title: uniqueTitle(fileName(path), get().nodes), path })),
    addTree: (root) => add('v', 'tree', { title: uniqueTitle(fileName(root), get().nodes), root }),
    setBoardData: (id, patch) => change(id, 'board', () => patch),
    setGeneratorData: (id, patch) => change(id, 'generator', () => patch),
    setPortalUrl: (id, url) => change(id, 'portal', () => ({ url })),
    setNoteText: (id, text) => change(id, 'note', () => ({ text })),
    // O projeto pode ter sido aberto já com esta entrada (o motor grava antes de avisar)
    appendNote: (id, entry) => change(id, 'note', ({ text }) => ({ text: hasEntry(text, entry) ? text : appendLine(text, entry) })),

    renameNode(id, title) {
      const unique = uniqueTitle(title, get().nodes, id)
      set({ nodes: get().nodes.map((node) => (node.id === id ? { ...node, data: { ...node.data, title: unique } } as AppNode : node)) })
    },

    removeNodes(ids) {
      const gone = new Set(ids)
      const drafts = { ...get().drafts }
      for (const { id, type } of get().nodes) {
        if (!gone.has(id)) continue
        // Gerador apagado: o que estava na fila dele para
        if (type === 'generator') window.spacepart.generator.cancel(id)
        if (type !== 'terminal') continue
        window.spacepart.pty.kill(id)
        delete drafts[id]
      }
      const nodes = withoutMembers(get().nodes.filter(({ id }) => !gone.has(id)), gone)
      const left = new Set(nodes.map(({ id }) => id))
      set({ nodes, edges: get().edges.filter((e) => left.has(e.source) && left.has(e.target)), drafts })
    },

    addTeam(team) {
      const ids = new Map<string, string>()
      const created: AppNode[] = []
      for (const { key, type, data } of team.items) {
        const id = newId({ terminal: 't', note: 'n', portal: 'p', board: 'q', generator: 'i' }[type])
        if (type === 'terminal') createdThisSession.add(id)
        ids.set(key, id)
        created.push({ id, type, data: { ...data, title: uniqueTitle(data.title, [...get().nodes, ...created]) } } as AppNode)
      }
      // Responsáveis das etapas de um quadro vêm como a key do membro: viram o id criado
      for (const node of created) {
        if (node.type === 'board') node.data = { ...node.data, stages: node.data.stages.map((stage) => (stage.owner ? { ...stage, owner: ids.get(stage.owner) } : stage)) }
      }
      const edges = team.links.map(([a, b, data]): SavedEdge => ({ id: newId('e'), source: ids.get(a)!, target: ids.get(b)!, ...(data ? { data } : {}) }))
      set({ nodes: [...get().nodes, ...created], edges: [...get().edges, ...edges] })
      const members = created.filter(({ type }) => type === 'terminal').map(({ id }) => id)
      const teamId = get().createBand(members, team.name)
      // Quem manda em todos os outros coordena a equipe
      const leads = (id: string, other: string): boolean => edges.some((e) => e.source === id && e.target === other && (e.data as EdgeData | undefined)?.kind === 'comanda')
      const lead = members.find((id) => members.every((other) => other === id || leads(id, other)))
      if (teamId && lead && members.length > 1) change(teamId, 'band', () => ({ lead }))
      return { teamId, ids }
    },

    createBand(memberIds, title) {
      const { nodes, roles } = get()
      const agents = nodes.filter((node): node is TerminalFlowNode => node.type === 'terminal' && memberIds.includes(node.id))
      if (!agents.length) return null
      const members = maestrosFirst(agents, (agent) => agent.data.roleId, roles).map(({ id }) => id)
      // Quem já estava noutra equipe sai dela
      set({ nodes: withoutMembers(nodes, new Set(members)) })
      return add('b', 'band', { title: title ? uniqueTitle(title, get().nodes) : nextTitle(t('panels.defaultBand'), get().nodes), members })
    },

    addToBand(bandId, id) {
      if (!get().nodes.some((node) => node.id === id && node.type === 'terminal')) return
      set({ nodes: withoutMembers(get().nodes, new Set([id])) })
      change(bandId, 'band', ({ members }) => ({ members: [...members, id] }))
    },

    removeFromBand: (bandId, id) => set({ nodes: get().nodes.flatMap((node) => (node.id === bandId ? withoutMembers([node], new Set([id])) : [node])) }),

    dissolveBand: (bandId) => set({ nodes: get().nodes.filter(({ id }) => id !== bandId), edges: get().edges.filter((e) => e.source !== bandId && e.target !== bandId) }),

    setUnloaded(ids, unloaded) {
      if (unloaded) {
        for (const id of ids) window.spacepart.pty.kill(id)
        get().forgetProcesses(ids)
      } else for (const id of ids) reloading.add(id)
      for (const id of ids) change(id, 'terminal', () => ({ unloaded: unloaded || undefined }))
    },

    reopenTerminals(ids, fresh = false) {
      const agents = get().nodes.filter((node) => node.type === 'terminal' && ids.includes(node.id)).map(({ id }) => id)
      if (!agents.length) return
      get().setUnloaded(agents, false)
      const terminalEpochs = { ...get().terminalEpochs }
      for (const id of agents) {
        if (fresh) {
          window.spacepart.pty.kill(id)
          reloading.delete(id)
          createdThisSession.add(id)
        }
        terminalEpochs[id] = (terminalEpochs[id] ?? 0) + 1
      }
      set({ terminalEpochs })
    },

    forgetProcesses(ids) {
      const [status, attention] = [{ ...get().status }, { ...get().attention }]
      for (const id of ids) {
        delete status[id]
        delete attention[id]
        createdThisSession.delete(id)
      }
      set({ status, attention })
    },

    // As tarefas mudam no bus (agentes e ações da tela); aqui só se atualiza o que aparece
    applyBoardUpdate: ({ boardId, data, restoreStages }) =>
      change(boardId, 'board', () => ({ tasks: data.tasks, nextId: data.nextId, ...(restoreStages ? { stages: data.stages } : {}) })),

    // Imagens prontas entram no começo da lista; o prompt pedido por um agente aparece no gerador
    applyGeneratorEvent(e) {
      set({ generating: { ...get().generating, [e.nodeId]: e } })
      if (e.state === 'done' && e.images?.length) change(e.nodeId, 'generator', ({ images }) => ({ images: [...e.images!, ...images].slice(0, MAX_GENERATOR_IMAGES) }))
      else if (e.state === 'queued' && e.by && e.prompt !== undefined) change(e.nodeId, 'generator', () => ({ prompt: e.prompt }))
    },

    refreshComfy(force = false, start = true) {
      const { comfy, comfyCheckedAt } = get()
      if (!force && comfy && Date.now() - comfyCheckedAt < COMFY_STALE_MS) return Promise.resolve(comfy)
      // Vários geradores na tela fazem uma pergunta só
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
      const { imageSetup } = get()
      // Instalando: só reabre a janela, com o andamento
      set({ imageSetup: imageSetup.progress?.state === 'running' ? { ...imageSetup, open: true } : { open: true, choice, autoStart } })
    },
    closeImageSetup: () => set({ imageSetup: { ...get().imageSetup, open: false } }),
    setImageSetupProgress(progress) {
      set({ imageSetup: { ...get().imageSetup, progress } })
      // Terminou: o ComfyUI e os modelos novos aparecem nos geradores
      if (progress.state === 'done') void get().refreshComfy(true)
    },

    setDraft(id, text) {
      const drafts = { ...get().drafts }
      if (text) drafts[id] = text
      else delete drafts[id]
      set({ drafts })
    },
    patchTerminal: (id, patch) => change(id, 'terminal', () => patch),

    setView(patch) {
      const view = { ...get().view, ...patch }
      // Com uma conversa só na tela, o texto vai sempre para ela
      if (view.solo && 'target' in patch && !('solo' in patch)) view.solo = patch.target === 'all' ? undefined : patch.target
      set({ view })
    },

    // O que a própria tela fez (o que passa pelo motor já chega pronto em addActivity)
    logActivity({ from, to, kind, summary }) {
      const { nodes, workspaceId } = get()
      const titleOf = (id: string): string => (id === 'voce' ? t('panels.you') : nodes.find((n) => n.id === id)?.data.title ?? '?')
      const entry: ActivityEntry = { id: crypto.randomUUID(), at: Date.now(), from, to, fromTitle: titleOf(from), toTitle: titleOf(to), kind, summary: summary.replace(/\s+/g, ' ').trim().slice(0, 500) }
      window.spacepart.bus.addActivity(workspaceId, entry)
      get().addActivity(entry)
    },
    addActivity: (entry) => set({ activity: [entry, ...get().activity].slice(0, MAX_ACTIVITY) }),

    setStatus(id, status, notify, reason) {
      const [stopReason, attention] = [{ ...get().stopReason }, { ...get().attention }]
      if (status === 'idle' && reason) stopReason[id] = reason
      else delete stopReason[id]
      if (status === 'working') delete attention[id]
      // Pede atenção se parou depois de trabalhar e você não está olhando para ele
      const looking = document.hasFocus() && document.activeElement?.closest<HTMLElement>('[data-terminal-id]')?.dataset.terminalId === id
      if (status === 'idle' && notify && !waitingImage(get().generating, id) && (reason === 'waiting' || !looking)) attention[id] = true
      set({ status: { ...get().status, [id]: status }, attention, stopReason })
    },
    clearAttention(id) {
      if (!get().attention[id]) return
      const { [id]: _, ...attention } = get().attention
      set({ attention })
    },
    setUsage: (report) => set({ usage: Object.fromEntries(report.map((u) => [u.id, u])) }),
    addGuard: (r) => set({ guardQueue: [...get().guardQueue.filter((g) => g.id !== r.id), r] }),
    resolveGuard: (id) => set({ guardQueue: get().guardQueue.filter((g) => g.id !== id) }),
    setRoutines: (routines) => set({ routines }),
    setPrefs(patch) {
      const prefs = { ...get().prefs, ...patch }
      if (patch.theme || patch.accent) applyTheme(prefs.theme, prefs.accent)
      set({ prefs })
      window.spacepart.prefs.set(patch)
    },

    setTeamsDialogOpen: (teamsDialogOpen) => set({ teamsDialogOpen }),
    setFlowEditor: (flowEditor) => set({ flowEditor }),
    setPartituraExport: (partituraExport) => set({ partituraExport }),
    setPartituraImport: (partituraImport) => set({ partituraImport }),
    setRolesDialogOpen: (rolesDialogOpen) => set({ rolesDialogOpen }),
    setFloorDialogOpen: (floorDialogOpen) => set({ floorDialogOpen }),
    setBackupsDialogOpen: (backupsDialogOpen) => set({ backupsDialogOpen }),
    setPromptsDialogOpen: (promptsDialogOpen) => set({ promptsDialogOpen }),
    setRoutinesDialogOpen: (routinesDialogOpen) => set({ routinesDialogOpen }),
    setLandDialogOpen: (landDialogOpen) => set({ landDialogOpen }),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen })
  }
})
