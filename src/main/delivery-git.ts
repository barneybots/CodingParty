import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import type { DeliveryDiff, DeliveryTestResult, GitDelivery } from '@shared/ipc'
import { parseProjectConfig } from './floor-tools'
import { stopChildTree } from './stop-child'

const exec = promisify(execFile)
const REF = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i
const MAX_DIFF = 160_000
const TEST_TIMEOUT_MS = 30 * 60 * 1000

function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' }
  for (const name of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY',
    'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE']) delete env[name]
  return env
}

async function git(folder: string, args: string[], maxBuffer = 2 * 1024 * 1024): Promise<string> {
  return (await exec('git', ['-C', folder, ...args], { windowsHide: true, env: gitEnv(), maxBuffer, timeout: 60_000 })).stdout
}

async function resolveCommit(repo: string, ref: string): Promise<string> {
  const result = (await git(repo, ['rev-parse', '--verify', ref + '^{commit}'])).trim()
  if (!REF.test(result)) throw new Error('O Git não retornou um identificador de commit válido.')
  return result
}

export async function captureRevision(folder: string, requested?: string, baseRef?: string): Promise<Pick<GitDelivery, 'repo' | 'commit' | 'base' | 'testCommand'>> {
  if (!isAbsolute(folder)) throw new Error('Escolha um agente com pasta local em um repositório Git.')
  if ((requested && !REF.test(requested)) || (baseRef && !REF.test(baseRef))) {
    throw new Error('Use hashes completos. Em branco, vale HEAD e seu primeiro pai.')
  }
  const repo = (await git(folder, ['rev-parse', '--show-toplevel'])).trim()
  const commit = await resolveCommit(repo, requested || 'HEAD')
  const base = await resolveCommit(repo, baseRef || commit + '^1').catch(() => {
    throw new Error('A entrega precisa de um commit base existente no histórico.')
  })
  if (base === commit) throw new Error('O commit da entrega e a base precisam ser diferentes.')
  await git(repo, ['merge-base', '--is-ancestor', base, commit]).catch(() => {
    throw new Error('A base precisa ser uma revisão anterior que pertence ao histórico da entrega.')
  })
  const config = await git(repo, ['ls-tree', '--name-only', commit, '--', '.codingparty.json'])
  const testCommand = config.trim()
    ? parseProjectConfig(await git(repo, ['show', commit + ':.codingparty.json']), true).test
    : undefined
  return { repo, commit, base, testCommand }
}

export async function readDeliveryDiff(delivery: GitDelivery): Promise<DeliveryDiff> {
  const { repo, base, commit } = delivery
  if (!REF.test(base) || !REF.test(commit)) throw new Error('Os commits salvos não são válidos.')
  const options = ['--no-ext-diff', '--no-textconv', '--no-color']
  const stats = await git(repo, ['diff', ...options, '--stat', base, commit, '--'])
  try {
    const patch = await git(repo, ['diff', ...options, base, commit, '--'], MAX_DIFF)
    return { stats, patch, truncated: false }
  } catch (error) {
    const failure = error as { code?: string; stdout?: string }
    if (failure.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || typeof failure.stdout !== 'string') throw error
    return { stats, patch: failure.stdout, truncated: true }
  }
}

export class DeliveryTests {
  private readonly children = new Set<ChildProcess>()
  private stopped = false
  private active = 0

  get running(): boolean {
    return this.active > 0
  }

  async run(delivery: GitDelivery): Promise<DeliveryTestResult> {
    const { repo, commit, testCommand } = delivery
    if (!testCommand || !REF.test(commit)) throw new Error('Esta revisão não tem um teste válido configurado.')
    const temp = await mkdtemp(join(tmpdir(), 'codingparty-delivery-'))
    const checkout = join(temp, 'checkout')
    let added = false
    this.active += 1
    try {
      await git(repo, ['-c', 'core.hooksPath=' + temp, 'worktree', 'add', '--detach', '--', checkout, commit])
      added = true
      if (await resolveCommit(checkout, 'HEAD') !== commit) throw new Error('A pasta de testes está em outro commit.')
      if (this.stopped) throw new Error('O CodingParty está encerrando.')
      return await this.execute(checkout, testCommand)
    } finally {
      if (added) {
        try {
          await git(repo, ['worktree', 'remove', '--force', '--', checkout])
          await rm(temp, { recursive: true, force: true })
        } catch (error) {
          console.error('Falha ao limpar a pasta temporária da entrega:', error)
        }
      } else {
        await rm(temp, { recursive: true, force: true }).catch(() => undefined)
      }
      this.active -= 1
    }
  }

  stop(): void {
    this.stopped = true
    for (const child of this.children) stopChildTree(child)
  }

  private execute(cwd: string, command: string): Promise<DeliveryTestResult> {
    return new Promise((resolve) => {
      const windows = process.platform === 'win32'
      const child = spawn(windows ? 'cmd.exe' : '/bin/sh', windows ? ['/d', '/s', '/c', command] : ['-c', command], {
        cwd, windowsHide: true, env: { ...gitEnv(), CI: '1' }, stdio: ['ignore', 'pipe', 'pipe']
      })
      this.children.add(child)
      let output = ''
      let timedOut = false
      const append = (data: Buffer | string): void => { output = (output + data.toString()).slice(-20_000) }
      const timer = setTimeout(() => {
        timedOut = true
        stopChildTree(child)
      }, TEST_TIMEOUT_MS)
      child.stdout?.on('data', append)
      child.stderr?.on('data', append)
      child.on('error', (error) => append(error.message))
      child.once('close', (exitCode) => {
        clearTimeout(timer)
        this.children.delete(child)
        if (timedOut) append('\nO teste excedeu o tempo limite.')
        resolve({ state: !timedOut && exitCode === 0 ? 'pass' : 'fail', exitCode, output })
      })
    })
  }
}
