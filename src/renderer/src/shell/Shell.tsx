import { Fragment, useEffect, useRef, useState } from 'react'
import { REFUSED_OPTIONS } from '@shared/ipc'
import { t as t0, type Key } from '@shared/i18n'
import { useT } from '../i18n'
import { playChime } from '../chime'
import { useThemeKey } from '../components/theme'
import { motionOn } from '../motion'
import { useWorkspace } from '../store/workspace'
import { agentOf, focusTerminal, goTo, nameOf, refreshTerminal, reopen, start, stoppedByUs, targets, terminals, terminalsOf, useAgents, type AgentState } from './agents'
import { Backdrop, ripple, setBackdrop } from './backdrop'
import { allowAll, nextWaiting } from './commands'
import { Console, Guards } from './Console'
import { Dialogs } from './Dialogs'
import { Face } from './Face'
import { anim, party, TIME, turnOff, useArrive } from './feel'
import { Guard } from './Guard'
import { Home, Welcome } from './Home'
import { Line } from './Line'
import { Pet } from './Pet'
import { QuestionBox } from './QuestionBox'
import { divide, stepTalk } from './open'
import { closePane, focusedPane, MAIN, stepPane, usePanes } from './panes'
import { Panes } from './Pane'
import { Rail, useRail } from './Rail'
import { openSearch, Search } from './Search'
import { AskCard } from './AskCard'
import { Side } from './Side'
import { findTalk, refreshSoon } from './talks'
import { useBackground } from './background'
import { BADGES, setTab, VIEWS } from './views'
import { useWork } from './work'
import { useAllDone } from './BoardView'
import { openTask } from './board'
import { BrowserLayer } from './BrowserView'
import { watchClicks } from './tips'
import { useLimits } from './usage'
import { cheer, choose, closeTabs, currentTab, fillLine, focusLine, isTab, notify, openSide, openTab, say, TABS, useShell, type Notice, type TabId } from './state'
import { TeamView } from './TeamView'
import { Btn, Sign } from './ui'
import { newAgent } from './wizard'
import { WindowControls } from '../components/WindowControls'

function ConsoleTab(): React.JSX.Element {
  const some = useWorkspace((s) => s.nodes.some((node) => node.type === 'terminal'))
  return some ? <Console /> : <Welcome />
}

setTab('console', ConsoleTab)
setTab('team', TeamView)

// No Essencial, cada aba aparece quando passa a ter o que mostrar
function useTabs(): TabId[] {
  const level = useWorkspace((s) => s.prefs.level)
  const view = useWorkspace((s) => s.view)
  const nodes = useWorkspace((s) => s.nodes)
  const has = (type: string): boolean => nodes.some((node) => node.type === type)
  const agents = nodes.filter((node) => node.type === 'terminal').length
  const earned: Partial<Record<TabId, boolean>> = { console: true, team: agents > 1, board: has('board'), notes: has('note'), browser: has('portal'), images: has('generator') }
  return TABS.filter((id) => VIEWS[id] && (view.tab === id || (!view.closed?.includes(id) && (level === 'completo' || earned[id] || view.tabs?.includes(id)))))
}

export function Shell(): React.JSX.Element {
  const { t } = useT()
  const loaded = useWorkspace((s) => s.loaded)
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const ready = useWorkspace((s) => s.workspaces.length > 0)
  const projects = useShell((s) => s.projects)
  const side = useShell((s) => s.side)
  const comfortable = useWorkspace((s) => s.prefs.comfortableText)
  const stage = useRef<HTMLElement>(null)
  const home = !loaded || projects
  const rail = useRail()
  const tab = useWorkspace(() => currentTab())
  const View = VIEWS[tab] ?? ConsoleTab
  useEvents()
  useShortcuts()
  useLimits()
  useBackground()
  useUpdate()
  useEffect(watchClicks, [])
  useEffect(() => window.spacepart.window.onLeaving(turnOff), [])
  useAllDone(() => {
    party(document.querySelector('.cp-party'))
    cheer()
    say(t0('con.board.allDone'))
  })
  useEffect(() => void (stage.current!.scrollTop = 0), [tab, home])

  return (
    <div className="cp-app" data-reading={comfortable || undefined}>
      <BackdropLayer />
      <Top home={home} />
      <div className="cp-body">
        {!home && rail && <Guard><Rail /></Guard>}
        <Panes>
          {!home && <Tabs />}
          <div className="cp-middle">
            <main className="cp-stage" ref={stage} tabIndex={-1}>
              <Guard key={home ? 'home' : workspaceId + tab}>{!ready ? <Boot /> : home ? <Home /> : <View />}</Guard>
            </main>
            <Guard key={workspaceId}><BrowserLayer home={home} /></Guard>
          </div>
          <div className="cp-foot">
            <Notices />
            <Guards />
            <Asks home={home} />
            <QuestionBox at={MAIN} />
            <Line />
            <Pet home={home} />
          </div>
        </Panes>
        <Guard key={side}><Side /></Guard>
      </div>
      <Search />
      <div className="cp-sweep" aria-hidden="true" />
      <div className="cp-party" aria-hidden="true" />
      <Guard><Dialogs /></Guard>
      <span className="cp-hear" aria-live="polite">{tab && !home ? t(`con.tab.${tab}` as Key) : ''}</span>
    </div>
  )
}

function RailToggle(): React.JSX.Element {
  const { t } = useT()
  const rail = useRail()
  return <button type="button" className="cp-top__button cp-top__rail" title={`${t('con.rail.toggle')} (Ctrl+B)`} aria-label={t('con.rail.toggle')} aria-pressed={rail} onClick={() => usePanes.setState({ rail: !rail })}>☰</button>
}

// Pedidos de permissão e perguntas de quem não está à vista
function Asks({ home }: { home: boolean }): React.JSX.Element | null {
  const asks = useWork((s) => s.asks)
  const panes = usePanes((s) => s.panes)
  const view = useWorkspace((s) => s.view)
  const nodes = useWorkspace((s) => s.nodes)
  const tab = currentTab()
  const seen = (id: string): boolean => panes.some((pane) => pane.talk?.id === id && pane.view === 'chat') ||
    (!home && tab === 'console' && !view.terminal && (!view.solo || view.solo === id) && nodes.some((node) => node.id === id))
  const [first] = asks.filter((ask) => !seen(ask.agentId))
  return first ? <AskCard key={first.id} ask={first} brief /> : null
}

function Boot(): React.JSX.Element {
  const { t } = useT()
  return <p className="cp-boot"><span className="cp-spin">●</span> {t('con.boot')}</p>
}

function Top({ home }: { home: boolean }): React.JSX.Element {
  const { t, tn } = useT()
  const name = useWorkspace((s) => s.name)
  const floor = useWorkspace((s) => s.floor)
  const allow = useShell((s) => s.allow.mode)
  const update = useShell((s) => s.update)
  const agents = useAgents()
  const count = (state: AgentState): number => agents.filter((entry) => entry.state === state).length
  const [working, waiting] = [count('working'), count('waiting')]
  return (
    <header className="cp-top">
      <Face />
      {!home && <RailToggle />}
      <button type="button" className="cp-top__name" data-cmd="projects" title={t('con.projectsHint')} onClick={() => useShell.setState((s) => ({ projects: !s.projects, side: null }))}>{home ? 'CodingParty' : <>{name}<span className="cp-top__caret" aria-hidden="true">▾</span></>}</button>
      {!home && floor && <span className="cp-top__copy">{t('con.isolatedCopy')}</span>}
      <span className="cp-top__state" role="status">
        {!home && working > 0 && <span><Sign state="working" /> {tn('con.working', working)}</span>}
        {!home && working > 0 && waiting > 0 && ' · '}
        {!home && waiting > 0 && <button type="button" className="cp-warn" title="Ctrl+Shift+A" onClick={() => goTo(nextWaiting()?.id ?? '')}>! {tn('con.waiting', waiting)}</button>}
      </span>
      <span className="cp-top__space" />
      {!home && allow && <button type="button" className="cp-top__free" data-cmd="all" title={t('con.all.chipHint')} onClick={() => void allowAll('')}>{t(allow === 'total' ? 'con.all.chipTotal' : 'con.all.chipGuard')}</button>}
      <button type="button" className="cp-top__button" title="Ctrl+K" data-cmd="search" onClick={() => openSearch()}>{t('con.search.button')}</button>
      {!home && <button type="button" className="cp-top__button" title="Ctrl+\" data-cmd="divide" onClick={() => void divide()}>◫ {t('con.pane.divide')}</button>}
      {!home && <button type="button" className="cp-top__button cp-top__new" data-cmd="new" title="Ctrl+Shift+T" onClick={() => void newAgent()}>+ {t('con.newAgentShort')}</button>}
      {update && <button type="button" className="cp-top__button cp-ok" onClick={seeUpdate}>{t('con.update.chip', { version: update })}</button>}
      <button type="button" className="cp-top__button" title="/config" data-cmd="settings" onClick={() => openSide('settings')}>{t('con.settings')}</button>
      <button type="button" className="cp-top__button" title="F1" data-cmd="help" onClick={() => openSide('help')}>{t('con.help')}</button>
      <WindowControls />
    </header>
  )
}

// Botão direito numa aba, como no navegador
async function tabMenu(id: TabId, name: string, shown: TabId[]): Promise<void> {
  const others = shown.filter((tab) => tab !== id && tab !== 'console')
  const closed = (useWorkspace.getState().view.closed ?? []).filter(isTab).filter((tab) => !shown.includes(tab))
  const options = [
    ...(id === 'console' ? [] : [{ label: t0('con.tab.close'), hint: t0('con.tab.closeHint'), value: 'close' as const }]),
    ...(others.length ? [{ label: t0('con.tab.closeOthers'), value: 'others' as const }] : []),
    ...(closed.length ? [{ label: t0('con.tab.reopen'), hint: closed.map((tab) => t0(`con.tab.${tab}` as Key)).join(', '), value: 'reopen' as const }] : [])
  ]
  if (!options.length) return
  const pick = await choose<'close' | 'others' | 'reopen'>(t0('con.tab.menu', { name }), options)
  if (pick === 'close') closeTabs([id], shown)
  if (pick === 'others') closeTabs(others, shown)
  if (pick === 'reopen') openTab(closed.at(-1)!)
}

function Tabs(): React.JSX.Element | null {
  const { t } = useT()
  const tabs = useTabs()
  const level = useWorkspace((s) => s.prefs.level)
  const agents = useAgents()
  const current = currentTab()
  const bar = useRef<HTMLDivElement>(null)
  const mark = useRef<HTMLSpanElement>(null)
  const worst = agents.some(({ state }) => state === 'waiting') ? 'waiting' : agents.some(({ state }) => state === 'working') ? 'working' : null
  const width = `${tabs.join()}${current}${worst}${tabs.map((id) => BADGES[id]?.())}`
  useEffect(() => {
    const el = bar.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (el && mark.current) mark.current.style.transform = `translateX(${el.offsetLeft}px) scaleX(${el.offsetWidth})`
  }, [width, t])
  if (tabs.length < 2) return null
  return (
    <div className="cp-tabs" ref={bar} role="tablist" aria-label={t('con.tabs')}>
      {tabs.map((id, i) => {
        const name = t(`con.tab.${id === 'console' && level !== 'completo' && agents.length < 2 ? 'chat' : id}` as Key)
        return (
        <Fragment key={id}>
        <button type="button" role="tab" className="cp-tab" data-tab={id} aria-selected={id === current} title={t(id === 'console' ? 'con.tab.hintFixed' : 'con.tab.hint', { keys: `Ctrl+Shift+${i + 1}` })} onClick={() => openTab(id)}
          onContextMenu={(e) => { e.preventDefault(); void tabMenu(id, name, tabs) }}
          onAuxClick={(e) => { if (e.button === 1) closeTabs([id], tabs) }} onMouseDown={(e) => { if (e.button === 1) e.preventDefault() }}>
          <span className="cp-tab__n" aria-hidden="true">{i + 1}</span>{name}{BADGES[id]?.()}
          {id === 'team' && worst && <Sign state={worst} />}
        </button>
        {id !== 'console' && <button type="button" className="cp-tab__x" title={t('con.tab.close')} aria-label={`${t('con.tab.close')}: ${name}`} onClick={() => closeTabs([id], tabs)}>×</button>}
        </Fragment>
        )
      })}
      <span className="cp-tabs__mark" ref={mark} />
    </div>
  )
}

function BackdropLayer(): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const backdrop = useRef<Backdrop | null>(null)
  const { background, backgroundStrength, animations } = useWorkspace((s) => s.prefs)
  const theme = useThemeKey()
  const working = useAgents().filter(({ state }) => state === 'working').length
  const options = { style: background, strength: backgroundStrength, light: theme.startsWith('papel/'), motion: motionOn(), working }
  const now = useRef(options)
  now.current = options
  useEffect(() => {
    backdrop.current = new Backdrop(ref.current!, now.current)
    setBackdrop(backdrop.current)
    return () => {
      backdrop.current?.dispose()
      setBackdrop(null)
    }
  }, [])
  // As cores do tema já estão na página quando o estado muda
  useEffect(() => backdrop.current?.set(now.current), [background, backgroundStrength, animations, theme, working])
  return <canvas className="cp-backdrop" ref={ref} aria-hidden="true" />
}

// ---------- Recados acima da linha ----------

const NOTICE_MS = 9000
const NOTICE_ACTION_MS = 25_000

function Notices(): React.JSX.Element {
  const notices = useShell((s) => s.notices)
  return <div className="cp-trail" aria-live="polite">{notices.map((notice) => <NoticeLine key={notice.id} notice={notice} />)}</div>
}

function NoticeLine({ notice }: { notice: Notice }): React.JSX.Element {
  const { t } = useT()
  const ref = useArrive<HTMLDivElement>()
  const dot = useRef<HTMLElement>(null)
  const drop = (): void => useShell.setState((s) => ({ notices: s.notices.filter((one) => one.id !== notice.id) }))
  useEffect(() => {
    // Mensagem entre agentes: o ponto corre de um nome até o outro
    anim(dot.current, [{ transform: 'translateX(0)' }, { transform: 'translateX(4ch)' }], TIME.slow)
    const timer = setTimeout(drop, notice.actions?.length ? NOTICE_ACTION_MS : NOTICE_MS)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="cp-notice" ref={ref}>
      <span className="cp-notice__route">{notice.from}{notice.to && <> <span className="cp-notice__wire" aria-hidden="true"><i ref={dot}>•</i></span> {notice.to}</>}</span>
      <span className="cp-notice__text" title={notice.text}>{notice.to ? `“${notice.text}”` : notice.text}</span>
      {notice.actions?.map((action) => <Btn key={action.label} onClick={() => (drop(), action.run())}>{action.label}</Btn>)}
      <button type="button" className="cp-notice__close" aria-label={t('con.close')} onClick={drop}>×</button>
    </div>
  )
}


// ---------- Versão nova ----------

const UPDATE_FIRST_MS = 6000
const UPDATE_EVERY_MS = 6 * 60 * 60_000

// Baixar e instalar só depois do sim, na janela que mostra o que muda
const seeUpdate = (): void => void window.spacepart.app.installUpdate()

// Confere sem segurar a abertura do app
function useUpdate(): void {
  useEffect(() => {
    const look = (): void => void window.spacepart.app.checkUpdate().then(({ state, version }) => {
      if (state !== 'available' || !version || version === useShell.getState().update) return
      useShell.setState({ update: version })
      say(t0('con.update.text', { version }), { label: t0('con.update.see'), run: seeUpdate })
    })
    const first = setTimeout(look, UPDATE_FIRST_MS)
    const timer = setInterval(look, UPDATE_EVERY_MS)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [])
}

// ---------- O que acontece por fora ----------

function useEvents(): void {
  const agents = useAgents()
  const before = useRef(new Map<string, AgentState>())
  // Ondas e sons quando um agente muda de estado
  useEffect(() => {
    const { chime } = useWorkspace.getState().prefs
    for (const { agent, state } of agents) {
      const was = before.current.get(agent.id)
      before.current.set(agent.id, state)
      if (!was || was === state) continue
      const panel = document.querySelector(`.cp-term[data-id="${CSS.escape(agent.id)}"]`)
      if (state === 'waiting') {
        ripple('warn', panel)
        if (chime && document.hasFocus()) playChime('waiting')
      } else if (was === 'working' && (state === 'done' || state === 'idle')) {
        ripple('ok', panel)
        if (chime && state === 'done' && document.hasFocus()) playChime('done')
      }
    }
  }, [agents.map(({ agent, state }) => agent.id + state).join()])

  const [, setTick] = useState(0)
  useEffect(() => {
    const { pty, app, bus } = window.spacepart
    const offs = [
      pty.onAnyExit(({ id, exitCode }) => {
        if (stoppedByUs(id) || findTalk(id)?.agent.data.unloaded) return
        refreshSoon()
        if (exitCode !== REFUSED_OPTIONS) return useShell.setState((s) => ({ exited: { ...s.exited, [id]: exitCode } }))
        if (!agentOf(id)) return
        say(t0('con.agent.refused', { name: nameOf(id) }))
        void reopen(id)
      }),
      // Reabriu com outra permissão: já está ligado, só as telas se ligam ao processo novo
      pty.onRelaunched((id) => {
        useShell.setState((s) => {
          const { [id]: _, ...exited } = s.exited
          return { exited }
        })
        if (agentOf(id)) useWorkspace.getState().reopenTerminals([id])
        else refreshTerminal(id)
      }),
      // O processo dos terminais caiu
      pty.onLost(() => {
        say(t0('con.lost'), { label: t0('con.lostReopen'), run: () => void window.spacepart.pty.reopenLost().then((ids) => {
          useShell.setState((s) => ({ exited: Object.fromEntries(Object.entries(s.exited).filter(([id]) => !ids.includes(id))) }))
          useWorkspace.getState().reopenTerminals(ids)
        }) })
      }),
      bus.onActivity((_, a) => {
        if (a.kind !== 'message') return
        const [from, to] = [agentOf(a.from), agentOf(a.to)]
        if (!from || !to) return
        ripple('accent', document.querySelector(`.cp-term[data-id="${CSS.escape(from.id)}"]`), 420)
        if (currentTab() !== 'console' || useWorkspace.getState().view.terminal) notify({ from: from.data.title, to: to.data.title, text: a.summary })
      }),
      app.onFocusNode((id) => agentOf(id) && goTo(id)),
      app.onAttentionOpen(() => useShell.getState().side !== 'pending' && openSide('pending'))
    ]
    // Todo agente que aparece ou volta a ficar ligado abre o programa dele, mesmo fora da tela
    const offStore = useWorkspace.subscribe((s, prev) => {
      const target = s.attentionTarget
      if (target?.taskId !== undefined && target.workspaceId === s.workspaceId) {
        const { nodeId, taskId } = target
        setTimeout(() => {
          useWorkspace.setState({ attentionTarget: null })
          openTask(nodeId, taskId)
        })
      }
      if (s.nodes === prev.nodes || s.workspaceId !== prev.workspaceId) return
      const on = new Set(terminalsOf(prev.nodes).filter((agent) => !agent.data.unloaded).map((agent) => agent.id))
      for (const { id, data } of terminalsOf(s.nodes)) if (!data.unloaded && !on.has(id)) setTimeout(() => agentOf(id) && void start(id))
    })
    setTick(1)
    return () => {
      offs.forEach((off) => off())
      offStore()
    }
  }, [])
}

// ---------- Atalhos ----------

function useShortcuts(): void {
  const tabs = useTabs()
  const live = useRef(tabs)
  live.current = tabs
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const take = (run: () => void): void => {
        e.preventDefault()
        e.stopPropagation()
        run()
      }
      const { side, question, keyboardIn, maximized, projects } = useShell.getState()
      const only = e.ctrlKey && !e.altKey && !e.shiftKey
      if (only && e.code === 'KeyK') return take(openSearch)
      const { loaded } = useWorkspace.getState()
      if (document.querySelector('.dialog-backdrop')) return
      if (e.key === 'F1') return take(() => openSide('help'))
      if (e.key === 'Escape' && !keyboardIn && !question && !document.querySelector('.cp-menu:not([hidden])')) {
        if (side) return take(() => openSide(null))
        if (projects && loaded) return take(() => useShell.setState({ projects: false }))
        if (maximized) return take(() => useShell.setState({ maximized: null }))
      }
      if (!loaded || projects) return
      const all = terminals()
      if (only && e.code === 'KeyB') return take(() => (document.querySelector<HTMLElement>('.cp-top__rail'))?.click())
      if (only && (e.key === '\\' || e.code === 'Backslash' || e.code === 'IntlBackslash')) return take(() => void divide())
      if (e.ctrlKey && e.key === 'Tab') return take(() => stepTalk(e.shiftKey ? -1 : 1))
      if (e.ctrlKey && e.altKey && e.code === 'KeyW') {
        const pane = focusedPane()
        return pane ? take(() => (closePane(pane.id), requestAnimationFrame(focusLine))) : undefined
      }
      if (e.ctrlKey && e.altKey && /^Arrow(Left|Right)$/.test(e.key) && usePanes.getState().panes.length) {
        return take(() => {
          stepPane(e.key === 'ArrowRight' ? 1 : -1)
          requestAnimationFrame(focusLine)
        })
      }
      if (e.ctrlKey && e.altKey && /^Arrow/.test(e.key) && currentTab() === 'team' && all.length) {
        return take(() => {
          const step = /Right|Down/.test(e.key) ? 1 : -1
          const from = all.findIndex((agent) => agent.id === (keyboardIn ?? targets()[0]?.id))
          const next = all[(from + step + all.length) % all.length]
          if (maximized) useShell.setState({ maximized: next.id })
          focusTerminal(next.id)
        })
      }
      if (!e.ctrlKey || !e.shiftKey || e.altKey) return
      if (e.code === 'Space') {
        return take(() => {
          if (keyboardIn) return focusLine()
          const [agent] = targets()
          if (agent) goTo(agent.id)
        })
      }
      if (e.code === 'KeyA') return take(() => (nextWaiting() ? goTo(nextWaiting().id) : say(t0('con.nobodyWaiting'))))
      if (e.code === 'KeyT') return take(() => void newAgent())
      if (e.code === 'KeyP') return take(() => fillLine('/'))
      if (e.code === 'KeyF' && currentTab() === 'team' && all.length) return take(() => useShell.setState({ maximized: maximized ? null : keyboardIn ?? targets()[0]?.id ?? all[0].id }))
      const digit = /^Digit([1-9])$/.exec(e.code)
      const tab = digit && live.current[Number(digit[1]) - 1]
      if (tab) take(() => openTab(tab))
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}
