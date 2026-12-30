import { useEffect, useState } from 'react'
import { ATTENTION_GROUP, ATTENTION_GROUPS, type AttentionGroup } from '@shared/attention'
import { AGENT_LABELS, type ActivityEntry, type AgentKind, type AttentionItem, type BrainNote, type TokenTotals, type UsageScan } from '@shared/ipc'
import type { Key } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace } from '../store/workspace'
import { agentOf, goTo, terminals } from './agents'
import { openTask } from './board'
import { openProject } from './projects'
import { openSide, openTab, say, useShell } from './state'
import { share } from './teams'
import { Bar, Btn } from './ui'
import { resetsIn, tokens, toneOf, useLimits } from './usage'
import { useImage } from './useImage'

// ---------- Uso ----------

// Papéis que só coordenam: se fazem o trabalho dos outros, gastam mais do que precisam
const COORDINATORS = new Set(['cerebro', 'lider', 'regente'])
const HANDS_ON = 3
const FULL = 80

export function Usage(): React.JSX.Element {
  const { t, tn } = useT()
  const limits = useLimits()
  const usage = useWorkspace((s) => s.usage)
  const roles = useWorkspace((s) => s.roles)
  const nodes = useWorkspace((s) => s.nodes)
  const [scan, setScan] = useState<UsageScan | null>(null)
  const [busy, setBusy] = useState(true)
  const load = (force: boolean): void => {
    setBusy(true)
    void window.spacepart.usage.scan(force).then(setScan).finally(() => setBusy(false))
  }
  useEffect(() => load(false), [])

  const agents = terminals()
  const here = new Set(agents.map((agent) => agent.data.kind))
  const spentOf = (kind: AgentKind): TokenTotals | null | undefined => (kind === 'claude' || kind === 'codex' || kind === 'opencode' ? scan?.[kind] : undefined)
  const kinds = (['claude', 'codex', 'opencode'] as AgentKind[]).filter((kind) => here.has(kind) || limits.some((one) => one.kind === kind && one.windows.length) || spentOf(kind)?.week)
  const measured = agents.filter((agent) => usage[agent.id]).sort((a, b) => usage[b.id].percent - usage[a.id].percent)
  const tips = agents.flatMap(({ id, data }) => {
    const now = usage[id]
    const role = roles.find((one) => one.id === data.roleId)
    const leads = COORDINATORS.has(data.roleId ?? '') || role?.coordinatorOnly
    return [
      ...(now && leads && (now.handsOn ?? 0) >= HANDS_ON ? [t('panels.alertHandsOn', { title: data.title, role: role?.name ?? t('panels.coordinator'), n: now.handsOn! })] : []),
      ...(now && now.percent >= FULL ? [t('panels.alertNearLimit', { title: data.title, n: now.percent })] : []),
      ...(leads && data.kind === 'claude' && data.model === 'opus' ? [t('panels.alertOpus', { title: data.title })] : [])
    ].map((text) => ({ id, text }))
  })
  void nodes
  return (
    <>
      {!kinds.length && <p className="cp-dim">{busy ? t('panels.summingTokens') : t('con.usage.none')}</p>}
      {kinds.map((kind) => {
        const limit = limits.find((one) => one.kind === kind)
        const spent = spentOf(kind)
        return (
          <section key={kind} className="cp-setting">
            <h3>{AGENT_LABELS[kind]}</h3>
            {limit?.windows.map((one) => (
              <div key={one.label} className="cp-usage">
                <span>{one.label}</span> <span className={toneOf(one.usedPercent)}><Bar percent={one.usedPercent} /></span>
                {one.resetsAt && <span className="cp-dim">{resetsIn(one.resetsAt)}</span>}
              </div>
            ))}
            {limit?.note && <p className="cp-dim">{limit.note}</p>}
            {kind === 'opencode' && <p className="cp-dim">{t('panels.opencodeNoLimit')}</p>}
            {spent && <p>{t('con.usage.tokens', { today: tokens(spent.today), week: tokens(spent.week) })}</p>}
            {spent && spent.models.length > 1 && <details className="cp-did"><summary>{t('con.usage.models')}</summary>{spent.models.map((model) => <div key={model.name} className="cp-pair"><kbd>{model.name}</kbd><span>{tokens(model.tokens)}</span></div>)}</details>}
          </section>
        )
      })}
      {measured.length > 0 && (
        <section className="cp-setting">
          <h3>{t('con.usage.memory')}</h3>
          <p className="cp-dim">{t('con.usage.memoryHint')}</p>
          {measured.map(({ id, data }) => (
            <button key={id} type="button" className="cp-step" title={(usage[id].handsOn ?? 0) > 0 ? tn('panels.handsOn', usage[id].handsOn!) : undefined} onClick={() => goTo(id)}>
              <span>{data.title}</span> <span className={toneOf(usage[id].percent)}><Bar percent={usage[id].percent} /></span>
            </button>
          ))}
        </section>
      )}
      {tips.length > 0 && <section className="cp-setting"><h3>{t('con.usage.tips')}</h3>{tips.map((tip) => <button key={tip.text} type="button" className="cp-step cp-step--text" onClick={() => goTo(tip.id)}>{tip.text}</button>)}</section>}
      <p className="cp-dim cp-gap">{t('panels.usagePrivacy')}</p>
      <div className="cp-btns"><Btn disabled={busy} onClick={() => load(true)}>{t('con.usage.again')}</Btn></div>
    </>
  )
}

// ---------- O que aconteceu ----------

const KIND: Record<ActivityEntry['kind'], Key> = {
  message: 'panels.kindMessage', note: 'panels.kindNote', portal: 'con.tag.page', task: 'panels.kindTask', image: 'panels.kindImage', composer: 'con.says.you'
}

export function goToItem(id: string): void {
  const node = useWorkspace.getState().nodes.find((one) => one.id === id)
  if (!node) return
  if (node.type === 'terminal') return goTo(id)
  if (node.type === 'board') useShell.setState({ board: id })
  if (node.type === 'portal') useShell.setState({ page: id })
  if (node.type === 'generator') useShell.setState({ generator: id })
  openTab(({ board: 'board', portal: 'browser', generator: 'images', note: 'notes', file: 'files', tree: 'files' } as const)[node.type as 'board'] ?? 'team')
}

const Picture = ({ path }: { path: string }): React.JSX.Element | null => {
  const src = useImage(path, 320)
  return src ? <img className="cp-picture" src={src} alt="" title={path} draggable={false} /> : null
}

export function Activity(): React.JSX.Element {
  const { t, locale } = useT()
  const activity = useWorkspace((s) => s.activity)
  if (!activity.length) return <p className="cp-dim">{t('con.activity.none')}</p>
  const day = (at: number): string => new Date(at).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <>
      {activity.map((entry, i) => (
        <div key={entry.id}>
          {(i === 0 || day(activity[i - 1].at) !== day(entry.at)) && <h3>{day(entry.at)}</h3>}
          <button type="button" className="cp-event" onClick={() => goToItem(entry.to)}>
            <span className="cp-dim">{new Date(entry.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })} · {t(KIND[entry.kind])}</span>
            <span>{entry.from === 'voce' ? t('con.says.you') : entry.fromTitle} → {entry.to === 'voce' ? t('con.says.you') : entry.toTitle}</span>
            <span className="cp-dim">{entry.summary}</span>
            {entry.image && <Picture path={entry.image} />}
          </button>
        </div>
      ))}
    </>
  )
}

// ---------- Memória ----------

const BRAIN_MS = 10_000
const today = (at: number): boolean => new Date(at).toDateString() === new Date().toDateString()

export function Brain(): React.JSX.Element {
  const { t, locale } = useT()
  const folder = useWorkspace((s) => s.prefs.secondBrainPath)
  const [notes, setNotes] = useState<BrainNote[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [text, setText] = useState('')
  useEffect(() => {
    if (!folder) return
    let alive = true
    const load = (): void => void window.spacepart.brain.recent().then((list) => alive && setNotes(list))
    load()
    const timer = setInterval(load, BRAIN_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [folder])
  useEffect(() => {
    if (!open) return
    let alive = true
    void window.spacepart.brain.read(open).then((value) => alive && setText(value))
    return () => {
      alive = false
    }
  }, [open, notes])
  if (!folder) return <><p className="cp-dim">{t('con.brain.noFolder')}</p><div className="cp-btns cp-gap"><Btn strong onClick={() => useWorkspace.getState().setSettingsOpen(true)}>{t('con.brain.pick')}</Btn></div></>
  if (!notes) return <p className="cp-dim">{t('con.boot')}</p>
  if (!notes.length) return <p className="cp-dim">{t('panels.brainNoNotes')}</p>
  const copy = async (note: BrainNote): Promise<void> => {
    const store = useWorkspace.getState()
    const id = store.addNote()
    store.renameNode(id, note.name)
    store.setNoteText(id, await window.spacepart.brain.read(note.path))
    share(id)
    openTab('notes')
  }
  const item = (note: BrainNote): React.JSX.Element => (
    <details key={note.path} className="cp-did" open={open === note.path}>
      <summary onClick={(e) => {
        e.preventDefault()
        setText('')
        setOpen(open === note.path ? null : note.path)
      }}>{note.name} <time className="cp-dim">{today(note.modified) ? new Date(note.modified).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : new Date(note.modified).toLocaleDateString(locale)}</time></summary>
      {open === note.path && (
        <>
          <pre className="cp-did__result">{text || t('panels.emptyNote')}</pre>
          <div className="cp-btns"><Btn onClick={() => window.spacepart.brain.openInObsidian(note.path)}>{t('con.brain.obsidian')}</Btn><Btn onClick={() => void copy(note)}>{t('con.brain.copy')}</Btn></div>
        </>
      )}
    </details>
  )
  const fresh = notes.filter((note) => today(note.modified))
  return (
    <>
      <p className="cp-dim cp-side__path">{folder}</p>
      <h3>{t('panels.today')}</h3>
      {fresh.length ? fresh.map(item) : <p className="cp-dim">{t('panels.brainNothingToday')}</p>}
      {fresh.length < notes.length && <h3>{t('panels.recent')}</h3>}
      {notes.filter((note) => !today(note.modified)).map(item)}
    </>
  )
}

// ---------- Esperando você ----------

export function useAttention(): AttentionItem[] {
  const [items, setItems] = useState<AttentionItem[]>([])
  useEffect(() => {
    void window.spacepart.app.attentionList().then(setItems)
    return window.spacepart.app.onAttentionChanged(setItems)
  }, [])
  return items
}

const ORDER: AttentionGroup[] = ['action', 'review', 'blocked', 'completed', 'progress']

export function Pending(): React.JSX.Element {
  const { t } = useT()
  const items = useAttention()
  const workspaces = useWorkspace((s) => s.workspaces)
  const workspaceId = useWorkspace((s) => s.workspaceId)
  if (!items.length) return <p className="cp-dim">{t('con.pending.none')}</p>
  const go = async (item: AttentionItem): Promise<void> => {
    await openProject(item.workspaceId)
    if (item.taskId !== undefined) return openTask(item.nodeId, item.taskId)
    openSide(null)
    if (agentOf(item.nodeId)) goTo(item.nodeId)
    else say(t('con.agent.gone'))
  }
  return (
    <>
      {ORDER.map((group) => {
        const list = items.filter((item) => ATTENTION_GROUP[item.kind] === group)
        if (!list.length) return null
        return (
          <section key={group} className="cp-setting">
            <h3>{t(ATTENTION_GROUPS[group])}</h3>
            {list.map((item) => (
              <button key={item.id} type="button" className="cp-event" onClick={() => void go(item)}>
                <span className={group === 'action' || group === 'review' ? 'cp-warn' : ''}>{item.title}</span>
                <span className="cp-dim">{item.detail}</span>
                {item.workspaceId !== workspaceId && <span className="cp-dim">{t('con.pending.in', { name: workspaces.find((meta) => meta.id === item.workspaceId)?.name ?? '?' })}</span>}
              </button>
            ))}
          </section>
        )
      })}
    </>
  )
}
