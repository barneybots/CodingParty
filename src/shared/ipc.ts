// Contrato entre o processo main e o renderer.

export type AgentKind = 'shell' | 'claude' | 'codex' | 'opencode'

export interface PtySpawnOptions {
  id: string
  workspaceId: string
  kind: AgentKind
  cwd?: string
  roleId?: string
  cols: number
  rows: number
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

export interface TerminalNodeData {
  title: string
  kind: AgentKind
  cwd: string
  roleId?: string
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

export type NodeKind = 'terminal' | 'note' | 'frame'

export interface SavedNode {
  id: string
  type: NodeKind
  position: { x: number; y: number }
  width?: number
  height?: number
  data: TerminalNodeData | NoteNodeData | GroupNodeData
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
}

export interface WorkspaceMeta {
  id: string
  name: string
}

// ---------- Topologia que o AgentBus usa para rotear mensagens ----------

export interface Topology {
  terminals: { id: string; title: string; kind: AgentKind; role?: string }[]
  notes: { id: string; title: string; text: string }[]
  edges: { a: string; b: string }[]
}

// Eventos do bus mostrados no canvas
export interface BusActivity {
  from: string
  to: string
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

  rolesLoad: 'roles:load',
  rolesSave: 'roles:save',
  rolesDefaults: 'roles:defaults',

  topology: 'bus:topology',
  busActivity: 'bus:activity',
  noteAppend: 'bus:note-append',

  focusNode: 'app:focus-node',
  saveAttachment: 'app:save-attachment',
  pickFolder: 'dialog:pick-folder'
} as const

export const AGENT_LABELS: Record<AgentKind, string> = {
  shell: 'Shell',
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode'
}

// Cores neon usadas em papéis e grupos
export const NEON_COLORS = ['#22e5ff', '#a855f7', '#ff2bd6', '#3dffa2', '#ffc93d', '#ff4d7e'] as const
