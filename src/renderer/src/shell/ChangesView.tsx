import { hunksOf } from './reading'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeScope, FileChange, PullState, RepoState } from '@shared/work'
import { useT } from '../i18n'
import { useWorkspace } from '../store/workspace'
import { hasConversation, mainTargets, send, stateNow } from './agents'
import { showFile } from './files'
import { MAIN, paneOf, patchPane } from './panes'
import { projectFolder } from './projects'
import { askText, choose, openTab, say } from './state'
import { findTalk } from './talks'
import { Btn, Choice, Empty } from './ui'
import { errorText, loadShots, useWork, work } from './work'

// O que mudou nos arquivos: ler, comentar as linhas, descartar, guardar no Git e enviar

const LOOK_MS = 4000

interface Comment {
  path: string
  line: number
  code: string
  text: string
}

export function ChangesView(): React.JSX.Element {
  const { t } = useT()
  useWorkspace((s) => s.nodes)
  useWorkspace((s) => s.view.target)
  const [target] = mainTargets()
  const folder = target && (!target.data.host || target.data.host.type === 'local') ? target.data.cwd : projectFolder()
  return folder ? <ChangesOf key={folder} folder={folder} agentId={target?.id} /> : <Empty text={t('con.home.noFolderYet')} />
}

// agentId: quem recebe os comentários, e de quem são os pedidos
export function ChangesOf({ folder, agentId }: { folder: string; agentId?: string }): React.JSX.Element {
  const { t, tn } = useT()
  const [scope, setScope] = useState<ChangeScope>({ kind: 'work' })
  const [repo, setRepo] = useState<RepoState | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [comments, setComments] = useState<Comment[]>([])
  const [out, setOut] = useState<Record<string, boolean>>({})
  const [turn, setTurn] = useState(0)
  const [busy, setBusy] = useState('')
  const shots = useWork((s) => (agentId ? s.shots[agentId] : undefined))
  const agent = findTalk(agentId)?.agent
  const key = JSON.stringify(scope)
  const last = useRef('')

  useEffect(() => void (agentId && loadShots(agentId)), [agentId])
  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const look = async (): Promise<void> => {
      if (!document.hidden) {
        try {
          const now = await work.repo(folder, scope)
          if (!alive) return
          const text = JSON.stringify(now)
          if (text !== last.current) setRepo(now)
          last.current = text
          setError('')
        } catch (err) {
          if (alive) setError(errorText(err))
        }
      }
      if (alive) timer = setTimeout(() => void look(), LOOK_MS)
    }
    void look()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [folder, key, turn])

  const again = (): void => setTurn((n) => n + 1)
  const act = async (name: string, run: () => Promise<unknown>): Promise<boolean> => {
    setBusy(name)
    try {
      await run()
      return true
    } catch (err) {
      say(errorText(err))
      return false
    } finally {
      setBusy('')
      again()
    }
  }
  const discard = async (file: FileChange): Promise<void> => {
    const sure = await choose(t('con.changes.discardTitle', { path: file.path }), [
      { label: t('con.back'), hint: t('con.close.keep'), value: false },
      { label: t('con.changes.discard'), hint: t(file.state === 'added' ? 'con.changes.discardNew' : 'con.changes.discardHint'), value: true, danger: true }
    ])
    if (sure) await act('discard', () => work.discard(folder, [file.path]))
  }
  const sendComments = (): void => {
    if (!agent) return
    const text = [t('con.changes.commentsAsk'), ...comments.map(({ path, line, code, text: said }) => `${path}:${line}\n> ${code.trim().slice(0, 200)}\n${said}`)].join('\n\n')
    if (send([agent], text)) setComments([])
  }

  const files = repo?.files ?? []
  const total = files.reduce((sum, file) => ({ added: sum.added + file.added, removed: sum.removed + file.removed }), { added: 0, removed: 0 })
  const recent = (shots ?? []).filter((shot) => shot.text).slice(-6).reverse()
  const scopes: [string, string][] = [
    ...(repo?.git !== false ? [['work', t('con.changes.work')], ['base', t('con.changes.base', { base: repo?.base ?? '' })]] as [string, string][] : []),
    ...recent.map((shot): [string, string] => [shot.id, t('con.changes.since', { text: shot.text.replace(/\s+/g, ' ').slice(0, 40) })])
  ]
  const chosen = scope.kind === 'request' ? scope.snapshot : scope.kind
  return (
    <div className="cp-page cp-changes">
      <div className="cp-page__top">
        <p>{repo?.git ? <><b>{repo.branch}</b>{repo.github && <span className="cp-dim"> · {repo.github}</span>}</> : <span className="cp-dim">{repo ? t('con.changes.noGit') : t('con.boot')}</span>}
          {files.length > 0 && <span className="cp-dim"> · {tn('con.changes.files', files.length)} <span className="cp-ok">+{total.added}</span> <span className="cp-error">-{total.removed}</span></span>}</p>
        <div className="cp-btns">
          {agent && hasConversation(agent.data.kind) && <Btn title={t('con.second.hint')} onClick={() => void import('./handoff').then(({ secondOpinion }) => secondOpinion(agent.id))}>{t('con.second.button')}</Btn>}
          <Btn onClick={again}>{t('con.files.refresh')}</Btn>
        </div>
      </div>
      {scopes.length > 1 && <Choice label={t('con.changes.show')} value={chosen} options={scopes} onPick={(value) => {
        setRepo(null)
        last.current = ''
        setScope(value === 'work' || value === 'base' ? { kind: value } : { kind: 'request', snapshot: value })
      }} />}
      {error && <p className="cp-error">{error}</p>}
      {repo && !files.length && !error && <p className="cp-dim cp-gap">{t('con.changes.none')}</p>}
      {files.map((file) => (
        <div key={file.path} className="cp-change" data-path={file.path}>
          <div className="cp-change__head">
            {repo?.git && scope.kind === 'work' && <input type="checkbox" checked={!out[file.path]} aria-label={t('con.changes.include', { path: file.path })} title={t('con.changes.include', { path: file.path })} onChange={() => setOut({ ...out, [file.path]: !out[file.path] })} />}
            <button type="button" className="cp-file__name" aria-expanded={Boolean(open[file.path])} onClick={() => setOpen({ ...open, [file.path]: !open[file.path] })}>
              <span className="cp-file__mark" aria-hidden="true">{open[file.path] ? '▾' : '▸'}</span>{file.path} <span className="cp-dim">{t(`con.changes.state.${file.state}`)}</span>
            </button>
            <span>{file.binary ? <span className="cp-dim">{t('con.changes.binary')}</span> : <><span className="cp-ok">+{file.added}</span> <span className="cp-error">-{file.removed}</span></>}</span>
            <span className="cp-file__tools">
              {file.state !== 'removed' && <Btn onClick={() => {
                const pane = agentId ? paneOf(agentId) : undefined
                showFile(pane?.id ?? MAIN, `${folder}\\${file.path.replace(/\//g, '\\')}`)
                if (pane) patchPane(pane.id, { view: 'files' })
                else openTab('files')
              }}>{t('con.files.openHere')}</Btn>}
              {repo?.git && scope.kind === 'work' && <Btn onClick={() => void discard(file)}>{t('con.changes.discard')}</Btn>}
            </span>
          </div>
          {open[file.path] && <FileDiff folder={folder} scope={scope} file={file} canDiscard={repo?.git === true && scope.kind === 'work'} mark={`${file.added}/${file.removed}/${turn}`}
            comments={comments.filter((one) => one.path === file.path)} onComment={(line, code, text) => setComments((all) => [...all.filter((one) => one.path !== file.path || one.line !== line), ...(text ? [{ path: file.path, line, code, text }] : [])])}
            onDiscard={(patch) => void act('discard', () => work.discardHunk(folder, patch))} />}
        </div>
      ))}
      {comments.length > 0 && (
        <div className="cp-changes__bar">
          <span>{tn('con.changes.comments', comments.length)}</span>
          <Btn onClick={() => setComments([])}>{t('con.changes.dropComments')}</Btn>
          <Btn strong disabled={!agent} onClick={sendComments}>{t('con.changes.sendComments', { name: agent?.data.title ?? '' })}</Btn>
        </div>
      )}
      {repo?.git && <GitBox folder={folder} repo={repo} files={scope.kind === 'work' ? files.filter((file) => !out[file.path]) : []} canCommit={scope.kind === 'work'} busy={busy} act={act} agentId={agentId} />}
    </div>
  )
}

// ---------- As linhas de um arquivo ----------

function FileDiff({ folder, scope, file, canDiscard, mark, comments, onComment, onDiscard }: {
  folder: string
  scope: ChangeScope
  file: FileChange
  canDiscard: boolean
  mark: string
  comments: Comment[]
  onComment(line: number, code: string, text: string): void
  onDiscard(patch: string): void
}): React.JSX.Element {
  const { t } = useT()
  const [patch, setPatch] = useState<string | null>(null)
  const [writing, setWriting] = useState<{ line: number; code: string; text: string } | null>(null)
  useEffect(() => {
    let alive = true
    void work.fileDiff(folder, scope, file.path).then((text) => alive && setPatch(text), () => alive && setPatch(''))
    return () => {
      alive = false
    }
  }, [folder, JSON.stringify(scope), file.path, mark])
  const hunks = useMemo(() => hunksOf(patch ?? ''), [patch])
  if (patch === null) return <p className="cp-dim">{t('con.boot')}</p>
  if (!hunks.length) return <p className="cp-dim">{t(file.binary ? 'con.changes.binaryHint' : 'con.changes.noText')}</p>
  const save = (): void => {
    if (writing) onComment(writing.line, writing.code, writing.text.trim())
    setWriting(null)
  }
  return (
    <div className="cp-lines">
      {hunks.map((hunk, i) => (
        <div key={i} className="cp-lines__part">
          <div className="cp-lines__head"><span className="cp-dim">{t('con.changes.line', { n: hunk.lines[0]?.at ?? 0 })} {hunk.title}</span>{canDiscard && file.state === 'changed' && <Btn title={t('con.changes.discardPartHint')} onClick={() => onDiscard(hunk.patch)}>{t('con.changes.discardPart')}</Btn>}</div>
          {hunk.lines.map((line, n) => {
            const said = comments.find((one) => one.line === line.at && one.code === line.text)
            const editing = writing?.line === line.at && writing.code === line.text
            return (
              <div key={n}>
                <button type="button" className={`cp-lines__one${line.sign === '+' ? ' is-added' : line.sign === '-' ? ' is-removed' : ''}`} title={t('con.changes.comment')} onClick={() => setWriting({ line: line.at, code: line.text, text: said?.text ?? '' })}>
                  <span className="cp-lines__n">{line.at}</span><span>{line.sign}{line.text}</span>
                </button>
                {editing ? <input className="cp-question__field" autoFocus value={writing.text} placeholder={t('con.changes.commentHint')} aria-label={t('con.changes.comment')} spellCheck={false} onChange={(e) => setWriting({ ...writing, text: e.target.value })} onBlur={save}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') save()
                    if (e.key === 'Escape') {
                      e.stopPropagation()
                      setWriting(null)
                    }
                  }} /> : said && <p className="cp-lines__said">↳ {said.text}</p>}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

// ---------- Guardar e enviar ----------

function GitBox({ folder, repo, files, canCommit, busy, act, agentId }: { folder: string; repo: RepoState; files: FileChange[]; canCommit: boolean; busy: string; act(name: string, run: () => Promise<unknown>): Promise<boolean>; agentId?: string }): React.JSX.Element {
  const { t, tn } = useT()
  const [message, setMessage] = useState('')
  const [pull, setPull] = useState<PullState | null>(null)
  const topic = (useWork((s) => (agentId ? s.shots[agentId] : undefined)) ?? []).findLast((shot) => shot.text)?.text ?? ''
  // O último pedido vira a sugestão; a pessoa escreve o que quiser
  const suggestion = topic.replace(/\[(?:imagem|image):[^\]]*\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 72)
  const online = Boolean(repo.github)
  useEffect(() => {
    if (!online) return
    let alive = true
    const look = (): void => void work.pull(folder).then((now) => alive && setPull(now), () => undefined)
    look()
    const timer = setInterval(look, 60_000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [folder, online, repo.branch, repo.ahead])

  const commit = async (): Promise<void> => {
    const paths = files.flatMap((file) => (file.from ? [file.path, file.from] : [file.path]))
    const risky = await work.risky(folder, paths).catch(() => [])
    if (risky.length) {
      const sure = await choose(t('con.changes.riskTitle'), [
        { label: t('con.back'), hint: t('con.changes.riskBack'), value: false },
        { label: t('con.changes.riskGo'), value: true, danger: true }
      ], { detail: t('con.changes.risk', { files: risky.join('\n') }) })
      if (!sure) return
    }
    if (await act('commit', () => work.commit(folder, message.trim() || suggestion, paths))) setMessage('')
  }
  // Sempre com um clique e uma confirmação da pessoa, mesmo com /all ligado
  const push = async (): Promise<void> => {
    const sure = await choose(t('con.changes.pushTitle', { branch: repo.branch ?? '', place: repo.github ?? 'origin' }), [
      { label: t('con.changes.push'), hint: tn('con.changes.pushHint', repo.ahead ?? 0), value: true }, { label: t('con.leave'), value: false }
    ])
    if (sure && (await act('push', () => work.push(folder)))) say(t('con.changes.pushed', { branch: repo.branch ?? '' }))
  }
  const branch = async (): Promise<void> => {
    const name = await askText(t('con.changes.branchName'))
    if (name) await act('branch', () => work.newBranch(folder, name))
  }
  const openPull = async (): Promise<void> => {
    const title = await askText(t('con.changes.pullTitle'), suggestion)
    if (!title) return
    const body = await askText(t('con.changes.pullBody'), '', { long: true, empty: true })
    if (body === null) return
    await act('pull', async () => {
      const made = await work.openPull(folder, title, body)
      setPull(made)
      say(t('con.changes.pullDone', { n: made.number }), { label: t('con.changes.see'), run: () => window.open(made.url, '_blank') })
    })
  }
  const onBase = repo.branch === repo.base
  const failed = pull?.checks.filter((check) => check.state === 'fail') ?? []
  const agent = findTalk(agentId)?.agent
  return (
    <section className="cp-git" aria-label="Git">
      {canCommit && files.length > 0 && (
        <div className="cp-git__commit">
          <input className="cp-question__field" value={message} placeholder={suggestion || t('con.changes.message')} aria-label={t('con.changes.message')} spellCheck={false} onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (message.trim() || suggestion) && void commit()} />
          <Btn strong disabled={Boolean(busy) || !(message.trim() || suggestion)} onClick={() => void commit()}>{busy === 'commit' ? t('con.changes.saving') : tn('con.changes.commit', files.length)}</Btn>
        </div>
      )}
      <div className="cp-btns">
        <Btn disabled={Boolean(busy)} onClick={() => void branch()}>{t('con.changes.branch')}</Btn>
        {(repo.github || repo.upstream) && ((repo.ahead ?? 0) > 0 || !repo.upstream) && <Btn disabled={Boolean(busy)} onClick={() => void push()}>{busy === 'push' ? t('con.changes.pushing') : t('con.changes.push')}{repo.ahead ? ` ↑${repo.ahead}` : ''}</Btn>}
        {(repo.behind ?? 0) > 0 && <span className="cp-dim">{tn('con.changes.behind', repo.behind!)}</span>}
        {online && !pull && !onBase && repo.upstream && <Btn disabled={Boolean(busy)} onClick={() => void openPull()}>{t('con.changes.pull')}</Btn>}
      </div>
      {pull && (
        <div className="cp-pull">
          <button type="button" className="cp-link" onClick={() => window.open(pull.url, '_blank')}>#{pull.number} {pull.title}</button> <span className="cp-dim">{pull.state.toLowerCase()}</span>
          {pull.checks.map((check, i) => <div key={i} className={check.state === 'ok' ? 'cp-ok' : check.state === 'fail' ? 'cp-error' : 'cp-dim'}>{check.state === 'ok' ? '✓' : check.state === 'fail' ? '✕' : '●'} {check.name}</div>)}
          {failed.length > 0 && agent && <div className="cp-btns"><Btn disabled={stateNow(agent) === 'waiting'} onClick={() => void send([agent], t('con.changes.fixChecks', { n: pull.number, names: failed.map((check) => check.name).join(', ') }))}>{t('con.changes.askFix', { name: agent.data.title })}</Btn></div>}
        </div>
      )}
    </section>
  )
}

