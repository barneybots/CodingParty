import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { AGENT_LABELS } from '@shared/ipc'
import type { Key } from '@shared/i18n'
import { useT } from '../i18n'
import { hasConversation } from './agents'
import { ChangesOf } from './ChangesView'
import { Flow } from './Console'
import { FilesOf } from './FilesView'
import { Guard } from './Guard'
import { Line } from './Line'
import { openTalk, talkMenu } from './open'
import { ALONE, closePane, focusPane, MAIN, MIN_WIDTH, patchPane, usePanes, type Pane, type TalkRef, type TalkView } from './panes'
import { QuestionBox } from './QuestionBox'
import { TALK_TYPE } from './Rail'
import { VIEWS } from './views'
import { talkName, useTalk, useTalkState, type FoundTalk } from './talks'
import { AgentPanel } from './TeamView'
import { useWorkspace } from '../store/workspace'
import { Empty, StateLabel } from './ui'

// Os painéis lado a lado. A coluna principal vem pronta (children) e fica sempre montada: é nela
// que moram as abas do projeto e as páginas do navegador.

export function Panes({ children }: { children: React.ReactNode }): React.JSX.Element {
  const { t } = useT()
  const { panes, focus, sizes, narrow } = usePanes()
  const box = useRef<HTMLDivElement>(null)
  const [drop, setDrop] = useState<number | null>(null)
  const count = panes.length + 1

  useLayoutEffect(() => {
    const el = box.current!
    const measure = (): void => {
      const tight = panes.length > 0 && el.clientWidth / count < MIN_WIDTH
      if (tight !== usePanes.getState().narrow) usePanes.setState({ narrow: tight })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [count])

  const active = panes.some((pane) => pane.id === focus) ? focus : MAIN
  const share = (id: string): React.CSSProperties => (narrow ? {} : { flexGrow: sizes[id] ?? 1 })
  // Onde o painel arrastado entraria: 0 é logo depois da coluna principal
  const placeAt = (x: number): number => {
    const boxes = [...box.current!.querySelectorAll<HTMLElement>(':scope > .cp-pane:not(.cp-pane--main)')].map((el) => el.getBoundingClientRect())
    const at = boxes.findIndex((rect) => x < rect.left + rect.width / 2)
    return at < 0 ? panes.length : at
  }
  const taking = (e: React.DragEvent): boolean => e.dataTransfer.types.includes(TALK_TYPE)
  return (
    <div className={`cp-panes${narrow ? ' is-narrow' : ''}`} ref={box} data-count={count}
      onDragOver={(e) => {
        if (!taking(e)) return
        e.preventDefault()
        e.stopPropagation()
        setDrop(placeAt(e.clientX))
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDrop(null)}
      onDropCapture={(e) => {
        if (!taking(e)) return
        e.preventDefault()
        e.stopPropagation()
        setDrop(null)
        void openTalk(JSON.parse(e.dataTransfer.getData(TALK_TYPE)) as TalkRef, true, placeAt(e.clientX))
      }}>
      {narrow && (
        <div className="cp-panes__strip" role="tablist" aria-label={t('con.pane.strip')}>
          <button type="button" role="tab" aria-selected={active === MAIN} onClick={() => focusPane(MAIN)}>{t('con.pane.main')}</button>
          {panes.map((pane) => <StripTab key={pane.id} pane={pane} on={active === pane.id} />)}
        </div>
      )}
      <section className={`cp-pane cp-pane--main${active === MAIN && panes.length ? ' is-active' : ''}${narrow && active !== MAIN ? ' is-away' : ''}`} data-pane={MAIN} style={share(MAIN)}
        inert={narrow && active !== MAIN} onFocusCapture={() => focusPane(MAIN)} onPointerDownCapture={() => focusPane(MAIN)}>
        {children}
      </section>
      {panes.map((pane, i) => (!narrow || pane.id === active) && (
        <Fragment key={pane.id}>
          {!narrow && <Grip left={i ? panes[i - 1].id : MAIN} right={pane.id} />}
          <PaneView pane={pane} active={active === pane.id} style={share(pane.id)} />
        </Fragment>
      ))}
      {drop !== null && <div className="cp-panes__drop" aria-hidden="true">{t('con.pane.drop')}</div>}
    </div>
  )
}

function StripTab({ pane, on }: { pane: Pane; on: boolean }): React.JSX.Element {
  const { t } = useT()
  const talk = useTalk(pane.talk?.id)
  return <button type="button" role="tab" aria-selected={on} onClick={() => focusPane(pane.id)}>{talk ? talkName(talk.agent.data, talk.topic) : t(`con.tab.${pane.tool ?? 'console'}` as Key)}</button>
}

const MIN_SHARE = 0.18

function Grip({ left, right }: { left: string; right: string }): React.JSX.Element {
  const { t } = useT()
  const move = (el: HTMLElement, x: number | null, step = 0): void => {
    const { sizes } = usePanes.getState()
    const [a, b] = [el.previousElementSibling!.getBoundingClientRect(), el.nextElementSibling!.getBoundingClientRect()]
    const sum = (sizes[left] ?? 1) + (sizes[right] ?? 1)
    const now = x === null ? a.width / (a.width + b.width) + step : (x - a.left) / (a.width + b.width)
    const part = Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, now))
    usePanes.setState({ sizes: { ...sizes, [left]: sum * part, [right]: sum * (1 - part) } })
  }
  return (
    <div className="cp-grip" role="separator" tabIndex={0} aria-label={t('con.divider')} aria-orientation="vertical"
      onPointerDown={(e) => {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && move(e.currentTarget, e.clientX)}
      onDoubleClick={() => usePanes.setState({ sizes: {} })}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -0.03, ArrowRight: 0.03 }[e.key]
        if (!step || e.ctrlKey) return
        e.preventDefault()
        move(e.currentTarget, null, step)
      }} />
  )
}

const TALK_VIEWS: TalkView[] = ['chat', 'terminal', 'changes', 'files']

export function PaneView({ pane, active, style }: { pane: Pane; active: boolean; style?: React.CSSProperties }): React.JSX.Element {
  const { t } = useT()
  const talk = useTalk(pane.talk?.id)
  const Tool = pane.tool && VIEWS[pane.tool]
  const mine = (): void => focusPane(pane.id)
  return (
    <section className={`cp-pane${active ? ' is-active' : ''}`} data-pane={pane.id} style={style} onFocusCapture={mine} onPointerDownCapture={mine}
      aria-label={talk ? talkName(talk.agent.data, talk.topic) : pane.tool && t(`con.tab.${pane.tool}` as Key)}>
      {talk && pane.talk ? <TalkPane pane={pane} talk={talk} active={active} /> : (
        <>
          <header className="cp-pane__head">
            <span className="cp-pane__name">{pane.tool ? t(`con.tab.${pane.tool}` as Key) : ''}</span>
            <Close id={pane.id} />
          </header>
          <div className="cp-stage"><Guard key={pane.tool}>{Tool ? <Tool /> : <Empty text={t('con.pane.gone')} />}</Guard></div>
        </>
      )}
    </section>
  )
}

const Close = ({ id }: { id: string }): React.JSX.Element | null => {
  const { t } = useT()
  return ALONE ? null : <button type="button" className="cp-term__tool" title={`${t('con.pane.close')} (Ctrl+Alt+W)`} aria-label={t('con.pane.close')} onClick={(e) => (e.stopPropagation(), closePane(id))}>×</button>
}

function TalkPane({ pane, talk, active }: { pane: Pane; talk: FoundTalk; active: boolean }): React.JSX.Element {
  const { t } = useT()
  const { agent, workspaceId, project, folder } = talk
  const ref = { id: agent.id, workspaceId }
  const state = useTalkState(agent, workspaceId)
  const readable = hasConversation(agent.data.kind)
  const view = pane.view === 'chat' && !readable ? 'terminal' : pane.view ?? 'chat'
  const open = useWorkspace((s) => s.workspaceId)
  const name = talkName(agent.data, talk.topic)
  return (
    <>
      <header className="cp-pane__head" onContextMenu={(e) => {
        e.preventDefault()
        void talkMenu(ref)
      }}>
        <button type="button" className="cp-pane__name" title={t('con.agentOptions', { name })} onClick={() => void talkMenu(ref)}>{name}</button>
        <span className="cp-pane__info">{[name === agent.data.title ? '' : agent.data.title, AGENT_LABELS[agent.data.kind], workspaceId === open ? '' : project].filter(Boolean).join(' · ')}</span>
        <StateLabel state={state} />
        <Close id={pane.id} />
      </header>
      <div className="cp-pane__views" role="tablist" aria-label={t('con.tabs')}>
        {TALK_VIEWS.filter((id) => id !== 'chat' || readable).map((id) => (
          <button key={id} type="button" role="tab" aria-selected={id === view} onClick={() => patchPane(pane.id, { view: id })}>{t(`con.pane.${id}` as Key)}</button>
        ))}
      </div>
      <div className="cp-stage">
        <Guard key={agent.id + view}>
          {view === 'chat' && <Flow agents={[{ agent, state }]} solo={agent.id} />}
          {view === 'terminal' && <div className="cp-solo"><AgentPanel id={agent.id} solo /></div>}
          {view === 'changes' && <ChangesOf folder={folder} agentId={agent.id} />}
          {view === 'files' && <FilesOf root={folder} where={pane.id} />}
        </Guard>
      </div>
      <div className="cp-foot">
        <QuestionBox at={pane.id} />
        <Line key={agent.id} talk={ref} active={active} />
      </div>
    </>
  )
}
