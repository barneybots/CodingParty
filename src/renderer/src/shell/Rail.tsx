import { useMemo, useState, useSyncExternalStore } from 'react'
import { AGENT_LABELS } from '@shared/ipc'
import type { TalkInfo, TalkProject } from '@shared/work'
import { useT } from '../i18n'
import { useWorkspace } from '../store/workspace'
import { stateNow, type AgentState } from './agents'
import { newTalk, openTalk, showAll, talkMenu } from './open'
import { usePanes } from './panes'
import { openProject, pickFolder } from './projects'
import { fold } from './refs'
import { openSide, useShell } from './state'
import { archiveTalk, asNode, talkName, useProjects } from './talks'
import { Bar, Btn, Sign } from './ui'
import { resetsIn, toneOf, useLimitList } from './usage'
import { useWork } from './work'

// A barra das conversas: quem precisa da pessoa em cima, depois as fixadas e os projetos

const FEW = 4
export const TALK_TYPE = 'text/cp-talk'

interface Entry {
  talk: TalkInfo
  project: TalkProject
  state: AgentState
}

const SMALL = matchMedia('(max-width: 900px)')
const useSmall = (): boolean => useSyncExternalStore((changed) => {
  SMALL.addEventListener('change', changed)
  return () => SMALL.removeEventListener('change', changed)
}, () => SMALL.matches)

// Sem escolha da pessoa, aparece a partir da segunda conversa
export function useRail(): boolean {
  const rail = usePanes((s) => s.rail)
  const level = useWorkspace((s) => s.prefs.level)
  const projects = useProjects()
  const small = useSmall()
  if (rail !== undefined) return rail
  if (small) return false
  return level === 'completo' || projects.reduce((n, project) => n + project.talks.filter((talk) => !talk.data.archived).length, 0) > 1
}

function ago(at: number, t: ReturnType<typeof useT>['t'], locale: string): string {
  if (!at) return ''
  const minutes = Math.floor((Date.now() - at) / 60_000)
  if (minutes < 1) return t('con.rail.now')
  if (minutes < 60) return `${minutes} min`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / 60 / 24)} d`
  return new Date(at).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })
}

export function Rail(): React.JSX.Element {
  const limits = useLimitList((s) => s.list)
  const { t, tn } = useT()
  const projects = useProjects()
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const [text, setText] = useState('')
  const [more, setMore] = useState<Record<string, boolean>>({})
  const [archive, setArchive] = useState(false)
  const status = useWorkspace((s) => s.status)
  const stopReason = useWorkspace((s) => s.stopReason)
  const attention = useWorkspace((s) => s.attention)
  const exited = useShell((s) => s.exited)
  const asks = useWork((s) => s.asks)

  const all = useMemo(() => projects.flatMap((project) => project.talks.map((talk): Entry => ({
    talk, project, state: asks.some((ask) => ask.agentId === talk.id) ? 'waiting' : talk.data.archived ? 'off' : stateNow(asNode(talk))
  }))), [projects, status, stopReason, attention, exited, asks])
  const words = fold(text).split(/\s+/).filter(Boolean)
  const fits = ({ talk, project }: Entry): boolean => words.every((word) => fold(`${talkName(talk.data, talk.topic)} ${talk.data.title} ${project.name} ${AGENT_LABELS[talk.data.kind]}`).includes(word))
  const live = all.filter(({ talk }) => !talk.data.archived).filter(fits)
  const waiting = live.filter(({ state }) => state === 'waiting')
  const pinned = live.filter(({ talk }) => talk.data.pinned)
  const archived = all.filter(({ talk }) => talk.data.archived).filter(fits)
  const row = (entry: Entry, where: string): React.JSX.Element => <Row key={where + entry.talk.id} entry={entry} project={where !== 'project'} />

  // O limite mais perto do fim
  const top = limits.flatMap(({ kind, windows }) => windows.map((one) => ({ kind, ...one }))).sort((a, b) => b.usedPercent - a.usedPercent)[0]
  return (
    <nav className="cp-rail" aria-label={t('con.rail.title')}>
      <div className="cp-rail__top">
        <input value={text} placeholder={t('con.rail.find')} aria-label={t('con.rail.find')} spellCheck={false} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && live[0]) void openTalk({ id: live[0].talk.id, workspaceId: live[0].project.id })
            if (e.key === 'Escape') setText('')
          }} />
      </div>
      <div className="cp-rail__list">
        {waiting.length > 0 && <section data-group="waiting"><h3 className="cp-warn">{t('con.rail.waiting')}</h3>{waiting.map((entry) => row(entry, 'waiting'))}</section>}
        {pinned.length > 0 && <section><h3>{t('con.rail.pinned')}</h3>{pinned.map((entry) => row(entry, 'pinned'))}</section>}
        {projects.filter((project) => project.folder || project.talks.length).map((project) => {
          const mine = live.filter((entry) => entry.project.id === project.id).sort((a, b) => (project.id === workspaceId ? 0 : b.talk.at - a.talk.at))
          if (words.length && !mine.length) return null
          const shown = words.length || more[project.id] || project.id === workspaceId ? mine : mine.slice(0, FEW)
          return (
            <section key={project.id} className={project.id === workspaceId ? 'is-open' : ''}>
              <h3>
                <button type="button" className="cp-rail__project" title={project.folder} onClick={() => void openProject(project.id).then(showAll)}>{project.name}{project.copy && <span className="cp-dim"> {t('con.rail.copy')}</span>}</button>
                <button type="button" className="cp-rail__add" title={t('con.rail.new')} aria-label={`${t('con.rail.new')}: ${project.name}`} onClick={(e) => void newTalk(project.id, e.altKey)}>+</button>
              </h3>
              {shown.map((entry) => row(entry, 'project'))}
              {mine.length > shown.length && <button type="button" className="cp-rail__more" onClick={() => setMore({ ...more, [project.id]: true })}>{tn('con.rail.more', mine.length - shown.length)}</button>}
            </section>
          )
        })}
        {words.length > 0 && !live.length && !archived.length && <p className="cp-dim">{t('con.rail.none')}</p>}
        {archived.length > 0 && (
          <section>
            <h3><button type="button" className="cp-rail__project cp-dim" aria-expanded={archive} onClick={() => setArchive(!archive)}>{archive ? '▾' : '▸'} {tn('con.rail.archived', archived.length)}</button></h3>
            {(archive || words.length > 0) && archived.map(({ talk, project }) => (
              <div key={talk.id} className="cp-rail__row is-archived">
                <span className="cp-rail__name" title={project.name}>{talkName(talk.data, talk.topic)}</span>
                <Btn onClick={() => void archiveTalk({ id: talk.id, workspaceId: project.id }, false)}>{t('con.rail.unarchive')}</Btn>
              </div>
            ))}
          </section>
        )}
      </div>
      <div className="cp-rail__foot">
        {top && <button type="button" className={`cp-rail__use ${toneOf(top.usedPercent)}`} title={`${AGENT_LABELS[top.kind]} · ${top.label}${top.resetsAt ? ` · ${resetsIn(top.resetsAt)}` : ''}`} onClick={() => openSide('usage')}>{t('con.rail.use')} <Bar percent={top.usedPercent} /> {Math.round(top.usedPercent)}%</button>}
        <Btn onClick={() => void pickFolder()}>{t('con.home.pick')}</Btn>
        <Btn title={t('con.rail.pastHint')} onClick={() => openSide('past')}>{t('con.rail.past')}</Btn>
      </div>
    </nav>
  )
}

function Row({ entry: { talk, project, state }, project: showProject }: { entry: Entry; project: boolean }): React.JSX.Element {
  const { t } = useT()
  const language = useWorkspace((s) => s.prefs.language)
  const { panes, focus } = usePanes()
  const main = useWorkspace((s) => s.workspaceId === project.id && s.view.solo === talk.id)
  const queued = useWork((s) => s.queues[talk.id]?.length ?? 0)
  const pane = panes.find((one) => one.talk?.id === talk.id)
  const ref = { id: talk.id, workspaceId: project.id }
  const name = talkName(talk.data, talk.topic)
  const here = pane ? pane.id === focus : main && focus === 'main'
  return (
    <div className={`cp-rail__row${pane || main ? ' is-shown' : ''}${here ? ' is-here' : ''}`} data-talk={talk.id} data-state={state} draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(TALK_TYPE, JSON.stringify(ref))
        e.dataTransfer.effectAllowed = 'copyMove'
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        void talkMenu(ref)
      }}>
      <button type="button" className="cp-rail__talk" title={t('con.rail.rowHint', { name })} aria-current={here || undefined} onClick={(e) => void openTalk(ref, e.altKey || e.ctrlKey)}>
        <span className="cp-rail__name"><Sign state={state} /> {name}</span>
        <span className="cp-rail__info">{[name === talk.data.title ? AGENT_LABELS[talk.data.kind] : talk.data.title, showProject ? project.name : '', queued ? t('con.rail.queued', { n: queued }) : '', ago(talk.at, t, language)].filter(Boolean).join(' · ')}</span>
      </button>
      <button type="button" className="cp-rail__side" title={t('con.rail.side')} aria-label={`${t('con.rail.side')}: ${name}`} onClick={() => void openTalk(ref, true)}>◫</button>
      <button type="button" className="cp-rail__side" title={t('con.options')} aria-label={`${t('con.options')}: ${name}`} onClick={() => void talkMenu(ref)}>…</button>
    </div>
  )
}
