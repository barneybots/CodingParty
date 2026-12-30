import { AGENT_LABELS, BYPASS_FLAGS, type AgentKind, type AllowAll, type ClaudeModel, type TerminalHost } from '@shared/ipc'
import { t } from '@shared/i18n'
import { setPendingPrompt, startsFresh, takePendingPrompt, useWorkspace, type AppNode, type BandFlowNode, type TerminalFlowNode } from '../store/workspace'
import { undo } from '../store/history'
import { third } from './tips'
import { choose, currentTab, focusLine, log, notify, openTab, say, useShell } from './state'
import { ripple } from './backdrop'
import { expandRefs } from './refs'
import { sound } from '../chime'
import { welcome } from './teams'

// O que se faz com um agente, de qualquer tela: ligar, mandar um pedido, parar, encerrar, ir até ele.

export type AgentState = 'off' | 'error' | 'working' | 'waiting' | 'done' | 'idle'

// Agentes que gravam a conversa num formato que o app sabe mostrar
export const hasConversation = (kind: AgentKind): boolean => kind === 'claude' || kind === 'codex' || kind === 'opencode'

const isTerminal = (node: AppNode): node is TerminalFlowNode => node.type === 'terminal'
export const terminalsOf = (nodes: AppNode[]): TerminalFlowNode[] => nodes.filter(isTerminal)
export const teamsOf = (nodes: AppNode[]): BandFlowNode[] => nodes.filter((node): node is BandFlowNode => node.type === 'band')
export const terminals = (): TerminalFlowNode[] => terminalsOf(useWorkspace.getState().nodes)
export const agentOf = (id: string | null | undefined): TerminalFlowNode | undefined => terminals().find((agent) => agent.id === id)
export const nameOf = (id: string): string => agentOf(id)?.data.title ?? '?'

type StateSource = Pick<ReturnType<typeof useWorkspace.getState>, 'status' | 'stopReason' | 'attention'>

export function stateOf(agent: TerminalFlowNode, s: StateSource, exited: Record<string, number>): AgentState {
  if (agent.data.unloaded) return 'off'
  if (agent.id in exited) return exited[agent.id] === 0 ? 'off' : 'error'
  if (s.stopReason[agent.id] === 'waiting') return 'waiting'
  if (s.status[agent.id] === 'working') return 'working'
  return s.attention[agent.id] ? 'done' : 'idle'
}
export const stateNow = (agent: TerminalFlowNode): AgentState => stateOf(agent, useWorkspace.getState(), useShell.getState().exited)

export function useAgents(): { agent: TerminalFlowNode; state: AgentState }[] {
  const nodes = useWorkspace((s) => s.nodes)
  const status = useWorkspace((s) => s.status)
  const stopReason = useWorkspace((s) => s.stopReason)
  const attention = useWorkspace((s) => s.attention)
  const exited = useShell((s) => s.exited)
  return terminalsOf(nodes).map((agent) => ({ agent, state: stateOf(agent, { status, stopReason, attention }, exited) }))
}

export const waitingAgents = (): TerminalFlowNode[] => terminals().filter((agent) => stateNow(agent) === 'waiting')

// Quem recebe quando o destino é a equipe: quem está nalguma equipe ou, sem equipe, todos os agentes
export function everyone(): TerminalFlowNode[] {
  const agents = terminals().filter((agent) => agent.data.kind !== 'shell')
  const members = new Set(teamsOf(useWorkspace.getState().nodes).flatMap((team) => team.data.members))
  return members.size ? agents.filter((agent) => members.has(agent.id)) : agents
}

// Para quem vai o que a pessoa escreve
export function targets(): TerminalFlowNode[] {
  const { target } = useWorkspace.getState().view
  if (target === 'all') return everyone()
  const agent = agentOf(target) ?? terminals()[0]
  return agent ? [agent] : []
}

// ---------- Ligar ----------

// Tamanho de quem trabalha sem terminal na tela
const HIDDEN = { cols: 110, rows: 34 }

const starting = new Map<string, Promise<void>>()

export function start(id: string): Promise<void> {
  const now = starting.get(id) ?? turnOn(id).finally(() => starting.delete(id))
  starting.set(id, now)
  return now
}

async function turnOn(id: string): Promise<void> {
  const { workspaceId, topology } = useWorkspace.getState()
  useShell.setState((s) => {
    const { [id]: _, ...exited } = s.exited
    return { exited }
  })
  try {
    await window.spacepart.pty.spawn({ id, workspaceId, ...HIDDEN, fresh: startsFresh(id), prompt: takePendingPrompt(id) }, topology())
  } catch (err) {
    const error = String(err).replace(/^.*Error invoking remote method '[^']*': (Error: )?/, '')
    if (useWorkspace.getState().workspaceId !== workspaceId || !agentOf(id)) return
    useShell.setState((s) => ({ exited: { ...s.exited, [id]: -1 } }))
    say(t('con.agent.openFailed', { name: nameOf(id), error }), { label: t('con.retry'), run: () => void reopen(id) })
  }
}

// Todos os agentes do projeto. Quem já está ligado continua como está
export async function startAll(): Promise<void> {
  const { workspaceId } = useWorkspace.getState()
  for (const agent of terminals()) {
    if (useWorkspace.getState().workspaceId !== workspaceId) return
    if (!agent.data.unloaded && !(agent.id in useShell.getState().exited)) await start(agent.id)
  }
}

export async function reopen(id: string, fresh = false): Promise<void> {
  useWorkspace.getState().reopenTerminals([id], fresh)
  await start(id)
}

export interface NewAgent {
  title: string
  kind: AgentKind
  cwd: string
  roleId?: string
  model?: ClaudeModel
  bypass?: boolean
  host?: TerminalHost
  prompt?: string
}

export function create({ prompt, ...agent }: NewAgent): string {
  const store = useWorkspace.getState()
  const id = store.addTerminal({ ...agent })
  if (agent.kind !== 'shell') welcome(id)
  if (prompt) {
    setPendingPrompt(id, expandRefs(prompt, useWorkspace.getState().nodes, agent.kind))
    log({ kind: 'you', to: id, text: prompt })
  }
  void start(id)
  return id
}

// ---------- Falar ----------

// Devolve false se nada foi (o texto volta para a linha)
export function send(agents: TerminalFlowNode[], text: string): boolean {
  const stuck = agents.filter((agent) => stateNow(agent) === 'waiting')
  const ready = agents.filter((agent) => !stuck.includes(agent))
  for (const agent of stuck) {
    say(t('con.send.waiting', { name: agent.data.title }), { label: t('con.seeAndAnswer'), run: () => goTo(agent.id) })
  }
  for (const agent of ready) {
    const { id, data } = agent
    const state = stateNow(agent)
    log({ kind: 'you', to: id, text })
    const full = expandRefs(text, useWorkspace.getState().nodes, data.kind)
    if (state === 'off' || state === 'error') {
      setPendingPrompt(id, full)
      void reopen(id)
      continue
    }
    if (state === 'working' && data.kind !== 'shell') say(t('con.send.queued', { name: data.title }))
    useWorkspace.getState().clearAttention(id)
    void window.spacepart.pty.submit(id, full)
  }
  if (!ready.length) return false
  sound.send()
  ripple('accent', document.querySelector('.cp-line'), 900)
  return true
}

const ESC = '\x1b'
export function interrupt(id: string): void {
  window.spacepart.pty.write(id, ESC)
  say(t('con.agent.stopped', { name: nameOf(id) }))
}

// ---------- Ir até ele ----------

export function focusTerminal(id: string): void {
  // O terminal pode estar entrando na tela agora
  let tries = 0
  const go = (): void => {
    const field = document.querySelector<HTMLTextAreaElement>(`[data-terminal-id="${CSS.escape(id)}"] .xterm-helper-textarea`)
    if (field) field.focus({ preventScroll: true })
    else if (++tries < 20) setTimeout(go, 40)
  }
  requestAnimationFrame(go)
}

// Leva até o agente, já com o teclado no terminal dele
export function goTo(id: string): void {
  const agent = agentOf(id)
  if (!agent) return
  if (terminals().length > 1) {
    openTab('team')
    const { view, setView, nodes } = useWorkspace.getState()
    if (view.team && !teamsOf(nodes).some((team) => team.id === view.team && team.data.members.includes(id))) setView({ team: undefined })
    useShell.setState({ maximized: null })
  } else {
    openTab('console')
    useWorkspace.getState().setView({ terminal: true })
  }
  useWorkspace.getState().setView({ target: id })
  focusTerminal(id)
}

export function toggleTerminal(): void {
  const { view, setView } = useWorkspace.getState()
  const [agent] = targets()
  if (!agent) return
  if (!view.terminal && hasConversation(agent.data.kind) && useWorkspace.getState().prefs.agentView !== 'terminal' && third('terminal')) {
    log({ kind: 'app', text: t('con.tip.terminal') })
    notify({ from: 'app', text: t('con.tip.terminal'), actions: [{ label: t('con.tip.terminalYes'), run: () => useWorkspace.getState().setPrefs({ agentView: 'terminal' }) }] })
  }
  setView({ terminal: !view.terminal, ...(view.target === 'all' && !view.terminal ? { target: agent.id } : {}) })
  if (view.terminal) focusLine()
  else focusTerminal(agent.id)
}

// ---------- Encerrar ----------

export async function close(id: string): Promise<void> {
  const agent = agentOf(id)
  if (!agent) return
  const state = stateNow(agent)
  if (state === 'working' || state === 'waiting') {
    const sure = await choose(t('con.close.title', { name: agent.data.title }), [
      { label: t('con.back'), hint: t('con.close.keep'), value: false },
      { label: t('con.close.confirm'), hint: t('con.close.hint'), value: true, danger: true }
    ])
    if (!sure || !agentOf(id)) return
  }
  const store = useWorkspace.getState()
  store.removeNodes([id])
  // Se voltar (desfazer), continua a conversa em vez de começar outra
  store.forgetProcesses([id])
  if (!terminals().length) {
    store.setView({ terminal: false })
    openTab('console')
  } else if (currentTab() === 'team' && terminals().length === 1) openTab('console')
  if (useShell.getState().maximized === id) useShell.setState({ maximized: null })
  say(t('con.close.done', { name: agent.data.title }), { label: t('con.undo'), run: undoLast })
}

export function undoLast(): void {
  const before = new Set(terminals().map((agent) => agent.id))
  if (!undo()) return say(t('con.undo.none'))
  const back = terminals().filter((agent) => !before.has(agent.id))
  for (const agent of back) void start(agent.id)
  useShell.setState({ notices: [] })
  say(t('con.undo.done'))
}

// ---------- /all ----------

// Agentes que não obedecem: não têm a opção, ou rodam fora do Windows
const names = (ids: string[]): string => ids.map(nameOf).join(', ')

export async function setAllowAll(mode: AllowAll | undefined): Promise<void> {
  const { workspaceId } = useWorkspace.getState()
  const result = await window.spacepart.workspace.setAllowAll(workspaceId, mode)
  useShell.setState({ allow: await window.spacepart.workspace.allowAll(workspaceId) })
  const off = { label: t('con.all.turnOff'), run: () => void setAllowAll(undefined) }
  if (!mode) say(t('con.all.off'))
  else {
    ripple('warn', document.querySelector('.cp-line'), 1100)
    say(t(mode === 'total' ? 'con.all.onTotal' : 'con.all.onGuard'), off)
  }
  if (result.later.length) say(t('con.all.later', { names: names(result.later) }))
  for (const id of result.manual) say(t('con.all.manual', { name: nameOf(id) }), { label: t('con.agent.reopen'), run: () => void reopen(id) })
  if (result.unsupported.length) say(t('con.all.unsupported', { names: names(result.unsupported) }))
}

// Agentes criados por outra tela (equipe pronta, revisão): eles ligam sozinhos; aqui só mostra
export function arrivedTeam(ids: string[]): void {
  openTab(terminals().length > 1 ? 'team' : 'console')
  const [first] = ids
  if (first) useWorkspace.getState().setView({ target: first, team: undefined })
  focusLine()
}

export const canSkipPermission = (kind: AgentKind): boolean => Boolean(BYPASS_FLAGS[kind])
export const describe = (agent: TerminalFlowNode): string => AGENT_LABELS[agent.data.kind]
