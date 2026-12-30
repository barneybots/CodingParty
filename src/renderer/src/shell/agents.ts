import { AGENT_LABELS, BYPASS_FLAGS, type AgentKind, type AllowAll, type ClaudeModel, type TerminalHost, type TerminalNodeData } from '@shared/ipc'
import { t } from '@shared/i18n'
import { setPendingPrompt, startsFresh, takePendingPrompt, useWorkspace, type AppNode, type BandFlowNode, type TerminalFlowNode } from '../store/workspace'
import { undo } from '../store/history'
import { third } from './tips'
import { choose, currentTab, focusLine, lineField, log, notify, openTab, say, useShell } from './state'
import { focusedPane, focusPane, MAIN, paneOf, patchPane } from './panes'
import { findTalk, patchTalk } from './talks'
import { useWork, work } from './work'
import { ripple } from './backdrop'
import { expandRefs } from './refs'
import { sound } from '../chime'
import { welcome } from './teams'

// O que se faz com um agente, de qualquer tela: ligar, mandar um pedido, parar, encerrar, ir até ele.

export type AgentState = 'off' | 'error' | 'working' | 'waiting' | 'done' | 'idle'

// Agentes que gravam a conversa num formato que o app sabe mostrar
export const hasConversation = (kind: AgentKind): boolean => kind === 'claude' || kind === 'codex' || kind === 'opencode'

const isTerminal = (node: AppNode): node is TerminalFlowNode => node.type === 'terminal'
export const terminalsOf = (nodes: AppNode[]): TerminalFlowNode[] => nodes.filter(isTerminal).filter((agent) => !agent.data.archived)
export const teamsOf = (nodes: AppNode[]): BandFlowNode[] => nodes.filter((node): node is BandFlowNode => node.type === 'band')
export const terminals = (): TerminalFlowNode[] => terminalsOf(useWorkspace.getState().nodes)
export const agentOf = (id: string | null | undefined): TerminalFlowNode | undefined => terminals().find((agent) => agent.id === id)
export const nameOf = (id: string): string => findTalk(id)?.agent.data.title ?? '?'

type StateSource = Pick<ReturnType<typeof useWorkspace.getState>, 'status' | 'stopReason' | 'attention'>

export function stateOf(agent: TerminalFlowNode, s: StateSource, exited: Record<string, number>): AgentState {
  if (agent.data.unloaded) return 'off'
  if (agent.id in exited) return exited[agent.id] === 0 ? 'off' : 'error'
  if (s.stopReason[agent.id] === 'waiting') return 'waiting'
  if (s.status[agent.id] === 'working') return 'working'
  return s.attention[agent.id] ? 'done' : 'idle'
}
export function stateNow(agent: TerminalFlowNode): AgentState {
  const s = useWorkspace.getState()
  const state = stateOf(agent, s, useShell.getState().exited)
  // De outro projeto, sem notícia nenhuma: não está ligado
  return state === 'idle' && !agentOf(agent.id) && !s.status[agent.id] && !s.stopReason[agent.id] ? 'off' : state
}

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

// Para quem vai o que a pessoa escreve: num painel com uma conversa, sempre ela
export function targets(): TerminalFlowNode[] {
  const talk = findTalk(focusedPane()?.talk?.id)
  return talk ? [talk.agent] : mainTargets()
}

// Na coluna principal
export function mainTargets(): TerminalFlowNode[] {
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
  const workspaceId = findTalk(id)?.workspaceId
  if (!workspaceId) return
  const { topology, workspaceId: open } = useWorkspace.getState()
  useShell.setState((s) => {
    const { [id]: _, ...exited } = s.exited
    return { exited }
  })
  try {
    await window.spacepart.pty.spawn({ id, workspaceId, ...HIDDEN, fresh: startsFresh(id), prompt: takePendingPrompt(id) }, open === workspaceId ? topology() : undefined)
  } catch (err) {
    const error = String(err).replace(/^.*Error invoking remote method '[^']*': (Error: )?/, '')
    if (!findTalk(id)) return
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
  const talk = findTalk(id)
  if (!talk) return
  const store = useWorkspace.getState()
  if (talk.workspaceId === store.workspaceId) store.reopenTerminals([id], fresh)
  else {
    // De outro projeto: quem guarda é o motor, e a tela dele só se liga de novo
    if (fresh) stop(id)
    await patchTalk({ id, workspaceId: talk.workspaceId }, { unloaded: undefined })
    refreshTerminal(id)
  }
  await start(id)
}

// O terminal na tela se liga de novo ao processo do agente
export const refreshTerminal = (id: string): void =>
  useWorkspace.setState((s) => ({ terminalEpochs: { ...s.terminalEpochs, [id]: (s.terminalEpochs[id] ?? 0) + 1 } }))

// Parados por nós: a saída deles não é uma queda
const stopped = new Map<string, number>()
export const stoppedByUs = (id: string): boolean => Date.now() - (stopped.get(id) ?? 0) < 5000
function stop(id: string): void {
  stopped.set(id, Date.now())
  window.spacepart.pty.kill(id)
}

// Para o processo; a conversa continua guardada
export function sleepNow(id: string): void {
  stopped.set(id, Date.now())
  if (useWorkspace.getState().nodes.some((node) => node.id === id)) useWorkspace.getState().setUnloaded([id], true)
  else stop(id)
}

// Abre de novo, continuando a conversa, para valer um ajuste. Trabalhando, só quando ele terminar
const waitingRelaunch = new Set<string>()
export function relaunch(id: string): void {
  const talk = findTalk(id)
  if (!talk) return
  const state = stateNow(talk.agent)
  if (state === 'working' || state === 'waiting' || useWork.getState().queues[id]?.length) {
    if (!waitingRelaunch.has(id)) say(t('con.tune.later', { name: talk.agent.data.title }))
    return void waitingRelaunch.add(id)
  }
  waitingRelaunch.delete(id)
  if (state === 'error' || talk.agent.data.unloaded) return
  // De outro projeto e sem notícia dele: basta parar, que o próximo pedido abre com o ajuste
  if (state === 'off' && paneOf(id)?.view !== 'terminal') return stop(id)
  sleepNow(id)
  void reopen(id)
}
useWorkspace.subscribe(({ status }, before) => {
  if (status === before.status || !waitingRelaunch.size) return
  // Um instante para um pedido da fila entrar na frente
  setTimeout(() => {
    for (const id of [...waitingRelaunch]) {
      const talk = findTalk(id)
      if (!talk) waitingRelaunch.delete(id)
      else if (!['working', 'waiting'].includes(stateNow(talk.agent)) && !useWork.getState().queues[id]?.length) relaunch(id)
    }
  }, 1500)
})

export interface NewAgent {
  title: string
  kind: AgentKind
  cwd: string
  roleId?: string
  model?: ClaudeModel
  bypass?: boolean
  host?: TerminalHost
  prompt?: string
  // Esforço, modo, cópia de outra conversa…
  extra?: Partial<TerminalNodeData>
  // Continua uma conversa que o próprio agente guardou
  adopt?: string
}

export function create({ prompt, extra, adopt, ...agent }: NewAgent): string {
  const store = useWorkspace.getState()
  const id = store.addTerminal({ ...agent })
  if (extra) store.patchTerminal(id, extra)
  if (adopt) {
    void work.adopt(id, agent.kind, adopt)
    // Não é uma conversa nova: abre continuando
    store.forgetProcesses([id])
  }
  if (agent.kind !== 'shell') welcome(id)
  if (prompt) {
    setPendingPrompt(id, expandRefs(prompt, useWorkspace.getState().nodes, agent.kind))
    log({ kind: 'you', to: id, text: prompt, agent: id })
  }
  void start(id)
  return id
}

// ---------- Falar ----------

// Devolve false se nada foi (o texto volta para a linha)
// now: interrompe a fila e vai já, para corrigir o rumo
export function send(agents: TerminalFlowNode[], text: string, now = false): boolean {
  const stuck = agents.filter((agent) => stateNow(agent) === 'waiting')
  const ready = agents.filter((agent) => !stuck.includes(agent))
  for (const agent of stuck) {
    say(t('con.send.waiting', { name: agent.data.title }), { label: t('con.seeAndAnswer'), run: () => goTo(agent.id) })
  }
  for (const agent of ready) {
    const { id, data } = agent
    const state = stateNow(agent)
    const talk = findTalk(id)
    const { nodes, workspaceId } = useWorkspace.getState()
    const full = expandRefs(text, talk?.workspaceId === workspaceId ? nodes : [], data.kind)
    // Trabalhando (ou com gente na frente): espera a vez, à vista, até ele ficar livre
    if (!now && data.kind !== 'shell' && (state === 'working' || useWork.getState().queues[id]?.length)) {
      void work.queueAdd(id, { id: crypto.randomUUID(), text, ...(full === text ? {} : { full }) })
      continue
    }
    useWork.setState((s) => ({ limits: Object.fromEntries(Object.entries(s.limits).filter(([one]) => one !== id)) }))
    log({ kind: 'you', to: id, text, project: talk?.workspaceId, agent: id })
    if (state === 'off' || state === 'error') {
      setPendingPrompt(id, full)
      void reopen(id)
      continue
    }
    useWorkspace.getState().clearAttention(id)
    void window.spacepart.pty.submit(id, full)
  }
  if (!ready.length) return false
  sound.send()
  ripple('accent', lineField()?.closest('.cp-line'), 900)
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
  const pane = paneOf(id)
  if (pane) {
    patchPane(pane.id, { view: 'terminal' })
    focusPane(pane.id)
    return focusTerminal(id)
  }
  const agent = agentOf(id)
  if (!agent) {
    const talk = findTalk(id)
    if (talk) void import('./projects').then(({ openProject }) => openProject(talk.workspaceId)).then(() => agentOf(id) && goTo(id))
    return
  }
  focusPane(MAIN)
  if (useWorkspace.getState().view.solo === id) {
    openTab('console')
    useWorkspace.getState().setView({ terminal: true })
  } else if (terminals().length > 1) {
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
  const [agent] = mainTargets()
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
