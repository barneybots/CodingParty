import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AGENT_LABELS, REFUSED_OPTIONS } from '@shared/ipc'
import { useT } from '../i18n'
import { useWorkspace } from '../store/workspace'
import { TerminalView } from '../terminal/TerminalView'
import { close, reopen, stateOf, teamsOf, useAgents } from './agents'
import { call, drawFrame, useSlide } from './feel'
import { focusPane, usePanes } from './panes'
import { openSide, useShell } from './state'
import { useTalk } from './talks'
import { Btn, Empty, Pages, StateLabel } from './ui'
import { newAgent } from './wizard'

// Abrir muitos terminais de uma vez travava a troca de aba: as molduras aparecem na hora, e os
// terminais entram um por quadro
let queue = Promise.resolve()
function useTurn(): boolean {
  const [mine, setMine] = useState(false)
  useEffect(() => {
    let here = true
    queue = queue.then(() => {
      if (!here) return
      setMine(true)
      return new Promise((next) => setTimeout(next, 16))
    })
    return () => {
      here = false
    }
  }, [])
  return mine
}

// Um agente: cabeçalho, estado e o terminal real dele
export function AgentPanel({ id, solo, style }: { id: string; solo?: boolean; style?: React.CSSProperties }): React.JSX.Element | null {
  const { t } = useT()
  const ref = useRef<HTMLElement>(null)
  const turn = useTurn()
  const talk = useTalk(id)
  const agent = talk?.agent
  const lead = useWorkspace((s) => teamsOf(s.nodes).some((team) => team.data.lead === id))
  const role = useWorkspace((s) => (agent?.type === 'terminal' ? s.roles.find((entry) => entry.id === agent.data.roleId)?.name : undefined))
  const state = useWorkspace((s) => (agent ? stateOf(agent, s, useShell.getState().exited) : 'idle'))
  const exited = useShell((s) => s.exited[id])
  const active = useShell((s) => s.keyboardIn === id)
  const maximized = useShell((s) => s.maximized === id)
  const { terminalFontSize, terminalFont } = useWorkspace((s) => s.prefs)
  const workspaceId = talk?.workspaceId ?? ''

  useEffect(() => drawFrame(ref.current), [])
  useEffect(() => {
    if (state === 'waiting') call(ref.current?.querySelector('.cp-state'))
  }, [state])
  if (!agent) return null

  const { title, kind, cwd, unloaded } = agent.data
  const off = unloaded || exited !== undefined
  const shown = exited === undefined ? state : exited === 0 ? 'off' : 'error'
  const enter = (): void => {
    useShell.setState({ keyboardIn: id })
    useWorkspace.getState().clearAttention(id)
  }
  return (
    <section className={`cp-term${active ? ' is-active' : ''}`} ref={ref} data-id={id} data-state={shown} style={style} aria-label={title}
      onFocus={(e) => e.target.closest('.term-node__body') && enter()}
      onBlur={() => useShell.setState((s) => (s.keyboardIn === id ? { keyboardIn: null } : {}))}>
      <header className="cp-term__head" onDoubleClick={() => !solo && useShell.setState({ maximized: maximized ? null : id })}>
        <button type="button" className="cp-term__name" title={t('con.agentOptions', { name: title })} onClick={() => openSide('agent', id)}>{title}</button>
        <span className="cp-term__info">· {[AGENT_LABELS[kind], lead ? t('con.team.leads') : role].filter(Boolean).join(' · ')}</span>
        <StateLabel state={shown} />
        <button type="button" className="cp-term__tool" title={t('con.agentOptions', { name: title })} aria-label={t('con.agentOptions', { name: title })} onClick={() => openSide('agent', id)}>…</button>
        {!solo && <button type="button" className="cp-term__tool" title={`${t(maximized ? 'con.restore' : 'con.maximize')} (Ctrl+Shift+F)`} aria-label={`${t(maximized ? 'con.restore' : 'con.maximize')}: ${title}`} aria-pressed={maximized} onClick={() => useShell.setState({ maximized: maximized ? null : id })}>□</button>}
        {!solo && <button type="button" className="cp-term__tool" title={t('con.closeAgent', { name: title })} aria-label={t('con.closeAgent', { name: title })} onClick={() => void close(id)}>×</button>}
      </header>
      <div className="cp-term__tag"><span>{t('con.realTerminal')}</span><span title={cwd}>{cwd}</span></div>
      <div className="cp-term__screen">
        {turn && <TerminalView id={id} workspaceId={workspaceId} kind={kind} cwd={cwd} fontSize={terminalFontSize} fontFamily={terminalFont || undefined}
          onExit={(code) => code !== REFUSED_OPTIONS && useShell.setState((s) => ({ exited: { ...s.exited, [id]: code } }))} />}
        {off && (
          <div className="cp-term__off">
            <p>{unloaded ? t('con.agent.asleep') : t('con.agent.left')}</p>
            <div className="cp-btns"><Btn strong onClick={() => void reopen(id)}>{t('con.agent.turnOn')}</Btn></div>
          </div>
        )}
      </div>
    </section>
  )
}

type Place = [x: number, y: number, width: number, height: number]

// Onde fica cada painel, em partes de 0 a 1
export function places(n: number, x: number, y: number): Place[] {
  if (n <= 1) return [[0, 0, 1, 1]]
  if (n === 2) return [[0, 0, x, 1], [x, 0, 1 - x, 1]]
  if (n === 3) return [[0, 0, x, 1], [x, 0, 1 - x, y], [x, y, 1 - x, 1 - y]]
  if (n === 4) return [[0, 0, x, y], [x, 0, 1 - x, y], [0, y, x, 1 - y], [x, y, 1 - x, 1 - y]]
  // Cinco ou mais: linhas do mesmo tamanho; a última linha divide a largura entre os que sobram
  const cols = Math.ceil(Math.sqrt(n))
  const rows = Math.ceil(n / cols)
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / cols)
    const inRow = row === rows - 1 ? n - cols * (rows - 1) : cols
    return [(i % cols) / inRow, row / rows, 1 / inRow, 1 / rows]
  })
}

const GAP = 8

function Divider({ axis, at, box, onMove, onEnd }: { axis: 'x' | 'y'; at: number; box: React.CSSProperties; onMove(at: number): void; onEnd(): void }): React.JSX.Element {
  const { t } = useT()
  const area = (el: Element): DOMRect => el.parentElement!.getBoundingClientRect()
  const clamp = (value: number): number => Math.min(0.8, Math.max(0.2, value))
  return (
    <div className={`cp-divider cp-divider--${axis}`} style={box} role="separator" tabIndex={0} aria-label={t('con.divider')} aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'} aria-valuenow={Math.round(at * 100)}
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const rect = area(e.currentTarget)
        onMove(clamp(axis === 'x' ? (e.clientX - rect.left) / rect.width : (e.clientY - rect.top) / rect.height))
      }}
      onPointerUp={onEnd}
      onDoubleClick={() => (onMove(0.5), onEnd())}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -0.03, ArrowUp: -0.03, ArrowRight: 0.03, ArrowDown: 0.03 }[e.key]
        if (!step || e.ctrlKey) return
        e.preventDefault()
        onMove(clamp(at + step))
        onEnd()
      }} />
  )
}

export function TeamView(): React.JSX.Element {
  const { t } = useT()
  const agents = useAgents()
  const maximized = useShell((s) => s.maximized)
  const beside = usePanes((s) => s.panes)
  const saved = useWorkspace((s) => s.view)
  const [split, setSplit] = useState({ x: saved.splitX ?? 0.5, y: saved.splitY ?? 0.5 })
  const teams = teamsOf(useWorkspace((s) => s.nodes))
  const team = teams.length > 1 ? teams.find((one) => one.id === saved.team) : undefined
  const shown = agents.filter(({ agent }) => (maximized ? agent.id === maximized : !team || team.data.members.includes(agent.id)))
  const list = shown.length ? shown : agents
  const area = useSlide<HTMLDivElement>('.cp-term', `${list.map(({ agent }) => agent.id)}${maximized}`)

  // Tamanho novo dos painéis durante o arraste: os terminais se ajustam sozinhos (ResizeObserver)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    const measure = (): void => setSize({ w: el.clientWidth - GAP, h: el.clientHeight - GAP })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [area, agents.length === 0])

  if (!agents.length) return <Empty text={t('con.team.empty')} action={t('con.team.first')} run={() => void newAgent()} />
  const n = list.length
  const spots = places(n, split.x, split.y)
  const save = (): void => useWorkspace.getState().setView({ splitX: split.x, splitY: split.y })
  return (
    <div className={teams.length > 1 ? 'cp-split' : 'cp-split cp-split--bare'}>
    {teams.length > 1 && <Pages list={[['', t('con.everyone')], ...teams.map((one): [string, string] => [one.id, one.data.title])]} value={team?.id ?? ''} onPick={(id) => {
      useShell.setState({ maximized: null })
      useWorkspace.getState().setView({ team: id || undefined })
    }} />}
    <div className="cp-panels" ref={area}>
      {size.w > 0 && list.map(({ agent }, i) => {
        const [x, y, w, h] = spots[i]
        const box = { left: GAP + x * size.w, top: GAP + y * size.h, width: w * size.w - GAP, height: h * size.h - GAP }
        // Um terminal só cabe num lugar: o que está num painel ao lado continua nele
        const pane = beside.find((one) => one.talk?.id === agent.id && one.view === 'terminal')
        return pane ? (
          <section key={agent.id} className="cp-term cp-term--away" style={box} aria-label={agent.data.title}>
            <p>{t('con.pane.beside', { name: agent.data.title })}</p>
            <div className="cp-btns"><Btn onClick={() => focusPane(pane.id)}>{t('con.pane.go')}</Btn></div>
          </section>
        ) : <AgentPanel key={agent.id} id={agent.id} style={box} />
      })}
      {!maximized && n >= 2 && n <= 4 && <Divider axis="x" at={split.x} box={{ left: split.x * size.w }} onMove={(x) => setSplit((s) => ({ ...s, x }))} onEnd={save} />}
      {!maximized && (n === 3 || n === 4) && <Divider axis="y" at={split.y} box={{ top: split.y * size.h, left: n === 3 ? GAP + split.x * size.w : GAP }} onMove={(y) => setSplit((s) => ({ ...s, y }))} onEnd={save} />}
    </div>
    </div>
  )
}
