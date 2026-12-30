import { useEffect, useState } from 'react'
import type { FloorInfo, FloorRepoStatus, FloorStatusMap, FloorTest, WorkspaceMeta } from '@shared/ipc'
import { t as t0, type Key } from '@shared/i18n'
import { useT } from '../i18n'
import { createFloor, deleteWorkspace, startCrossReview } from '../store/persistence'
import { useWorkspace } from '../store/workspace'
import { arrivedTeam } from './agents'
import { useSlide } from './feel'
import { openProject, projectFolder } from './projects'
import { askText, choose, openTab, say } from './state'
import { Btn, Empty } from './ui'

// Cópias isoladas: o mesmo projeto numa pasta própria (worktree do Git), para tentar algo sem mexer
// no original. A corrida é a mesma tarefa em várias cópias, um agente em cada.

const POLL_MS = 10_000
const plain = (error: unknown): string => String(error).replace(/^.*Error: /, '')

interface Copy {
  meta: WorkspaceMeta
  floor: FloorInfo
}

export async function newCopy(name = ''): Promise<void> {
  if (useWorkspace.getState().floor) return say(t0('con.copy.fromOriginal'))
  const title = name || (await askText(t0('con.copy.nameTitle'), '', { placeholder: t0('con.copy.namePlaceholder'), detail: t0('con.copy.nameHint') }))
  if (!title) return
  say(t0('con.copy.creating', { name: title }))
  try {
    const result = await createFloor(title)
    openTab('copies')
    say(t0('con.copy.created', { name: title }))
    if (result.unchanged.length) say(t0('con.copy.unchanged', { list: result.unchanged.join(', ') }))
    if (result.copied?.length) say(t0('con.copy.copied', { list: result.copied.join(', ') }))
  } catch (error) {
    say(t0('con.copy.failed', { error: plain(error) }))
  }
}

export function newRace(): void {
  if (useWorkspace.getState().floor) return say(t0('con.copy.fromOriginal'))
  if (!projectFolder()) return say(t0('con.home.noFolderYet'))
  useWorkspace.getState().setFloorDialogOpen(true)
}

// As cópias do projeto aberto (ou do original dele, quando o aberto é uma cópia)
function useCopies(): { base: string; copies: Copy[] } {
  const workspaces = useWorkspace((s) => s.workspaces)
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const floor = useWorkspace((s) => s.floor)
  const base = floor?.baseWorkspaceId ?? workspaceId
  const [copies, setCopies] = useState<Copy[]>([])
  const key = workspaces.filter((meta) => meta.floor).map((meta) => meta.id + meta.name).join()
  useEffect(() => {
    let alive = true
    void Promise.all(workspaces.filter((meta) => meta.floor).map(async (meta) => {
      const info = meta.id === workspaceId ? floor : (await window.spacepart.workspace.peek(meta.id))?.floor
      return info?.baseWorkspaceId === base ? [{ meta, floor: info }] : []
    })).then((list) => alive && setCopies(list.flat()))
    return () => {
      alive = false
    }
  }, [key, base, workspaceId])
  return { base, copies }
}

export function CopiesView(): React.JSX.Element {
  const { t } = useT()
  const { base, copies } = useCopies()
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const original = useWorkspace((s) => s.workspaces.find((meta) => meta.id === base))
  const [status, setStatus] = useState<FloorStatusMap>({})
  const [revision, setRevision] = useState(0)
  const area = useSlide<HTMLDivElement>('.cp-copy', copies.map((copy) => copy.meta.id).join())
  const some = copies.length > 0
  useEffect(() => {
    if (!some) return
    let alive = true
    const read = (): void => void window.spacepart.floor.status().then((next) => alive && setStatus(next), () => undefined)
    read()
    const timer = setInterval(read, POLL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [some, revision])
  if (!some) return <Empty text={t('con.copy.empty')} action={t('con.copy.new')} run={() => void newCopy()} />
  const here = workspaceId === base
  const races = [...new Set(copies.flatMap((copy) => (copy.floor.race ? [copy.floor.race.id] : [])))]
  const card = (copy: Copy): React.JSX.Element => <CopyCard key={copy.meta.id} copy={copy} base={base} repos={status[copy.meta.id]} refresh={() => setRevision((n) => n + 1)} />
  return (
    <div className="cp-page" ref={area}>
      <div className="cp-page__top">
        <p className="cp-dim">{t('con.copy.hint')}</p>
        {here && (
          <div className="cp-btns">
            <Btn strong onClick={() => void newCopy()}>{t('con.copy.new')}</Btn>
            <Btn onClick={newRace}>{t('con.copy.race')}</Btn>
          </div>
        )}
      </div>
      <article className={`cp-copy${here ? ' is-here' : ''}`} data-id={base}>
        <header><strong>{t('con.copy.original')}</strong> <span className="cp-dim">{original?.name}</span></header>
        {here ? <p className="cp-dim">{t('con.copy.here')}</p> : <div className="cp-btns"><Btn onClick={() => void openProject(base)}>{t('con.copy.open')}</Btn></div>}
      </article>
      {copies.filter((copy) => !copy.floor.race).map(card)}
      {races.map((id) => {
        const group = copies.filter((copy) => copy.floor.race?.id === id)
        return (
          <section key={id} className="cp-gap">
            <h2 className="cp-title">{t('con.copy.raceTitle')}</h2>
            <p className="cp-dim">{group[0].floor.race!.task}</p>
            {group.map(card)}
          </section>
        )
      })}
    </div>
  )
}

const TEST: Record<FloorTest['state'], [Key, string]> = {
  untrusted: ['con.copy.test.untrusted', 'cp-warn'], idle: ['con.copy.test.idle', 'cp-dim'], running: ['con.copy.test.running', ''],
  pass: ['con.copy.test.pass', 'cp-ok'], fail: ['con.copy.test.fail', 'cp-error']
}

function CopyCard({ copy, base, repos = [], refresh }: { copy: Copy; base: string; repos?: FloorRepoStatus[]; refresh(): void }): React.JSX.Element {
  const { t, tn } = useT()
  const { id, name } = copy.meta
  const here = useWorkspace((s) => s.workspaceId === id)
  const files = repos.flatMap((repo) => repo.files)
  const sum = (key: 'added' | 'removed'): number => repos.reduce((n, repo) => n + repo[key], 0)
  const land = async (): Promise<void> => {
    await openProject(id)
    openTab('copies')
    useWorkspace.getState().setLandDialogOpen(true)
  }
  const discard = async (): Promise<void> => {
    const sure = await choose(t('con.copy.discardTitle', { name }), [
      { label: t('con.back'), hint: t('con.close.keep'), value: false },
      { label: t('con.copy.discard'), hint: files.length ? tn('con.copy.discardFiles', files.length) : t('con.copy.discardHint'), value: true, danger: true }
    ])
    if (!sure) return
    if (here) await openProject(base)
    const left = await deleteWorkspace(id, true)
    say(left.length ? t('con.copy.discardLeft', { list: left.join(', ') }) : t('con.copy.discarded', { name }))
  }
  const review = async (): Promise<void> => {
    if (!here) await openProject(id)
    const agent = await startCrossReview(repos)
    if (!agent) return say(t('con.copy.reviewFailed'))
    arrivedTeam([agent])
  }
  const trust = async (repo: string, command: string): Promise<void> => {
    if (await window.spacepart.floor.trust(repo, command)) refresh()
    else say(t('con.copy.commandChanged'))
  }
  return (
    <article className={`cp-copy${here ? ' is-here' : ''}`} data-id={id}>
      <header><strong>{name.split(' · ').pop()}</strong> <span className="cp-dim">{copy.floor.branch}</span></header>
      {here && <p className="cp-dim">{t('con.copy.here')}</p>}
      {files.length ? (
        <details className="cp-did">
          <summary>{tn('con.copy.files', files.length)}{sum('added') + sum('removed') > 0 && <>  <span className="cp-ok">+{sum('added')}</span> <span className="cp-error">−{sum('removed')}</span></>}</summary>
          <pre className="cp-did__result">{files.join('\n')}</pre>
        </details>
      ) : <p className="cp-dim">{t('con.copy.nothing')}</p>}
      {repos.flatMap((repo) => repo.conflictsWith).map((other) => <p key={other.floorId} className="cp-warn">{t('con.copy.conflict', { name: other.name.split(' · ').pop()!, files: other.files.slice(0, 6).join(', ') })}</p>)}
      {repos.filter((repo) => repo.missing).map((repo) => <p key={repo.path} className="cp-error">{t('con.copy.missing', { path: repo.path })}</p>)}
      {repos.flatMap((repo) => (repo.test ? [{ repo: repo.repo, test: repo.test }] : [])).map(({ repo, test }) => (
        <div key={repo}>
          <p>{t('con.copy.test')} <code className="cp-dim">{test.command}</code> <span className={TEST[test.state][1]}>{t(TEST[test.state][0])}</span></p>
          {test.state === 'untrusted' && <div className="cp-btns"><Btn onClick={() => void trust(repo, test.command)}>{t('con.copy.trust')}</Btn></div>}
          {test.output && <details className="cp-did"><summary>{t('execution.delivery.testOutput')}</summary><pre className="cp-did__result">{test.output}</pre></details>}
        </div>
      ))}
      <div className="cp-btns cp-gap">
        {!here && <Btn onClick={() => void openProject(id)}>{t('con.copy.open')}</Btn>}
        <Btn strong={files.length > 0} disabled={!files.length} onClick={() => void land()}>{t('con.copy.land')}</Btn>
        <Btn disabled={!files.length} title={t('con.copy.reviewHint')} onClick={() => void review()}>{t('con.copy.review')}</Btn>
        <Btn onClick={() => void discard()}>{t('con.copy.discard')}</Btn>
      </div>
    </article>
  )
}
