import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AGENT_LABELS, SETUP_AGENTS, SETUP_TOOLS, type AgentKind, type SetupCheck } from '@shared/ipc'
import { useT } from '../i18n'
import { unloadWorkspace } from '../store/persistence'
import { useWorkspace } from '../store/workspace'
import { useSetupRun } from '../dialogs/SetupRunDialog'
import { arrive, TIME } from './feel'
import { listProjects, newFolder, openProject, pickFolder, projectFolder, removeProject, renameProject, type ProjectInfo } from './projects'
import { fillLine, focusLine } from './state'
import { BigPet } from './Pet'
import { MovedNotice } from './Moved'
import { Btn, timeOf } from './ui'
import { firstRequest, install } from './wizard'

const Head = ({ title, text }: { title: string; text: string }): React.JSX.Element => (
  <div className="cp-home__head">
    <BigPet />
    <div className="cp-says">
      <h1>{title}</h1>
      <p className="cp-dim">{text}</p>
    </div>
  </div>
)

function useStagger(key: unknown): React.RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    ;[...(ref.current?.children ?? [])].forEach((el, i) => arrive(el, TIME.base, i * 60))
  }, [key])
  return ref
}

// O que este computador já tem, com o que falta a um clique
export function ComputerCheck({ all }: { all?: boolean }): React.JSX.Element {
  const { t } = useT()
  const [check, setCheck] = useState<SetupCheck | null>(null)
  const tick = useSetupRun((s) => s.tick)
  useEffect(() => void window.spacepart.app.setupCheck().then(setCheck), [tick])
  const items = [...SETUP_AGENTS, ...SETUP_TOOLS].filter(({ id }) => all || ['claude', 'codex', 'opencode', 'git'].includes(id) || check?.installed[id])
  return (
    <div className="cp-check cp-says">
      {items.map((item) => {
        const ready = check?.installed[item.id]
        return (
          <div key={item.id} className="cp-check__row">
            <span className={ready ? 'cp-ok' : 'cp-dim'}>{check ? (ready ? '✓' : '–') : <span className="cp-spin">●</span>}</span>
            <span>{item.label}</span>
            <span className={ready ? 'cp-ok' : 'cp-dim'}>{!check ? '' : ready ? t('con.home.ready') : t('con.home.missing')}</span>
            {check && !ready && (item.id in AGENT_LABELS
              ? <Btn onClick={() => void install(item.id as AgentKind, check)}>{t('con.home.install')}</Btn>
              : <a className="cp-btn" href={item.url} target="_blank" rel="noreferrer">{t('con.home.site')}</a>)}
          </div>
        )
      })}
    </div>
  )
}

function when(at: number | undefined, locale: string): string {
  if (!at) return ''
  return new Date(at).toDateString() === new Date().toDateString() ? timeOf(at, locale) : new Date(at).toLocaleDateString(locale)
}

export function Home(): React.JSX.Element {
  const { t, tn, locale } = useT()
  const workspaces = useWorkspace((s) => s.workspaces)
  const currentId = useWorkspace((s) => s.workspaceId)
  const [projects, setProjects] = useState<ProjectInfo[] | null>(null)
  const [running, setRunning] = useState<Record<string, number>>({})
  const ref = useStagger(projects === null)
  const refresh = (): void => {
    void listProjects().then(setProjects)
    void window.spacepart.workspace.running().then(setRunning)
  }
  useEffect(refresh, [workspaces, currentId])

  if (!projects) return <div className="cp-home" />
  const start = (
    <div className="cp-btns cp-gap">
      <Btn strong={!projects.length} onClick={() => void pickFolder()}>{t('con.home.pick')}</Btn>
      <Btn onClick={() => void newFolder()}>{t('con.home.new')}</Btn>
    </div>
  )
  if (!projects.length) {
    return (
      <div className="cp-home" ref={ref}>
        <Head title={t('con.home.hello')} text={t('con.home.looked')} />
        <ComputerCheck />
        <div className="cp-says"><p className="cp-title">{t('con.home.where')}</p>{start}</div>
      </div>
    )
  }
  const [last, ...rest] = projects
  const line = (project: ProjectInfo): React.JSX.Element => (
    <div key={project.id} className="cp-project">
      <button type="button" className="cp-project__open" title={project.folder} onClick={() => void openProject(project.id)}>
        <b>{project.name}</b>
        <span className="cp-dim">{project.folder || t('con.home.noFolder')}</span>
        <span className="cp-dim">{[tn('common.agentCount', project.agents), running[project.id] ? t('con.home.running', { n: running[project.id] }) : '', when(project.modified, locale)].filter(Boolean).join(' · ')}</span>
      </button>
      <details className="cp-more">
        <summary title={t('con.options')} aria-label={`${t('con.options')}: ${project.name}`}>…</summary>
        <div className="cp-btns">
          <Btn onClick={() => void renameProject(project)}>{t('con.home.rename')}</Btn>
          {project.folder && <Btn onClick={() => window.spacepart.openFolder(project.folder)}>{t('con.home.showFolder')}</Btn>}
          {Boolean(running[project.id]) && <Btn onClick={() => void unloadWorkspace(project.id).then(refresh)}>{t('con.home.unload')}</Btn>}
          <Btn tone="error" onClick={() => void removeProject(project).then(refresh)}>{t('con.home.remove')}</Btn>
        </div>
      </details>
    </div>
  )
  return (
    <div className="cp-home" ref={ref}>
      <Head title={t('con.home.back')} text={t('con.home.backText')} />
      <MovedNotice />
      <div className="cp-says">
        <div className="cp-btns"><Btn strong autoFocus onClick={() => void openProject(last.id)}>{t('con.home.continue', { name: last.name })}</Btn></div>
      </div>
      <div className="cp-projects cp-says">{line(last)}{rest.map(line)}</div>
      <div className="cp-says"><p className="cp-title">{t('con.home.another')}</p>{start}</div>
    </div>
  )
}

// Projeto aberto, ainda sem agentes
export function Welcome(): React.JSX.Element {
  const { t } = useT()
  const name = useWorkspace((s) => s.name)
  useWorkspace((s) => s.lastCwd)
  const folder = projectFolder()
  const ref = useStagger(folder)
  if (!folder) {
    return (
      <div className="cp-home" ref={ref}>
        <Head title={name} text={t('con.home.noFolderYet')} />
        <div className="cp-btns cp-says"><Btn strong onClick={() => void pickFolder()}>{t('con.home.pick')}</Btn></div>
      </div>
    )
  }
  const ideas = ['con.first.idea1', 'con.first.idea2', 'con.first.idea3'] as const
  return (
    <div className="cp-home" ref={ref}>
      <Head title={t('con.first.title')} text={t('con.first.project', { name, folder })} />
      <div className="cp-says">
        <p className="cp-dim">{t('con.first.text')}</p>
        <div className="cp-ideas">
          {ideas.map((key) => <Btn key={key} onClick={() => void firstRequest(t(key)).then((sent) => !sent && (fillLine(t(key)), focusLine()))}>{t(key)}</Btn>)}
        </div>
      </div>
    </div>
  )
}
