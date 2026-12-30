import { useEffect, useState } from 'react'
import { AGENT_LABELS, type ChatEntry, type SkillInfo } from '@shared/ipc'
import type { Connection, PastTalk } from '@shared/work'
import { t as t0 } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace } from '../store/workspace'
import { create, goTo, mainTargets, targets, terminals } from './agents'
import { newPage } from './BrowserView'
import { createIn, nextName, soloIn } from './open'
import { folderName, openFolder, pickFolder, projectFolder } from './projects'
import { choose, focusLine, insertLine, openSide, say } from './state'
import { skillsOf } from './suggest'
import { pastTitle } from './talks'
import { Btn, Choice } from './ui'
import { errorText, work } from './work'

// ---------- Conversas guardadas pelos próprios agentes ----------

export function Past(): React.JSX.Element {
  const { t } = useT()
  const language = useWorkspace((s) => s.prefs.language)
  const root = projectFolder()
  const [all, setAll] = useState(!root)
  const [list, setList] = useState<PastTalk[] | null>(null)
  const [reading, setReading] = useState<{ talk: PastTalk; entries: ChatEntry[] } | null>(null)
  const [find, setFind] = useState('')
  useEffect(() => {
    setList(null)
    void work.pastTalks(all ? undefined : root).then(setList, () => setList([]))
  }, [all, root])
  const bring = async (talk: PastTalk): Promise<void> => {
    openSide(null)
    if (talk.folder.toLowerCase() !== projectFolder().toLowerCase()) await openFolder(talk.folder)
    const { workspaceId } = useWorkspace.getState()
    const id = await createIn(workspaceId, { title: nextName(workspaceId, talk.kind), kind: talk.kind, cwd: talk.folder, adopt: talk.ref })
    soloIn(id)
    say(t('con.past.done'))
    focusLine()
  }
  if (reading) return (
    <>
      <div className="cp-btns"><Btn onClick={() => setReading(null)}>{t('con.back')}</Btn><Btn strong onClick={() => void bring(reading.talk)}>{t('con.past.bring')}</Btn></div>
      <p className="cp-title cp-gap">{pastTitle(reading.talk)}</p>
      <p className="cp-dim cp-side__path">{AGENT_LABELS[reading.talk.kind]} · {reading.talk.folder}</p>
      {reading.entries.filter((entry) => entry.role === 'user' || entry.role === 'assistant').slice(-60).map((entry, i) => <p key={i} className={`cp-past__said${entry.role === 'user' ? '' : ' cp-dim'}`}>{entry.role === 'user' ? '› ' : ''}{entry.text.slice(0, 1200)}</p>)}
    </>
  )
  const shown = list?.filter((talk) => `${talk.topic} ${talk.folder}`.toLowerCase().includes(find.toLowerCase())).slice(0, 80)
  return (
    <>
      <p className="cp-dim">{t('con.past.intro')}</p>
      {root && <Choice<boolean> label={t('con.past.where')} value={all} options={[[false, folderName(root)], [true, t('con.past.all')]]} onPick={(value) => setAll(value)} />}
      <div className="cp-field"><input value={find} placeholder={t('con.rail.find')} aria-label={t('con.rail.find')} spellCheck={false} onChange={(e) => setFind(e.target.value)} /></div>
      {!shown && <p className="cp-dim cp-gap">{t('con.boot')}</p>}
      {shown?.length === 0 && <p className="cp-dim cp-gap">{t('con.past.none')}</p>}
      {shown?.map((talk) => (
        <button key={talk.kind + talk.ref} type="button" className="cp-event" onClick={() => void work.readPast(talk.kind, talk.ref).then((entries) => setReading({ talk, entries }))}>
          <span>{pastTitle(talk)}</span>
          <span className="cp-dim">{AGENT_LABELS[talk.kind]} · {folderName(talk.folder)} · {new Date(talk.at).toLocaleDateString(language)}</span>
        </button>
      ))}
    </>
  )
}

// ---------- Skills e conexões ----------

export function Connections(): React.JSX.Element {
  const { t } = useT()
  const [agent] = targets()
  const folder = agent?.data.cwd || projectFolder()
  const [list, setList] = useState<Connection[] | null>(null)
  const [skills, setSkills] = useState<SkillInfo[]>([])
  const load = (): void => void work.connections(folder).then(setList, () => setList([]))
  useEffect(load, [folder])
  useEffect(() => void (agent && skillsOf(agent).then(setSkills)), [agent?.id])
  return (
    <>
      <p className="cp-dim">{t('con.links.intro')}</p>
      <h3>{t('con.links.title')}</h3>
      {list?.length === 0 && <p className="cp-dim">{t('con.links.none')}</p>}
      {list?.map((one) => <Choice key={one.kind + one.name} label={one.name} hint={`${AGENT_LABELS[one.kind]} · ${one.detail}`} value={one.on} options={[[true, t('con.on')], [false, t('con.off')]]} onPick={(on) => void work.setConnection(folder, one, on).then(load)} />)}
      <h3>{t('con.links.skills')}</h3>
      {!skills.length && <p className="cp-dim">{t('con.links.noSkills')}</p>}
      {skills.map((skill) => <button key={skill.owner + skill.name} type="button" className="cp-event" title={skill.path} onClick={() => (openSide(null), insertLine(`/${skill.name}`))}><span>/{skill.name}</span><span className="cp-dim">{skill.description.slice(0, 160)}</span></button>)}
    </>
  )
}

// ---------- Terminal livre e ligar o projeto ----------

export function freeTerminal(): void {
  const cwd = projectFolder()
  if (!cwd) return void pickFolder()
  const id = create({ title: nameFor('Terminal'), kind: 'shell', cwd })
  goTo(id)
}

function nameFor(base: string): string {
  const used = new Set(terminals().map((agent) => agent.data.title))
  for (let i = 1; ; i++) if (!used.has(i > 1 ? `${base} ${i}` : base)) return i > 1 ? `${base} ${i}` : base
}

const SITE = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):\d+[^\s'"|│]*/
const WATCH_MS = 90_000

export async function runProject(): Promise<void> {
  const [agent] = mainTargets()
  const folder = agent && (!agent.data.host || agent.data.host.type === 'local') ? agent.data.cwd : projectFolder()
  if (!folder) return void pickFolder()
  try {
    const options = await work.runOptions(folder)
    if (!options.length) return say(t0('con.run.none'))
    const command = options.length === 1 ? options[0] : await choose(t0('con.run.which'), options.map((one) => ({ label: one.id, hint: one.command, value: one })))
    if (!command) return
    if (!command.known) {
      const sure = await choose(t0('con.run.sure'), [{ label: t0('con.run.go'), hint: command.command, value: true }, { label: t0('con.leave'), value: false }], { detail: t0('con.run.detail', { folder }) })
      if (!sure) return
      await work.confirmRun(folder, command.command)
    }
    const title = t0('con.run.title')
    // Rodou antes: usa o mesmo terminal
    const old = terminals().find((one) => one.data.kind === 'shell' && one.data.title === title && one.data.cwd === folder)
    if (old) {
      await window.spacepart.pty.write(old.id, '\x03')
      await new Promise((resolve) => setTimeout(resolve, 600))
    }
    const id = old?.id ?? create({ title, kind: 'shell', cwd: folder })
    if (!old) await waitScreen(id, /\S/, 15_000)
    const before = await window.spacepart.pty.screen(id, 60)
    await window.spacepart.pty.submit(id, command.command)
    goTo(id)
    const site = await waitScreen(id, SITE, WATCH_MS, before)
    if (site) {
      newPage(site.replace('0.0.0.0', 'localhost').replace(/[.,)]+$/, ''))
      say(t0('con.run.site', { url: site }))
    }
  } catch (err) {
    say(errorText(err))
  }
}

async function waitScreen(id: string, what: RegExp, ms: number, before = ''): Promise<string | undefined> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const screen = await window.spacepart.pty.screen(id, 60).catch(() => '')
    const found = what.exec(before && screen.startsWith(before) ? screen.slice(before.length) : screen)
    if (found && screen !== before) return found[0]
    if (!terminals().some((agent) => agent.id === id)) return undefined
    await new Promise((resolve) => setTimeout(resolve, 700))
  }
  return undefined
}

