import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { shell } from 'electron'
import type { ChangeScope, FileChange, PullState, RepoState } from '@shared/work'
import { t } from '@shared/i18n'
import { git, run, topLevel } from './git'
import { joinChanges, type Snapshots } from './snapshots'

// A aba Mudanças: o que mudou na pasta do agente, descartar, salvar uma versão, enviar e abrir o
// pedido no GitHub. Enviar só acontece por um clique da pessoa: nada aqui é oferecido aos agentes.

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const DIFF = ['--no-ext-diff', '--no-textconv', '--no-color']
const MAX_LINES = 20_000

export class Changes {
  constructor(private snapshots: Snapshots) {}

  async state(folder: string, scope: ChangeScope): Promise<RepoState> {
    const root = await topLevel(folder)
    if (scope.kind === 'request') {
      const files = await this.snapshots.since(scope.snapshot)
      return root ? { ...(await this.branch(root)), files } : { git: false, files }
    }
    if (!root) return { git: false, files: [] }
    const info = await this.branch(root)
    const base = scope.kind === 'base' ? await this.fork(root, info.base) : undefined
    return { ...info, files: await this.files(root, base ?? (await this.head(root))) }
  }

  private head = (root: string): Promise<string> => git(root, ['rev-parse', '--verify', 'HEAD']).then((out) => out.trim(), () => EMPTY_TREE)

  private async fork(root: string, base?: string): Promise<string | undefined> {
    return base ? git(root, ['merge-base', 'HEAD', base]).then((out) => out.trim(), () => undefined) : undefined
  }

  private async branch(root: string): Promise<Omit<RepoState, 'files'>> {
    const lines = (await git(root, ['status', '--porcelain=v2', '--branch', '--untracked-files=no'])).split('\n')
    const field = (name: string): string | undefined => lines.find((line) => line.startsWith(`# ${name} `))?.slice(name.length + 3)
    const [ahead, behind] = (field('branch.ab') ?? '').split(' ').map((n) => Math.abs(Number(n)))
    const remote = await git(root, ['remote', 'get-url', 'origin']).then((out) => out.trim(), () => '')
    const main = await git(root, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).then((out) => out.trim(), () => undefined)
    let base = main
    for (const name of ['origin/main', 'origin/master', 'main', 'master']) {
      if (base) break
      base = await git(root, ['rev-parse', '--verify', '--quiet', `${name}^{commit}`]).then(() => name, () => undefined)
    }
    const branch = field('branch.head')
    return {
      git: true, branch: branch === '(detached)' ? undefined : branch, base, ahead: ahead || 0, behind: behind || 0, upstream: Boolean(field('branch.upstream')),
      github: /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/i.exec(remote)?.[1]
    }
  }

  private async files(root: string, from: string): Promise<FileChange[]> {
    const [names, numbers, fresh] = await Promise.all([
      git(root, ['diff', ...DIFF, '--no-renames', '-z', '--name-status', from]),
      git(root, ['diff', ...DIFF, '--no-renames', '-z', '--numstat', from]),
      git(root, ['ls-files', '-z', '--others', '--exclude-standard'])
    ])
    const added = await Promise.all(fresh.split('\0').filter(Boolean).slice(0, 2000).map(async (path): Promise<FileChange> => {
      const file = join(root, path)
      const { size } = await stat(file).catch(() => ({ size: 0 }))
      const content = size < 2 * 1024 * 1024 ? await readFile(file).catch(() => undefined) : undefined
      const binary = !content || content.includes(0)
      return { path, state: 'added', added: binary ? 0 : content.toString('utf8').replace(/\n$/, '').split('\n').length, removed: 0, ...(binary ? { binary } : {}) }
    }))
    return [...joinChanges(names, numbers), ...added].sort((a, b) => a.path.localeCompare(b.path))
  }

  async diff(folder: string, scope: ChangeScope, path: string): Promise<string> {
    let patch: string
    if (scope.kind === 'request') patch = await this.snapshots.diffSince(scope.snapshot, path)
    else {
      const root = await this.root(folder)
      const from = (scope.kind === 'base' ? await this.fork(root, (await this.branch(root)).base) : undefined) ?? (await this.head(root))
      patch = await git(root, ['diff', ...DIFF, from, '--', path])
      // Arquivo novo, que o Git ainda não acompanha
      if (!patch) patch = await git(root, ['diff', ...DIFF, '--no-index', '--', '/dev/null', path], { accept: [0, 1] }).catch(() => '')
    }
    const lines = patch.split('\n')
    return lines.length > MAX_LINES ? lines.slice(0, MAX_LINES).join('\n') : patch
  }

  private async root(folder: string): Promise<string> {
    const root = await topLevel(folder)
    if (!root) throw new Error(t('con.git.none'))
    return root
  }

  // O que já estava salvo volta; arquivo novo vai para a Lixeira
  async discard(folder: string, paths: string[]): Promise<void> {
    const root = await this.root(folder)
    if (!(await this.snapshots.take('descartar', root, ''))) throw new Error(t('con.back.noSafety'))
    for (const path of paths) {
      const known = await git(root, ['cat-file', '-e', `HEAD:${path}`]).then(() => true, () => false)
      if (known) await git(root, ['restore', '--source=HEAD', '--staged', '--worktree', '--', path])
      else {
        await git(root, ['rm', '--cached', '-q', '--ignore-unmatch', '--', path])
        await shell.trashItem(join(root, path))
      }
    }
  }

  async discardHunk(folder: string, patch: string): Promise<void> {
    const root = await this.root(folder)
    if (!(await this.snapshots.take('descartar', root, ''))) throw new Error(t('con.back.noSafety'))
    await git(root, ['apply', '-R', '--recount', '--ignore-whitespace', '--whitespace=nowarn', '-'], { input: patch })
  }

  async risky(folder: string, paths: string[]): Promise<string[]> {
    const root = await this.root(folder)
    const found = await Promise.all(paths.map(async (path) => {
      if (SECRET_NAME.test(path) && !/\.(example|sample|template|dist)$/i.test(path)) return path
      const file = join(root, path)
      const { size } = await stat(file).catch(() => ({ size: Infinity }))
      return size < 1024 * 1024 && SECRET_TEXT.test(await readFile(file, 'utf8').catch(() => '')) ? path : undefined
    }))
    return found.filter((path) => path !== undefined)
  }

  async commit(folder: string, message: string, paths: string[]): Promise<void> {
    const root = await this.root(folder)
    const list = { input: paths.join('\0') }
    await git(root, ['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], list)
    await git(root, ['commit', '-m', message, '--only', '--pathspec-from-file=-', '--pathspec-file-nul'], { ...list, timeout: 5 * 60_000 }).catch((err: Error) => {
      throw /tell me who you are|unable to auto-detect email/i.test(err.message) ? new Error(t('con.git.who')) : err
    })
  }

  async push(folder: string): Promise<void> {
    const root = await this.root(folder)
    await git(root, ['push', '-u', 'origin', 'HEAD'], { timeout: 5 * 60_000 })
  }

  async newBranch(folder: string, name: string): Promise<void> {
    const root = await this.root(folder)
    const clean = name.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^\w./-]+/g, '-').replace(/^[-./]+|[-./]+$/g, '')
    await git(root, ['switch', '-c', clean])
  }

  async pull(folder: string): Promise<PullState | null> {
    const root = await this.root(folder)
    try {
      return readPull(await run('gh', ['pr', 'view', '--json', PULL], root, { timeout: 20_000 }))
    } catch (err) {
      // Sem pedido aberto, sem o programa do GitHub ou sem internet: a tela só não mostra
      if (!/no pull requests|ENOENT/i.test(String(err))) console.error('Pedido no GitHub:', String(err).slice(0, 300))
      return null
    }
  }

  async openPull(folder: string, title: string, body: string): Promise<PullState> {
    const root = await this.root(folder)
    try {
      await run('gh', ['pr', 'create', '--title', title, '--body', body], root, { timeout: 60_000 })
    } catch (err) {
      throw (err as NodeJS.ErrnoException).code === 'ENOENT' ? new Error(t('con.git.noGh')) : err
    }
    return readPull(await run('gh', ['pr', 'view', '--json', PULL], root, { timeout: 20_000 }))
  }
}

const SECRET_NAME = /(^|\/)(\.env(\..+)?|id_(rsa|dsa|ecdsa|ed25519)|credentials(\.json)?|secrets?\.(json|ya?ml|toml)|.*\.(pem|key|pfx|p12|keystore|jks))$/i
const SECRET_TEXT = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-(ant|proj|live)[-_][\w-]{16,}|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[\w-]{16,}|\bAIza[\w-]{35}\b/

const PULL = 'number,title,url,state,statusCheckRollup'
function readPull(json: string): PullState {
  const { number, title, url, state, statusCheckRollup } = JSON.parse(json) as { number: number; title: string; url: string; state: string; statusCheckRollup?: Record<string, string>[] }
  return {
    number, title, url, state,
    checks: (statusCheckRollup ?? []).map((check) => {
      const result = (check.conclusion || check.state || '').toUpperCase()
      return { name: check.name || check.context || '?', url: check.detailsUrl || check.targetUrl, state: /^(SUCCESS|NEUTRAL|SKIPPED)$/.test(result) ? 'ok' : /^(FAILURE|ERROR|CANCELLED|TIMED_OUT|ACTION_REQUIRED)$/.test(result) ? 'fail' : 'wait' }
    })
  }
}
