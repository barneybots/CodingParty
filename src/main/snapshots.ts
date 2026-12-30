import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { lstat, rm } from 'node:fs/promises'
import os from 'node:os'
import { join, parse, resolve } from 'node:path'
import type { FileChange, RewindPreview, Snapshot } from '@shared/work'
import { t } from '@shared/i18n'
import { git, topLevel } from './git'

// Voltar no tempo: antes de cada pedido, uma foto dos arquivos da pasta. As fotos ficam num
// repositório escondido, nos dados do app: o Git do projeto (se houver) nunca é tocado, e funciona
// em pasta sem Git. O que o .gitignore esconde fica de fora, e nunca é mexido na volta.

const KEEP_MS = 30 * 24 * 60 * 60 * 1000
const TIMEOUT_MS = 90_000
// Pastas que não fazem parte do trabalho, em projetos sem .gitignore
const SKIP = ['node_modules/', '.venv/', 'venv/', '__pycache__/', 'dist/', 'build/', 'out/', 'target/', '.next/', '.cache/', '.env', '.env.*', '*.log', '*.iso', '*.mp4', '*.mov', '*.zip', '*.7z', '*.rar', '*.safetensors', '*.gguf']

interface Saved extends Snapshot {
  root: string
  tree: string
}

const same = (a: string, b: string): boolean => resolve(a).toLowerCase() === resolve(b).toLowerCase()

export class Snapshots {
  private saved: Saved[] = []
  private locks = new Map<string, Promise<unknown>>()
  // Pastas grandes demais para fotografar a cada pedido
  private heavy = new Set<string>()
  private readonly file: string

  constructor(private readonly dir: string) {
    this.file = join(dir, 'fotos.json')
    try {
      if (existsSync(this.file)) this.saved = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch {
      // lista ilegível: recomeça
    }
    const limit = Date.now() - KEEP_MS
    if (this.saved.some((one) => one.at < limit)) {
      const roots = new Set(this.saved.filter((one) => one.at < limit).map((one) => one.root))
      this.saved = this.saved.filter((one) => one.at >= limit)
      this.save()
      for (const root of roots) void this.tidy(root).catch((err) => console.error('Falha ao limpar fotos antigas:', err))
    }
  }

  list(agentId: string): Snapshot[] {
    return this.saved.filter((one) => one.agentId === agentId).map(({ id, at, text }) => ({ id, agentId, at, text }))
  }

  async take(agentId: string, folder: string, text: string): Promise<Snapshot | null> {
    const root = await this.rootOf(folder)
    if (!root || this.heavy.has(root)) return null
    try {
      const tree = await this.lock(root, () => this.tree(root))
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
      await this.git(root, ['update-ref', `refs/fotos/${id}`, (await this.git(root, ['commit-tree', tree, '-m', 'foto'])).trim()])
      const one: Saved = { id, agentId, at: Date.now(), text: text.slice(0, 400), root, tree }
      this.saved.push(one)
      this.save()
      return { id, agentId, at: one.at, text: one.text }
    } catch (err) {
      if ((err as { late?: boolean }).late) this.heavy.add(root)
      console.error('Foto dos arquivos não saiu:', err)
      return null
    }
  }

  private find(id: string): Saved {
    const one = this.saved.find((item) => item.id === id)
    if (!one) throw new Error(t('con.back.gone'))
    return one
  }

  async preview(id: string, others: (root: string) => string[]): Promise<RewindPreview> {
    const one = this.find(id)
    const now = await this.lock(one.root, () => this.tree(one.root))
    return { files: await this.changes(one.root, now, one.tree), others: others(one.root) }
  }

  // Põe os arquivos como estavam. Antes, guarda como estão agora: a volta também pode ser desfeita
  async restore(id: string, agentId: string): Promise<Snapshot> {
    const one = this.find(id)
    const before = await this.take(agentId, one.root, '')
    if (!before) throw new Error(t('con.back.noSafety'))
    await this.lock(one.root, async () => {
      const now = this.find(before.id).tree
      const files = await this.changes(one.root, now, one.tree)
      const bring = files.filter((file) => file.state !== 'removed').map((file) => file.path)
      const index = { GIT_INDEX_FILE: join(this.dirOf(one.root), 'volta.index') }
      await this.git(one.root, ['read-tree', one.tree], index)
      if (bring.length) await this.git(one.root, ['checkout-index', '-f', '-z', '--stdin'], index, bring.join('\0') + '\0')
      for (const file of files) {
        const path = join(one.root, file.path)
        // Um projeto com Git próprio aqui dentro aparece como um item só: não é nosso
        if (file.state === 'removed' && !(await lstat(path).then((found) => found.isDirectory(), () => false))) await rm(path, { force: true })
      }
    })
    return before
  }

  // O que mudou desde a foto (para a aba Mudanças)
  async since(id: string): Promise<FileChange[]> {
    const one = this.find(id)
    return this.changes(one.root, one.tree, await this.lock(one.root, () => this.tree(one.root)))
  }

  async diffSince(id: string, path: string): Promise<string> {
    const one = this.find(id)
    const now = await this.lock(one.root, () => this.tree(one.root))
    return this.git(one.root, ['diff', '--no-ext-diff', '--no-color', one.tree, now, '--', path])
  }

  rootFor(id: string): string {
    return this.find(id).root
  }

  private async changes(root: string, from: string, to: string): Promise<FileChange[]> {
    const args = ['diff', '--no-ext-diff', '--no-renames', '-z', from, to]
    const [names, numbers] = await Promise.all([this.git(root, [...args.slice(0, 4), '--name-status', from, to]), this.git(root, [...args.slice(0, 4), '--numstat', from, to])])
    return joinChanges(names, numbers)
  }

  private async rootOf(folder: string): Promise<string | undefined> {
    if (!folder || !existsSync(folder)) return undefined
    const root = resolve((await topLevel(folder)) ?? folder)
    // A pasta do usuário inteira ou um disco inteiro não é um projeto
    return same(root, os.homedir()) || same(root, parse(root).root) ? undefined : root
  }

  private dirOf(root: string): string {
    return join(this.dir, createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 20))
  }

  private git(root: string, args: string[], env: Record<string, string> = {}, input?: string): Promise<string> {
    const who = { GIT_AUTHOR_NAME: 'CodingParty', GIT_AUTHOR_EMAIL: 'fotos@localhost', GIT_COMMITTER_NAME: 'CodingParty', GIT_COMMITTER_EMAIL: 'fotos@localhost' }
    return git(root, ['--git-dir', this.dirOf(root), '--work-tree', root, '-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false', '-c', 'core.longpaths=true', '-c', 'gc.auto=0', ...args], { env: { ...who, ...env }, input, timeout: TIMEOUT_MS })
  }

  private async tree(root: string): Promise<string> {
    const dir = this.dirOf(root)
    if (!existsSync(join(dir, 'HEAD'))) {
      mkdirSync(dir, { recursive: true })
      await git(this.dir, ['init', '--bare', '-q', dir])
      await this.git(root, ['config', 'core.bare', 'false'])
      let own = ''
      try {
        own = readFileSync(join(root, '.git', 'info', 'exclude'), 'utf8')
      } catch {
        // sem Git, ou cópia de trabalho
      }
      writeFileSync(join(dir, 'info', 'exclude'), `${SKIP.join('\n')}\n${own}\n`)
    }
    await this.git(root, ['add', '-A', '--ignore-errors', '.']).catch((err) => {
      // Um arquivo em uso por outro programa não impede a foto dos outros
      if ((err as { late?: boolean }).late || !/unable to|failed to|permission denied|adding files failed/i.test(String(err))) throw err
    })
    return (await this.git(root, ['write-tree'])).trim()
  }

  // Uma foto por vez em cada pasta
  private lock<T>(root: string, work: () => Promise<T>): Promise<T> {
    const next = (this.locks.get(root) ?? Promise.resolve()).catch(() => undefined).then(work)
    this.locks.set(root, next)
    return next
  }

  private async tidy(root: string): Promise<void> {
    if (!this.saved.some((one) => one.root === root)) return rm(this.dirOf(root), { recursive: true, force: true })
    const keep = new Set(this.saved.map((one) => one.id))
    const refs = (await this.git(root, ['for-each-ref', '--format=%(refname)', 'refs/fotos'])).split('\n').filter((ref) => ref && !keep.has(ref.slice('refs/fotos/'.length)))
    if (refs.length) await this.git(root, ['update-ref', '--stdin'], {}, refs.map((ref) => `delete ${ref}\n`).join(''))
    await this.git(root, ['prune', '--expire=now'])
  }

  private save(): void {
    mkdirSync(this.dir, { recursive: true })
    writeFileSync(this.file, JSON.stringify(this.saved), 'utf8')
  }
}

const STATES: Record<string, FileChange['state']> = { A: 'added', D: 'removed', M: 'changed', T: 'changed' }

// Junta "--name-status -z" com "--numstat -z"
export function joinChanges(names: string, numbers: string): FileChange[] {
  const counts = new Map<string, { added: number; removed: number; binary: boolean }>()
  for (const line of numbers.split('\0')) {
    const [added, removed, path] = line.split('\t')
    if (path) counts.set(path, { added: Number(added) || 0, removed: Number(removed) || 0, binary: added === '-' })
  }
  const parts = names.split('\0')
  const files: FileChange[] = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [state, path] = [parts[i][0], parts[i + 1]]
    const { added = 0, removed = 0, binary = false } = counts.get(path) ?? {}
    files.push({ path, state: STATES[state] ?? 'changed', added, removed, ...(binary ? { binary } : {}) })
  }
  return files
}
