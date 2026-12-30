import { AGENT_LABELS, type AgentKind, type TerminalNodeData } from '@shared/ipc'
import { t } from '@shared/i18n'
import { useWorkspace } from '../store/workspace'
import { create, focusTerminal, hasConversation, type NewAgent } from './agents'
import { addPane, closePane, focusedPane, focusPane, MAIN, paneOf, patchPane, usePanes, type TalkRef } from './panes'
import { openProject, trustFolder } from './projects'
import { choose, focusLine, isTab, openTab, say, TABS, useShell, type Option, type TabId } from './state'
import { archiveTalk, canFork, findTalk, inheritFrom, patchTalk, refreshTalks, talkName, useTalks } from './talks'
import { askText } from './state'
import { work } from './work'

// Abrir uma conversa: no painel ativo, ao lado, ou numa janela só dela

const startsInTerminal = (kind: AgentKind): boolean => !hasConversation(kind) || useWorkspace.getState().prefs.agentView === 'terminal'

export function soloIn(id: string): void {
  const { nodes, setView } = useWorkspace.getState()
  const agent = nodes.find((node) => node.id === id)
  if (agent?.type !== 'terminal') return
  openTab('console')
  setView({ solo: id, target: id, terminal: startsInTerminal(agent.data.kind) })
}

// at: em que lugar, contando da esquerda
export async function openTalk(ref: TalkRef, side = false, at?: number): Promise<void> {
  const talk = findTalk(ref.id)
  if (!talk) return
  if (talk.agent.data.archived) await archiveTalk(ref, false)
  const shown = paneOf(ref.id)
  if (shown) {
    focusPane(shown.id)
    return focusSoon()
  }
  const { view, setView, workspaceId, loaded } = useWorkspace.getState()
  const inMain = loaded && ref.workspaceId === workspaceId && view.solo === ref.id
  const content = { talk: ref, tool: undefined, view: startsInTerminal(talk.agent.data.kind) ? 'terminal' as const : 'chat' as const }
  if (side) {
    if (!addPane(content, at)) return say(t('con.pane.full'))
    // A mesma conversa não fica nos dois lugares
    if (inMain) setView({ solo: undefined })
    return focusSoon()
  }
  const pane = focusedPane()
  if (inMain && !useShell.getState().projects) {
    focusPane(MAIN)
    openTab('console')
    return focusSoon()
  }
  if (pane) {
    patchPane(pane.id, content)
    return focusSoon()
  }
  if (!loaded || ref.workspaceId !== workspaceId) await openProject(ref.workspaceId)
  else useShell.setState({ projects: false })
  soloIn(ref.id)
  focusSoon()
}

// O painel acabou de entrar na tela
function focusSoon(): void {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const pane = focusedPane()
    if (pane?.view === 'terminal' && pane.talk) focusTerminal(pane.talk.id)
    else focusLine()
  }))
}

export const showAll = (): void => {
  focusPane(MAIN)
  openTab('console')
  useWorkspace.getState().setView({ solo: undefined })
  focusLine()
}

// ---------- Criar ----------

// Num projeto qualquer; no aberto, quem cria é a tela
export async function createIn(workspaceId: string, { prompt, extra, adopt, ...agent }: NewAgent): Promise<string> {
  const { workspaceId: open, loaded } = useWorkspace.getState()
  if (loaded && workspaceId === open) return create({ prompt, extra, adopt, ...agent })
  const data: TerminalNodeData = { ...agent, ...extra, ...(prompt ? {} : { unloaded: true }) }
  const id = await work.createTalk(workspaceId, data, prompt)
  if (adopt) await work.adopt(id, agent.kind, adopt)
  await refreshTalks()
  return id
}

const NAMES = ['Ana', 'Bia', 'Caio', 'Duda', 'Enzo', 'Flora', 'Gabi', 'Hugo', 'Iara', 'Joca', 'Lia', 'Malu', 'Nina', 'Otto', 'Rui', 'Téo']
export function nextName(workspaceId: string, kind: AgentKind): string {
  const { nodes, workspaceId: open } = useWorkspace.getState()
  const known = workspaceId === open ? nodes.filter((node) => node.type === 'terminal').map((node) => node.data.title)
    : useTalks.getState().projects.find((project) => project.id === workspaceId)?.talks.map((talk) => talk.data.title) ?? []
  const used = new Set(known.map((name) => name.toLowerCase()))
  if (!used.size) return AGENT_LABELS[kind].replace(' Code', '')
  return NAMES.find((name) => !used.has(name.toLowerCase())) ?? t('con.new.name', { n: used.size + 1 })
}

// Mais uma conversa no projeto, com o agente e os ajustes da última
export async function newTalk(workspaceId: string, side = false): Promise<void> {
  const project = useTalks.getState().projects.find((one) => one.id === workspaceId)
  const like = project?.talks.filter((talk) => talk.data.kind !== 'shell').sort((a, b) => b.at - a.at)[0]
  if (!like) {
    await openProject(workspaceId)
    const { newAgent } = await import('./wizard')
    return newAgent()
  }
  const inherited = inheritFrom(like.data)
  if (inherited.cwd && !inherited.host) await trustFolder(inherited.cwd)
  const id = await createIn(workspaceId, { ...inherited, title: nextName(workspaceId, inherited.kind), extra: { modelName: inherited.modelName, effort: inherited.effort, mode: inherited.mode } })
  await openTalk({ id, workspaceId }, side)
}

// ---------- Dividir ----------

const TOOLS: TabId[] = TABS.filter((id) => !['console', 'team', 'browser'].includes(id))

// Os agentes do projeto lado a lado: o primeiro na coluna principal, os outros nos painéis
function teamPanes(): void {
  const { nodes, workspaceId, view, setView } = useWorkspace.getState()
  const agents = nodes.filter((node) => node.type === 'terminal' && node.data.kind !== 'shell' && !node.data.archived)
  const first = agents.find((agent) => agent.id === view.solo) ?? agents.find((agent) => !paneOf(agent.id)) ?? agents[0]
  if (!first) return
  const shown = paneOf(first.id)
  if (shown) closePane(shown.id)
  openTab('console')
  setView({ solo: first.id, target: first.id, terminal: false })
  for (const agent of agents) if (agent !== first && !paneOf(agent.id) && !addPane({ talk: { id: agent.id, workspaceId } })) break
  focusPane(MAIN)
  focusSoon()
}

export async function divide(arg = ''): Promise<void> {
  if (['equipe', 'team'].includes(arg)) return teamPanes()
  if (isTab(arg) && TOOLS.includes(arg)) return void (addPane({ tool: arg }) ?? say(t('con.pane.full')))
  const { projects } = useTalks.getState()
  const { workspaceId, view } = useWorkspace.getState()
  const shown = new Set([...usePanes.getState().panes.map((pane) => pane.talk?.id), view.solo])
  type Pick = { talk: TalkRef } | { tool: TabId } | 'new' | 'team'
  const talks = projects.flatMap((project) => project.talks.filter((talk) => !talk.data.archived && !shown.has(talk.id)).map((talk) => ({ project, talk })))
    .sort((a, b) => Number(b.project.id === workspaceId) - Number(a.project.id === workspaceId) || b.talk.at - a.talk.at).slice(0, 12)
  const options: Option<Pick>[] = [
    ...(talks.filter(({ project }) => project.id === workspaceId).length > 1 ? [{ label: t('con.pane.team'), hint: t('con.pane.teamHint'), value: 'team' as const }] : []),
    { label: t('con.pane.new'), hint: t('con.pane.newHint'), value: 'new' },
    ...talks.map(({ project, talk }) => ({ label: talkName(talk.data, talk.topic), hint: `${talk.data.title} · ${project.name}`, value: { talk: { id: talk.id, workspaceId: project.id } } })),
    ...TOOLS.map((tool) => ({ label: t(`con.tab.${tool}` as never), hint: t('con.pane.tool'), value: { tool } }))
  ]
  const pick = await choose<Pick>(t('con.pane.what'), options)
  if (!pick) return
  if (pick === 'team') return teamPanes()
  if (pick === 'new') return newTalk(workspaceId, true)
  if ('talk' in pick) return openTalk(pick.talk, true)
  if (!addPane({ tool: pick.tool })) say(t('con.pane.full'))
}

// ---------- O menu de uma conversa ----------

export async function talkMenu(ref: TalkRef): Promise<void> {
  const talk = findTalk(ref.id)
  if (!talk) return
  const { data } = talk.agent
  const { workspaceId } = useWorkspace.getState()
  const name = talkName(data, talk.topic)
  const run = {
    side: () => openTalk(ref, true),
    window: () => {
      const pane = paneOf(ref.id)
      if (pane) closePane(pane.id)
      return work.openWindow(ref.workspaceId, ref.id)
    },
    rename: async () => {
      const label = await askText(t('con.rail.renameTitle'), name, { empty: true })
      if (label !== null) await patchTalk(ref, { label: label || undefined })
    },
    pin: () => patchTalk(ref, { pinned: data.pinned ? undefined : true }),
    archive: () => archiveTalk(ref, !data.archived),
    fork: async () => {
      const { sideQuestion } = await import('./handoff')
      await sideQuestion(ref.id, false)
    },
    handoff: async () => {
      const { handoff } = await import('./handoff')
      await handoff(ref.id)
    },
    options: async () => {
      if (ref.workspaceId !== workspaceId) await openProject(ref.workspaceId)
      const { openSide } = await import('./state')
      openSide('agent', ref.id)
    },
    remove: async () => {
      const sure = await choose<false | 'archive' | 'remove'>(t('con.rail.removeTitle', { name }), [
        { label: t('con.back'), hint: t('con.close.keep'), value: false },
        { label: t('con.rail.archive'), hint: t('con.rail.archiveHint'), value: 'archive' },
        { label: t('con.rail.remove'), hint: t('con.rail.removeHint'), value: 'remove', danger: true }
      ])
      if (!sure) return
      if (sure === 'archive') return archiveTalk(ref, true)
      const pane = paneOf(ref.id)
      if (pane) closePane(pane.id)
      if (ref.workspaceId === workspaceId) {
        const { view, setView, removeNodes, forgetProcesses } = useWorkspace.getState()
        if (view.solo === ref.id) setView({ solo: undefined, target: undefined })
        removeNodes([ref.id])
        forgetProcesses([ref.id])
        const { undoLast } = await import('./agents')
        say(t('con.close.done', { name }), { label: t('con.undo'), run: undoLast })
      } else await work.removeTalk(ref.workspaceId, ref.id)
      await refreshTalks()
    }
  }
  type Pick = keyof typeof run
  const options: Option<Pick>[] = [
    { label: t('con.rail.side'), hint: t('con.rail.sideHint'), value: 'side' },
    { label: t('con.rail.window'), hint: t('con.rail.windowHint'), value: 'window' },
    { label: t('con.home.rename'), value: 'rename' },
    { label: t(data.pinned ? 'con.rail.unpin' : 'con.rail.pin'), value: 'pin' },
    ...(data.kind === 'shell' ? [] : [
      { label: t('con.rail.fork'), hint: t(canFork(data.kind) ? 'con.rail.forkHint' : 'con.rail.forkNew'), value: 'fork' as const },
      { label: t('con.rail.handoff'), hint: t('con.rail.handoffHint'), value: 'handoff' as const }
    ]),
    { label: t('con.options'), hint: t('con.rail.optionsHint'), value: 'options' },
    { label: t(data.archived ? 'con.rail.unarchive' : 'con.rail.archive'), hint: data.archived ? '' : t('con.rail.archiveHint'), value: 'archive' },
    { label: t('con.rail.remove'), hint: t('con.rail.removeHint'), value: 'remove', danger: true }
  ]
  const pick = await choose<Pick>(name, options)
  if (pick) await run[pick]()
}

// A próxima conversa, na ordem da barra
export function stepTalk(step: 1 | -1): void {
  const { projects, order } = useTalks.getState()
  const all = [...projects].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    .flatMap((project) => project.talks.filter((talk) => !talk.data.archived).map((talk) => ({ id: talk.id, workspaceId: project.id })))
  if (all.length < 2) return
  const now = focusedPane()?.talk?.id ?? useWorkspace.getState().view.solo ?? useWorkspace.getState().view.target
  const at = all.findIndex((ref) => ref.id === now)
  for (let i = 1; i <= all.length; i++) {
    const next = all[(at + step * i + all.length * i) % all.length]
    if (paneOf(next.id)) continue
    return void openTalk(next)
  }
}
