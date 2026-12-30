import type { AgentKind, ChatChange, ChatEntry, TerminalNodeData } from './ipc'

// O que a tela pede ao motor sobre conversas, fila, permissões, fotos dos arquivos, mudanças e
// arquivos. Tudo passa por um canal só: a tela chama pelo nome do método (ver shell/work.ts).

// ---------- Conversas ----------

export interface TalkInfo {
  id: string
  data: TerminalNodeData
  // O primeiro pedido, para dar nome à conversa
  topic?: string
  // Última vez que alguém falou (0: ainda não falou)
  at: number
}

export interface TalkProject {
  id: string
  name: string
  folder: string
  copy?: boolean
  modified: number
  talks: TalkInfo[]
}

// Conversa guardada pelo próprio agente, que não está em nenhum projeto do app
export interface PastTalk {
  kind: AgentKind
  // O id da conversa (Claude Code, OpenCode) ou o arquivo dela (Codex)
  ref: string
  folder: string
  topic: string
  at: number
}

export interface TalkHit {
  id: string
  workspaceId: string
  text: string
  at: number
}

// ---------- Fila ----------

export interface QueueItem {
  id: string
  // O que a pessoa escreveu e, quando é diferente, o que o agente recebe
  text: string
  full?: string
  // Ficou de outra vez que o app abriu: só vai quando a pessoa mandar
  held?: boolean
}

// ---------- Permissões e perguntas ----------

export interface AskQuestion {
  key: string
  title: string
  text: string
  many?: boolean
  // Dá para escrever outra resposta
  open?: boolean
  options: { value: string; label: string; hint?: string }[]
}

export interface Ask {
  id: string
  agentId: string
  kind: 'permission' | 'question' | 'plan'
  tool: string
  // O comando, o arquivo ou o endereço
  what: string
  why?: string
  change?: ChatChange
  plan?: string
  questions?: AskQuestion[]
  // O que "sempre" passaria a permitir
  always?: string
  at: number
}

export interface AskAnswer {
  allow: boolean
  always?: boolean
  reason?: string
  answers?: Record<string, string[]>
}

// ---------- Voltar no tempo ----------

export interface Snapshot {
  id: string
  agentId: string
  at: number
  // O pedido que veio logo depois da foto
  text: string
}

export interface FileChange {
  path: string
  state: 'added' | 'changed' | 'removed' | 'renamed'
  added: number
  removed: number
  binary?: boolean
  from?: string
}

export interface RewindPreview {
  files: FileChange[]
  // Outros agentes que trabalham na mesma pasta
  others: string[]
}

// ---------- Mudanças e GitHub ----------

export type ChangeScope = { kind: 'work' } | { kind: 'base' } | { kind: 'request'; snapshot: string }

export interface RepoState {
  // Pasta sem Git: só dá para ver o que mudou desde um pedido
  git: boolean
  branch?: string
  base?: string
  // Commits que faltam enviar e receber
  ahead?: number
  behind?: number
  upstream?: boolean
  // Endereço no GitHub (dono/nome)
  github?: string
  files: FileChange[]
}

export interface PullState {
  number: number
  title: string
  url: string
  state: string
  checks: { name: string; state: 'ok' | 'fail' | 'wait'; url?: string }[]
}

// ---------- Arquivos ----------

export interface OpenedFile {
  path: string
  text: string
  // Marca de quando foi lido: salvar por cima de uma versão mais nova é recusado
  stamp: string
  tooBig?: boolean
  binary?: boolean
}

export interface ModelInfo {
  id: string
  label: string
}

export interface RunOption {
  id: string
  command: string
  // Já confirmado pela pessoa nesta pasta
  known: boolean
}

// ---------- Skills e conexões ----------

export interface Connection {
  kind: AgentKind
  name: string
  detail: string
  on: boolean
}

// ---------- O canal ----------

export interface WorkApi {
  talks(): TalkProject[]
  // Cria num projeto que não está na tela (no que está, quem cria é a tela)
  createTalk(workspaceId: string, data: TerminalNodeData, prompt?: string): Promise<string>
  patchTalk(workspaceId: string, id: string, patch: Partial<TerminalNodeData>): Promise<void>
  removeTalk(workspaceId: string, id: string): Promise<void>
  // Liga o agente a uma conversa que já existe
  adopt(id: string, kind: AgentKind, ref: string): void
  // A conversa atual do agente (para bifurcar)
  refOf(id: string): string | undefined
  pastTalks(folder?: string): PastTalk[]
  readPast(kind: AgentKind, ref: string): ChatEntry[]
  searchTalks(text: string): Promise<TalkHit[]>

  queues(): Record<string, QueueItem[]>
  queueAdd(id: string, item: QueueItem): void
  queueSet(id: string, items: QueueItem[]): void
  // Manda agora, mesmo com o agente trabalhando
  sendNow(id: string, text: string): Promise<void>

  // Quem está ligado agora, e como
  states(): { id: string; state: 'working' | 'idle'; reason?: 'waiting' | 'done' }[]
  asks(): Ask[]
  answerAsk(id: string, answer: AskAnswer): void
  // O texto que o agente está escrevendo agora
  live(): Record<string, string>
  pressKeys(id: string, keys: string): void

  // Retomar sozinho quando o limite voltar (sem "at", desmarca)
  setResume(id: string, workspaceId: string, at?: number): void
  resumes(): Record<string, number>

  snapshots(id: string): Snapshot[]
  previewRewind(id: string, snapshot: string): Promise<RewindPreview>
  // Devolve a foto de como estava antes da volta
  rewindFiles(id: string, snapshot: string): Promise<Snapshot>
  // Corta a conversa antes do pedido (só onde o agente deixa): devolve false se não deu
  rewindTalk(id: string, folder: string, text: string, at: number): boolean

  repo(folder: string, scope: ChangeScope): Promise<RepoState>
  fileDiff(folder: string, scope: ChangeScope, path: string): Promise<string>
  discard(folder: string, paths: string[]): Promise<void>
  discardHunk(folder: string, patch: string): Promise<void>
  // Arquivos que parecem guardar senha ou chave
  risky(folder: string, paths: string[]): Promise<string[]>
  commit(folder: string, message: string, paths: string[]): Promise<void>
  push(folder: string): Promise<void>
  newBranch(folder: string, name: string): Promise<void>
  pull(folder: string): Promise<PullState | null>
  openPull(folder: string, title: string, body: string): Promise<PullState>

  readFile(path: string): Promise<OpenedFile>
  writeFile(path: string, text: string, stamp: string): Promise<OpenedFile | null>
  fileStamp(path: string): Promise<string>
  // Arquivos do projeto cujo caminho combina com o texto
  findFiles(root: string, text: string): Promise<string[]>
  // Modelos que o programa oferece
  models(kind: AgentKind): Promise<ModelInfo[]>
  runOptions(folder: string): RunOption[]
  confirmRun(folder: string, command: string): void

  connections(folder: string): Connection[]
  // Vale para os agentes abertos pelo app a partir da próxima abertura
  setConnection(folder: string, connection: Connection, on: boolean): void

  openWindow(workspaceId: string, id: string): void
}

export type WorkEvent =
  | { type: 'talks' }
  | { type: 'queue'; id: string; items: QueueItem[] }
  | { type: 'asks'; asks: Ask[] }
  | { type: 'live'; id: string; text: string }
  | { type: 'limit'; id: string; at: number }
  | { type: 'snapshot'; id: string }
