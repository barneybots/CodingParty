import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { promisify } from 'node:util'
import { isolatedPlanKeys, validateExecutionPlan } from '@shared/execution-plan'
import type { DeliveryDiff, DeliveryTestResult, ExecutionIntegration, ExecutionRequest, GitDelivery, SavedNode, TaskCheckout, TerminalNodeData } from '@shared/ipc'
import { copyIgnoredFiles, parseProjectConfig, worktreePath } from './floor-tools'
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

export async function captureRevision(folder: string, requested?: string, baseRef?: string): Promise<Pick<GitDelivery, 'repo' | 'commit' | 'base' | 'branch' | 'testCommand'>> {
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
  const testCommand = await configuredTest(repo, commit)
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

export async function prepareTaskCheckouts(
  workspaceId: string, nodes: SavedNode[], request: ExecutionRequest, terminalRunning: (id: string) => boolean
): Promise<Map<string, TaskCheckout>> {
  const checkouts = new Map<string, TaskCheckout>()
  if (request.mode !== 'automatic' || !request.plan?.steps.some((step) => step.requireGit)) return checkouts
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(request.id)) throw new Error('Identificador da execução inválido.')
  const folders = new Map<string, string>()
  for (const node of nodes) {
    if (node.type !== 'terminal') continue
    const data = node.data as TerminalNodeData
    if (data.cwd && data.kind !== 'shell' && (!data.host || data.host.type === 'local')) folders.set(node.id, data.cwd)
  }
  const steps = validateExecutionPlan(request.plan.steps, new Set(folders.keys()))
  const keys = isolatedPlanKeys(steps)
  const isolated = steps.filter((step) => keys.has(step.key))
  if (isolated.some((step) => steps.some((other) => other !== step && other.assignee === step.assignee))) {
    throw new Error('Cada tarefa isolada precisa de um terminal próprio.')
  }
  const first = await taskProject(folders.get(isolated[0].assignee)!)
  try {
    for (const [index, step] of isolated.entries()) {
      const project = await taskProject(folders.get(step.assignee)!)
      if (project.repo !== first.repo) throw new Error('Escolha um repositório comum para as tarefas da execução.')
      if (terminalRunning(step.assignee)) throw new Error('Feche o terminal antes de criar o andar da tarefa.')
      const checkout = await createTaskCheckout({ ...project, base: first.base }, 'tarefa-' + request.id + '-' + (index + 1))
      checkouts.set(step.assignee, { ...checkout, workspaceId })
    }
    return checkouts
  } catch (error) {
    for (const checkout of checkouts.values()) await discardTaskCheckout(checkout).catch(console.error)
    throw error
  }
}

const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null']
const MERGE_IDENTITY = ['-c', 'user.name=CodingParty', '-c', 'user.email=codingparty@localhost']

async function taskProject(folder: string): Promise<{ repo: string; base: string; subfolder: string }> {
  if (!isAbsolute(folder)) throw new Error('Escolha uma pasta local em um repositório Git.')
  const cwd = await realpath(folder)
  const repo = await realpath((await git(cwd, ['rev-parse', '--show-toplevel'])).trim())
  return { repo, base: await resolveCommit(repo, 'HEAD'), subfolder: relative(repo, cwd) }
}

async function createTaskCheckout(project: Awaited<ReturnType<typeof taskProject>>, slug: string): Promise<Omit<TaskCheckout, 'workspaceId'>> {
  const { repo, base, subfolder } = project
  const path = worktreePath(repo, slug)
  const branch = 'spacepart/' + slug
  const checkout = { repo, path, cwd: join(path, subfolder), branch, base }
  await mkdir(dirname(path), { recursive: true })
  await git(repo, [...NO_HOOKS, 'worktree', 'add', '-b', branch, '--', path, base])
  try {
    if (!(await stat(checkout.cwd)).isDirectory()) throw new Error('A pasta do agente precisa existir no commit base.')
    await copyIgnoredFiles(repo, path)
    return checkout
  } catch (error) {
    await discardTaskCheckout(checkout).catch(console.error)
    throw error
  }
}

// Usado somente ao desfazer a criação, antes de entregar o checkout a qualquer agente.
export async function discardTaskCheckout({ repo, path, branch }: Pick<TaskCheckout, 'repo' | 'path' | 'branch'>): Promise<void> {
  await git(repo, ['worktree', 'remove', '--force', '--', path])
  await git(repo, ['branch', '-d', '--', branch])
}

async function isAncestor(repo: string, ancestor: string, commit: string): Promise<boolean> {
  try {
    await git(repo, ['merge-base', '--is-ancestor', ancestor, commit])
    return true
  } catch (error) {
    if ((error as { code?: number }).code === 1) return false
    throw error
  }
}

async function configuredTest(repo: string, commit: string): Promise<string | undefined> {
  const config = await git(repo, ['ls-tree', '--name-only', commit, '--', '.codingparty.json'])
  return config.trim() ? parseProjectConfig(await git(repo, ['show', commit + ':.codingparty.json']), true).test : undefined
}

export async function captureTaskRevision(checkout: TaskCheckout, requested?: string, base?: string): Promise<Awaited<ReturnType<typeof captureRevision>>> {
  if (!checkout.seed) throw new Error('O andar ainda precisa ser preparado pelo CodingParty.')
  if (base && base.toLowerCase() !== checkout.seed) throw new Error('Use o commit base registrado no cartão da tarefa.')
  const branch = (await git(checkout.path, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim()
  if (branch !== checkout.branch) throw new Error('Abra a branch da tarefa no seu andar.')
  const revision = await captureRevision(checkout.path, requested, checkout.seed)
  if (!await isAncestor(checkout.repo, revision.commit, await resolveCommit(checkout.path, 'HEAD'))) {
    throw new Error('O commit entregue precisa pertencer à branch da tarefa.')
  }
  await git(checkout.repo, ['update-ref', 'refs/codingparty/deliveries/' + revision.commit, revision.commit])
  return { ...revision, repo: checkout.repo, branch }
}

async function temporaryCheckout<T>(repo: string, commit: string, use: (checkout: string) => Promise<T>): Promise<T> {
  const temp = await mkdtemp(join(tmpdir(), 'codingparty-delivery-'))
  const checkout = join(temp, 'checkout')
  let added = false
  try {
    await git(repo, ['-c', 'core.hooksPath=' + temp, 'worktree', 'add', '--detach', '--', checkout, commit])
    added = true
    if (await resolveCommit(checkout, 'HEAD') !== commit) throw new Error('A pasta temporária está em outro commit.')
    return await use(checkout)
  } finally {
    try {
      if (added) await git(repo, ['worktree', 'remove', '--force', '--', checkout])
      await rm(temp, { recursive: true, force: true })
    } catch (error) {
      console.error('Falha ao limpar a pasta temporária da entrega:', error)
    }
  }
}

// Cada merge tem como entrada o hash revisado, nunca o HEAD mutável da branch do agente.
export async function combineRevisions(repo: string, base: string, deliveries: string[]): Promise<string> {
  if (![base, ...deliveries].every((commit) => REF.test(commit))) throw new Error('A combinação precisa de hashes completos.')
  if (!deliveries.length) return base
  return temporaryCheckout(repo, base, async (checkout) => {
    for (const commit of deliveries) {
      try {
        await git(checkout, [...NO_HOOKS, ...MERGE_IDENTITY, 'merge', '--no-edit', '--no-gpg-sign', '--no-autostash', commit])
      } catch (error) {
        const detail = (error as { stdout?: string; stderr?: string })
        throw new Error('Falha ao combinar ' + commit.slice(0, 12) + '. ' + (detail.stdout || detail.stderr || String(error)).trim())
      }
    }
    const commit = await resolveCommit(checkout, 'HEAD')
    await git(repo, ['update-ref', 'refs/codingparty/combinations/' + commit, commit])
    return commit
  })
}

async function cleanCheckout(folder: string): Promise<void> {
  if ((await git(folder, ['status', '--porcelain', '--untracked-files=all'])).trim()) {
    throw new Error('Há mudanças sem commit em ' + folder + '. Guarde-as antes de continuar.')
  }
}

async function updateCheckout(folder: string, commit: string): Promise<void> {
  await git(folder, [...NO_HOOKS, 'merge', '--ff-only', '--no-autostash', '--no-overwrite-ignore', commit])
}

export async function seedTaskCheckout(checkout: TaskCheckout, commit: string): Promise<void> {
  const branch = (await git(checkout.path, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim()
  if (branch !== checkout.branch) throw new Error('Abra a branch da tarefa no seu andar.')
  const head = await resolveCommit(checkout.path, 'HEAD')
  if (await isAncestor(checkout.path, commit, head)) return
  if (head !== checkout.base) throw new Error('O andar tem commits feitos antes da chegada das dependências.')
  await cleanCheckout(checkout.path)
  await updateCheckout(checkout.path, commit)
}

export async function prepareIntegration(repo: string, receipts: GitDelivery[], previous?: ExecutionIntegration): Promise<ExecutionIntegration> {
  const branch = (await git(repo, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim()
  const base = await resolveCommit(repo, 'HEAD')
  const deliveries = receipts.map((receipt) => receipt.id)
  if (previous?.branch === branch && previous.base === base &&
      previous.deliveries.length === deliveries.length && previous.deliveries.every((id, index) => id === deliveries[index])) return previous
  const commit = await combineRevisions(repo, base, receipts.map((receipt) => receipt.commit))
  return { repo, branch, base, commit, deliveries, configuredTestCommand: await configuredTest(repo, commit) }
}

export async function landIntegration(integration: ExecutionIntegration, beforeWrite: () => void): Promise<void> {
  const { repo, branch, base, commit } = integration
  if (![base, commit].every((hash) => REF.test(hash))) throw new Error('A integração precisa de hashes completos.')
  const currentBranch = (await git(repo, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim()
  if (branch !== currentBranch) throw new Error('Abra a branch de destino ' + branch + ' antes de integrar.')
  const head = await resolveCommit(repo, 'HEAD')
  // A branch pode ter avançado depois de uma integração cujo checkpoint falhou.
  if (await isAncestor(repo, commit, head)) return
  if (head !== base) throw new Error('O destino avançou. Prepare e teste uma nova combinação.')
  await cleanCheckout(repo)
  beforeWrite()
  await updateCheckout(repo, commit)
  if (await resolveCommit(repo, 'HEAD') !== commit) throw new Error('Confira o estado da branch de destino e prepare novamente.')
}

export class DeliveryTests {
  private readonly children = new Set<ChildProcess>()
  private stopped = false
  private active = 0

  get running(): boolean {
    return this.active > 0
  }

  async run(delivery: Pick<GitDelivery, 'repo' | 'commit' | 'testCommand'>): Promise<DeliveryTestResult> {
    const { repo, commit, testCommand } = delivery
    if (!testCommand || !REF.test(commit)) throw new Error('Esta revisão não tem um teste válido configurado.')
    this.active += 1
    try {
      return await temporaryCheckout(repo, commit, (checkout) => {
        if (this.stopped) throw new Error('O CodingParty está encerrando.')
        return this.execute(checkout, testCommand)
      })
    } finally {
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
