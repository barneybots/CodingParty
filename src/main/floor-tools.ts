import crypto from 'node:crypto'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, normalize, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import type { FloorInfo, FloorRepoStatus, FloorStatusMap, FloorTest, WorkspaceMeta } from '@shared/ipc'
import { stopChildTree } from './stop-child'
import { t } from '@shared/i18n'

// Ferramentas dos andares (git worktrees), com ideias do Octo (github.com/lucasmarujo/octo, MIT):
// - arquivos que o git ignora (como o .env) copiados do projeto para cada andar novo
// - o que mudou em cada andar desde que ele nasceu, e os arquivos que dois andares mexem ao mesmo tempo
// - o teste do projeto rodando no andar quando um agente dele termina o turno, depois de a pessoa
//   aprovar aquele comando exato
// A configuração fica num .codingparty.json na raiz do repositório:
//   { "copiar": [".env", "config/local.toml"], "teste": "npm test" }

export const worktreePath = (root: string, slug: string): string => join(dirname(root), `${basename(root)}.andares`, slug)

const run = promisify(execFile)

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', ['-C', cwd, ...args], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  return stdout.trim()
}

export interface ProjectConfig {
  copy: string[]
  test?: string
}

const CONFIG_FILE = '.codingparty.json'
// Copiados mesmo sem configuração, se existirem e o git ignorar
const DEFAULT_COPY = ['.env', '.env.local']
const TEST_TIMEOUT_MS = 30 * 60 * 1000
const TEST_OUTPUT_LIMIT = 20000

export function parseProjectConfig(content: string, strict = false): ProjectConfig {
  const raw = JSON.parse(content.replace(/^﻿/, '')) as Record<string, unknown>
  if (strict && (!raw || typeof raw !== 'object' || Array.isArray(raw))) throw new Error(t('backend.git.badConfig'))
  const list = raw.copiar ?? raw.copy
  const test = raw.teste ?? raw.test
  if (strict && test !== undefined && typeof test !== 'string') throw new Error(t('backend.git.testNotText'))
  return {
    copy: Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [],
    test: typeof test === 'string' && test.trim() ? test.trim() : undefined
  }
}

export function readProjectConfig(repo: string): ProjectConfig {
  try {
    return parseProjectConfig(readFileSync(join(repo, CONFIG_FILE), 'utf8'))
  } catch {
    return { copy: [] }
  }
}

// Caminho relativo seguro dentro do repositório (nada de .. nem caminho absoluto)
function insideRepo(repo: string, rel: string): string | undefined {
  if (!rel || isAbsolute(rel)) return undefined
  const full = normalize(join(repo, rel))
  const back = relative(repo, full)
  if (!back || back.startsWith('..') || isAbsolute(back)) return undefined
  return full
}

// Copia para a worktree os arquivos da lista que existem no projeto e que o git ignora (assim nunca
// aparecem nas mudanças nem entram ao aterrissar). Devolve os que foram copiados.
export async function copyIgnoredFiles(repo: string, worktree: string): Promise<string[]> {
  const config = readProjectConfig(repo)
  const wanted = [...new Set([...DEFAULT_COPY, ...config.copy])]
  const copied: string[] = []
  for (const rel of wanted) {
    const from = insideRepo(repo, rel)
    if (!from || !existsSync(from) || !statSync(from).isFile()) continue
    try {
      await git(repo, ['check-ignore', '-q', relative(repo, from).split(sep).join('/')])
    } catch {
      continue // não é ignorado: o git já leva (ou o arquivo não deveria sair do projeto)
    }
    const to = join(worktree, relative(repo, from))
    if (existsSync(to)) continue
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, to)
    copied.push(relative(repo, from))
  }
  return copied
}

// Commit de onde o andar partiu (anotado ao criar; andares antigos usam o merge-base)
async function baseOf(floor: FloorInfo, repo: string): Promise<string | undefined> {
  const known = floor.bases?.[repo]
  if (known) return known
  try {
    return await git(repo, ['merge-base', 'HEAD', floor.branch])
  } catch {
    return undefined
  }
}

const sha = (text: string): string => crypto.createHash('sha256').update(text).digest('hex')

export class FloorTools {
  private trusted: Record<string, string> = {}
  // Teste de cada worktree: estado e o processo rodando
  private tests = new Map<string, FloorTest>()
  private running = new Map<string, ChildProcess>()

  constructor(private trustFile: string) {
    try {
      if (existsSync(trustFile)) this.trusted = JSON.parse(readFileSync(trustFile, 'utf8'))
    } catch {
      this.trusted = {}
    }
  }

  // A pessoa aprovou este comando de teste para este repositório (vale até o comando mudar)
  trust(repo: string, command: string): boolean {
    const current = readProjectConfig(repo).test
    if (!current || current !== command) return false
    this.trusted[normalize(repo)] = sha(command)
    writeFileSync(this.trustFile, JSON.stringify(this.trusted, null, 2), 'utf8')
    return true
  }

  private isTrusted(repo: string, command: string): boolean {
    return this.trusted[normalize(repo)] === sha(command)
  }

  private testState(repo: string, path: string): FloorTest | undefined {
    const command = readProjectConfig(repo).test
    if (!command) return undefined
    if (!this.isTrusted(repo, command)) return { command, state: 'untrusted' }
    const known = this.tests.get(path)
    return known && known.command === command ? known : { command, state: 'idle' }
  }

  // Um agente de um andar terminou o turno: roda o teste na worktree onde ele trabalha
  runTestFor(floor: FloorInfo, cwd: string): void {
    const wt = floor.worktrees.find((w) => {
      const back = relative(w.path, cwd)
      return !back.startsWith('..') && !isAbsolute(back)
    })
    if (!wt || !existsSync(wt.path)) return
    const command = readProjectConfig(wt.repo).test
    if (!command || !this.isTrusted(wt.repo, command)) return
    this.running.get(wt.path)?.kill()
    const state: FloorTest = { command, state: 'running', at: Date.now(), output: '' }
    this.tests.set(wt.path, state)
    const child = spawn('cmd.exe', ['/d', '/s', '/c', command], { cwd: wt.path, windowsHide: true, env: { ...process.env, CI: '1' } })
    this.running.set(wt.path, child)
    const timer = setTimeout(() => child.kill(), TEST_TIMEOUT_MS)
    const out = (data: Buffer): void => {
      state.output = ((state.output ?? '') + data.toString('utf8')).slice(-TEST_OUTPUT_LIMIT)
    }
    child.stdout?.on('data', out)
    child.stderr?.on('data', out)
    child.on('error', (err) => out(Buffer.from(`\n${err.message}\n`)))
    child.on('close', (code) => {
      clearTimeout(timer)
      if (this.running.get(wt.path) !== child) return // um turno novo já começou outro
      this.running.delete(wt.path)
      state.state = code === 0 ? 'pass' : 'fail'
      state.at = Date.now()
    })
  }

  stopTests(floor: FloorInfo): void {
    for (const wt of floor.worktrees) {
      this.running.get(wt.path)?.kill()
      this.running.delete(wt.path)
      this.tests.delete(wt.path)
    }
  }

  hasRunningTests(): boolean {
    return this.running.size > 0
  }

  stopAllTests(): void {
    for (const child of this.running.values()) stopChildTree(child)
    this.running.clear()
  }

  // O que mudou em cada andar e onde dois andares mexem nos mesmos arquivos
  async status(floors: { meta: WorkspaceMeta; floor: FloorInfo }[]): Promise<FloorStatusMap> {
    const result: FloorStatusMap = {}
    for (const { meta, floor } of floors) {
      result[meta.id] = await Promise.all(
        floor.worktrees.map(async (wt): Promise<FloorRepoStatus> => {
          const status: FloorRepoStatus = { repo: wt.repo, path: wt.path, files: [], added: 0, removed: 0, conflictsWith: [] }
          if (!existsSync(wt.path)) return { ...status, missing: true }
          status.test = this.testState(wt.repo, wt.path)
          const base = await baseOf(floor, wt.repo)
          status.base = base
          if (!base) return status
          try {
            const files = new Set<string>()
            for (const line of (await git(wt.path, ['diff', '--numstat', base])).split(/\r?\n/).filter(Boolean)) {
              const [add, del, ...name] = line.split('\t')
              status.added += Number(add) || 0
              status.removed += Number(del) || 0
              files.add(name.join('\t'))
            }
            for (const f of (await git(wt.path, ['ls-files', '--others', '--exclude-standard'])).split(/\r?\n/).filter(Boolean)) {
              files.add(f)
            }
            status.files = [...files]
          } catch {
            // repositório ocupado ou base sumida: fica sem números desta vez
          }
          return status
        })
      )
    }
    // Andares do mesmo repositório que mexem nos mesmos arquivos
    const entries = Object.entries(result)
    for (const [id, repos] of entries) {
      for (const r of repos) {
        const mine = new Set(r.files)
        for (const [otherId, otherRepos] of entries) {
          if (otherId === id) continue
          const other = otherRepos.find((o) => normalize(o.repo) === normalize(r.repo))
          if (!other) continue
          const shared = other.files.filter((f) => mine.has(f))
          if (shared.length) {
            const name = floors.find((f) => f.meta.id === otherId)?.meta.name ?? otherId
            r.conflictsWith.push({ floorId: otherId, name, files: shared })
          }
        }
      }
    }
    return result
  }
}
