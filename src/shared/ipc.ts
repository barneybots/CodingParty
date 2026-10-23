// Contrato entre o processo main e o renderer.

export type AgentKind = 'shell' | 'claude' | 'codex' | 'opencode' | 'freebuff'

export interface PtySpawnOptions {
  id: string
  workspaceId: string
  kind: AgentKind
  cwd?: string
  roleId?: string
  host?: TerminalHost
  // Continuar a última conversa do agente nesta pasta (ao reabrir o app)
  resume?: boolean
  cols: number
  rows: number
}

// Preferências do app (Configurações)
export interface Prefs {
  terminalFontSize: number
  notifications: boolean
  resumeConversations: boolean
  // Claude Code usa as ferramentas do SpacePart sem pedir permissão a cada vez
  autoAllowSpacepartTools: boolean
}

export const DEFAULT_PREFS: Prefs = {
  terminalFontSize: 13,
  notifications: true,
  resumeConversations: true,
  autoAllowSpacepartTools: true
}

export interface PtySpawnResult {
  // Saída que o terminal já produziu (quando o processo já estava rodando)
  replay: string
  // Posição no fluxo de saída onde o replay termina
  offset: number
}

export interface PtyExitEvent {
  id: string
  exitCode: number
}

// working: produzindo saída; idle: parado. notify = parou depois de trabalhar um tempo.
export interface PtyStatusEvent {
  id: string
  state: 'working' | 'idle'
  notify: boolean
}

// ---------- Papéis ----------

export interface Role {
  id: string
  name: string
  color: string
  instructions: string
  builtin?: boolean
}

// ---------- Workspace salvo em disco ----------

// Onde o terminal roda. Sem host (ou "local"), roda no Windows.
export type TerminalHost =
  | { type: 'local' }
  | { type: 'wsl'; distro?: string }
  | { type: 'ssh'; target: string }
  | { type: 'docker'; container: string }

export type HostType = TerminalHost['type']

export interface TerminalNodeData {
  title: string
  kind: AgentKind
  cwd: string
  roleId?: string
  host?: TerminalHost
  [key: string]: unknown
}

export interface NoteNodeData {
  title: string
  text: string
  [key: string]: unknown
}

export interface GroupNodeData {
  title: string
  color: string
  [key: string]: unknown
}

export interface PortalNodeData {
  title: string
  url: string
  [key: string]: unknown
}

export type ShapeKind = 'rect' | 'ellipse' | 'arrow' | 'pen' | 'text'

export interface ShapeNodeData {
  shape: ShapeKind
  color: string
  text?: string
  // Seta: de que canto a que canto (0 ou 1 em cada eixo). Caneta: pontos de 0 a 1 dentro da caixa.
  points?: [number, number][]
  // Usado só para nomear o nó (paleta, menções); desenhos não têm título visível
  title: string
  [key: string]: unknown
}

export type NodeKind = 'terminal' | 'note' | 'frame' | 'portal' | 'shape'

export interface SavedNode {
  id: string
  type: NodeKind
  position: { x: number; y: number }
  width?: number
  height?: number
  data: TerminalNodeData | NoteNodeData | GroupNodeData | PortalNodeData | ShapeNodeData
}

export interface SavedEdge {
  id: string
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
}

export interface WorkspaceFile {
  version: 1
  name: string
  viewport: { x: number; y: number; zoom: number }
  nodes: SavedNode[]
  edges: SavedEdge[]
  // Rascunho do Prompt Composer por terminal
  drafts?: Record<string, string>
  settings: { lastCwd?: string; lastKind?: AgentKind; lastRoleId?: string }
  // Presente quando o workspace é um andar: cópia isolada em git worktrees
  floor?: FloorInfo
}

export interface FloorInfo {
  baseWorkspaceId: string
  branch: string
  worktrees: { repo: string; path: string }[]
}

export interface WorkspaceMeta {
  id: string
  name: string
  floor?: boolean
}

export interface FloorResult {
  meta: WorkspaceMeta
  // Pastas que não estão em repositório git e ficaram como estavam
  unchanged: string[]
}

// ---------- Topologia que o AgentBus usa para rotear mensagens ----------

export interface Topology {
  terminals: { id: string; title: string; kind: AgentKind; role?: string; remote?: HostType }[]
  notes: { id: string; title: string; text: string }[]
  portals: { id: string; title: string; url: string }[]
  edges: { a: string; b: string }[]
}

// Eventos do bus mostrados no canvas e no painel de atividade
export interface BusActivity {
  from: string
  to: string
  kind: 'message' | 'note' | 'portal'
  // Trecho do que aconteceu (texto da mensagem, linha da nota, ação no portal)
  summary: string
}

export interface NoteAppend {
  noteId: string
  text: string
}

export const IPC = {
  ptySpawn: 'pty:spawn',
  ptyWrite: 'pty:write',
  ptySubmit: 'pty:submit',
  ptyResize: 'pty:resize',
  ptyKill: 'pty:kill',
  ptyData: 'pty:data',
  ptyExit: 'pty:exit',
  ptyStatus: 'pty:status',

  workspaceList: 'workspace:list',
  workspaceCurrent: 'workspace:current',
  workspaceCreate: 'workspace:create',
  workspaceRename: 'workspace:rename',
  workspaceDelete: 'workspace:delete',
  workspaceLoad: 'workspace:load',
  workspaceSave: 'workspace:save',
  workspaceSaveSync: 'workspace:save-sync',
  floorCreate: 'floor:create',

  portalRegister: 'portal:register',
  portalUnregister: 'portal:unregister',

  rolesLoad: 'roles:load',
  rolesSave: 'roles:save',
  rolesDefaults: 'roles:defaults',

  topology: 'bus:topology',
  busActivity: 'bus:activity',
  noteAppend: 'bus:note-append',

  focusNode: 'app:focus-node',
  saveAttachment: 'app:save-attachment',
  pickFolder: 'dialog:pick-folder',

  clipboardRead: 'clipboard:read',
  clipboardWrite: 'clipboard:write',
  prefsGet: 'prefs:get',
  prefsSet: 'prefs:set',
  logError: 'log:error',
  appReady: 'app:ready',
  openLogs: 'log:open-folder'
} as const

export const AGENT_LABELS: Record<AgentKind, string> = {
  shell: 'Shell',
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
  freebuff: 'Freebuff'
}

export const HOST_LABELS: Record<HostType, string> = {
  local: 'Windows',
  wsl: 'WSL',
  ssh: 'SSH',
  docker: 'Docker'
}

// Cores neon usadas em papéis, grupos e desenhos
export const NEON_COLORS = ['#22e5ff', '#a855f7', '#ff2bd6', '#3dffa2', '#ffc93d', '#ff4d7e'] as const
