import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename, join, normalize, relative } from 'node:path'
import { promisify } from 'node:util'
import type { BandNodeData, BoardNodeData, FloorInfo, FloorResult, LandPreview, LandRepoPreview, LandResult, SavedNode, TerminalNodeData, WorkspaceFile } from '@shared/ipc'
import { copyIgnoredFiles, worktreePath } from './floor-tools'
import { saveWorkspaceSync } from './workspace-store'
import { t } from '@shared/i18n'

// Andares: cópias isoladas de um workspace. Cada repositório git usado pelos terminais ganha uma
// git worktree numa branch nova (a partir do commit atual), e o workspace copiado aponta os
// terminais para ela. Mudanças não commitadas do original não vão para o andar.

const run = promisify(execFile)

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', ['-C', cwd, ...args], { windowsHide: true })
  return stdout.trim()
}

async function repoRoot(cwd: string): Promise<string | null> {
  try {
    return normalize(await git(cwd, ['rev-parse', '--show-toplevel']))
  } catch {
    return null
  }
}

async function branchExists(repo: string, branch: string): Promise<boolean> {
  try {
    await git(repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])
    return true
  } catch {
    return false
  }
}

const slugify = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'andar'

// Só terminais locais têm pasta no Windows para virar worktree
function isLocalTerminal(n: SavedNode): n is SavedNode & { data: TerminalNodeData } {
  if (n.type !== 'terminal') return false
  const host = (n.data as TerminalNodeData).host
  return !host || host.type === 'local'
}

export async function createFloor(
  sourceId: string,
  ws: WorkspaceFile,
  name: string,
  race?: FloorInfo['race']
): Promise<FloorResult> {
  const terminals = ws.nodes.filter(isLocalTerminal).filter((n) => n.data.cwd)
  const rootOf = new Map<string, string | null>()
  for (const t of terminals) {
    if (!rootOf.has(t.data.cwd)) rootOf.set(t.data.cwd, await repoRoot(t.data.cwd))
  }
  const roots = [...new Set([...rootOf.values()].filter((r): r is string => r !== null))]
  if (roots.length === 0) {
    throw new Error(t('backend.floors.noRepo'))
  }

  // Um nome livre em todos os repositórios: branch e pasta ainda não existem
  const base = slugify(name)
  let slug = base
  for (let i = 2; ; i++) {
    const taken = await Promise.all(
      roots.map(async (r) => existsSync(worktreePath(r, slug)) || (await branchExists(r, `spacepart/${slug}`)))
    )
    if (!taken.some(Boolean)) break
    slug = `${base}-${i}`
  }
  const branch = `spacepart/${slug}`

  const worktrees: FloorInfo['worktrees'] = []
  const bases: Record<string, string> = {}
  const copied: string[] = []
  for (const repo of roots) {
    const path = worktreePath(repo, slug)
    try {
      bases[repo] = await git(repo, ['rev-parse', 'HEAD'])
      await git(repo, ['worktree', 'add', '-b', branch, path])
      // .env e o que o .codingparty.json pedir (só arquivos que o git ignora)
      for (const f of await copyIgnoredFiles(repo, path).catch(() => [])) copied.push(roots.length > 1 ? `${basename(repo)}/${f}` : f)
    } catch (err) {
      // Desfaz o que já foi criado, para não deixar meio andar para trás
      await removeFloor({ baseWorkspaceId: sourceId, branch, worktrees })
      const detail = (err as { stderr?: string }).stderr?.trim() || String(err)
      throw new Error(t('backend.floors.worktreeFailed', { repo, detail }))
    }
    worktrees.push({ repo, path })
  }

  // Copia o workspace com ids novos (os terminais do andar são processos novos)
  const newIds = new Map(ws.nodes.map((n) => [n.id, `${n.id.split('-')[0]}-${crypto.randomUUID().slice(0, 8)}`]))
  const moved = (old: string): string => newIds.get(old) ?? old
  const nodes: SavedNode[] = ws.nodes.map((n) => {
    const copy = { ...n, id: moved(n.id), data: withNewIds(n, moved) } as SavedNode
    if (isLocalTerminal(n) && n.data.cwd) {
      const root = rootOf.get(n.data.cwd)
      const wt = worktrees.find((w) => w.repo === root)
      if (root && wt) (copy.data as TerminalNodeData).cwd = join(wt.path, relative(root, n.data.cwd))
    }
    return copy
  })
  const edges = ws.edges.map((e) => ({
    ...e,
    id: `e-${crypto.randomUUID().slice(0, 8)}`,
    source: moved(e.source),
    target: moved(e.target)
  }))

  const floorName = `${ws.name} · ${name.trim() || slug}`
  const id = `ws-${crypto.randomBytes(4).toString('hex')}`
  saveWorkspaceSync(id, {
    ...ws,
    name: floorName,
    nodes,
    edges,
    drafts: {},
    settings: { ...ws.settings, view: undefined },
    floor: { baseWorkspaceId: sourceId, branch, worktrees, bases, ...(race ? { race } : {}) }
  })

  const unchanged = [...rootOf.entries()].filter(([, r]) => r === null).map(([cwd]) => cwd)
  return { meta: { id, name: floorName, floor: true }, unchanged, copied }
}

// Equipes e tarefas apontam para agentes pelo id: na cópia, apontam para os agentes dela
export function withNewIds({ type, data }: SavedNode, moved: (id: string) => string): SavedNode['data'] {
  const other = <T extends string | undefined>(id: T): T => (id ? moved(id) : id) as T
  if (type === 'band') {
    const team = data as BandNodeData
    return { ...team, members: team.members.map(moved), active: other(team.active), lead: other(team.lead) }
  }
  if (type === 'terminal') return { ...data, delegatedBy: other((data as TerminalNodeData).delegatedBy) } as TerminalNodeData
  if (type !== 'board') return { ...data }
  const board = data as BoardNodeData
  return {
    ...board,
    stages: board.stages.map((stage) => ({ ...stage, owner: other(stage.owner) })),
    tasks: board.tasks.map((task) => ({
      ...task,
      assignee: other(task.assignee), createdBy: other(task.createdBy), lastHolder: other(task.lastHolder),
      ...(task.handoff ? { handoff: { previousHolder: moved(task.handoff.previousHolder) } } : {}),
      // Os agentes da cópia ainda não receberam nada: a pessoa confere e manda de novo
      ...(task.attempt ? { attempt: { ...task.attempt, holder: moved(task.attempt.holder), state: task.attempt.state === 'manual' ? 'manual' as const : 'uncertain' as const } } : {}),
      ...(task.execution ? { execution: { ...task.execution, plannerId: other(task.execution.plannerId) } } : {})
    }))
  }
}

const lines = (text: string): string[] => text.split(/\r?\n/).filter(Boolean)

// Sem nome ou e-mail configurados no git, o commit e o merge falhariam: só nesses comandos, o que
// faltar vai com a identidade do app. O que a pessoa configurou nunca é trocado.
async function identityArgs(cwd: string): Promise<string[]> {
  const configured = (key: string): Promise<string> => git(cwd, ['config', key]).catch(() => '')
  const [name, email] = await Promise.all([configured('user.name'), configured('user.email')])
  return [...(name ? [] : ['-c', 'user.name=CodingParty']), ...(email ? [] : ['-c', 'user.email=codingparty@localhost'])]
}

// Arquivos que dariam conflito ao juntar, sem tocar em nada (o merge-tree só calcula o resultado).
// Ele sai com o código 1 quando há conflito: a primeira linha é a árvore e depois vêm os arquivos.
async function mergeConflicts(repo: string, target: string, branch: string): Promise<string[]> {
  try {
    await git(repo, ['merge-tree', '--write-tree', '--name-only', target, branch])
    return []
  } catch (err) {
    const { code, stdout } = err as { code?: number; stdout?: string }
    if (code !== 1 || !stdout) throw err
    const [, ...rest] = stdout.split(/\r?\n/)
    const end = rest.indexOf('')
    return end < 0 ? rest : rest.slice(0, end)
  }
}

async function previewRepo(wt: FloorInfo['worktrees'][number], branch: string): Promise<LandRepoPreview> {
  const empty = { commits: [], files: [], dirty: [], targetDirty: false, conflicts: [] }
  try {
    const target = await git(wt.repo, ['rev-parse', '--abbrev-ref', 'HEAD'])
    if (target === 'HEAD') return { repo: wt.repo, target, ...empty, error: t('backend.floors.detachedHead') }
    if (target === branch) return { repo: wt.repo, target, ...empty, error: t('backend.floors.sameBranch') }
    return {
      repo: wt.repo,
      target,
      commits: lines(await git(wt.repo, ['log', '--oneline', `${target}..${branch}`])),
      files: lines(await git(wt.repo, ['diff', '--name-status', `${target}...${branch}`])),
      dirty: existsSync(wt.path) ? lines(await git(wt.path, ['status', '--porcelain'])) : [],
      targetDirty: (await git(wt.repo, ['status', '--porcelain', '--untracked-files=no'])) !== '',
      conflicts: await mergeConflicts(wt.repo, target, branch)
    }
  } catch (err) {
    const detail = (err as { stderr?: string }).stderr?.trim() || String(err)
    return { repo: wt.repo, target: '', ...empty, error: detail }
  }
}

export async function previewLanding(floor: FloorInfo): Promise<LandPreview> {
  return {
    branch: floor.branch,
    baseWorkspaceId: floor.baseWorkspaceId,
    repos: await Promise.all(floor.worktrees.map((wt) => previewRepo(wt, floor.branch)))
  }
}

// Commita o que está sem commit nas worktrees do andar. Devolve as que falharam.
export async function commitFloor(floor: FloorInfo, message: string): Promise<string[]> {
  const failures: string[] = []
  for (const wt of floor.worktrees) {
    if (!existsSync(wt.path)) continue
    try {
      if (!(await git(wt.path, ['status', '--porcelain']))) continue
      await git(wt.path, ['add', '-A'])
      await git(wt.path, [...(await identityArgs(wt.path)), 'commit', '-m', message])
    } catch (err) {
      failures.push(`${wt.path}: ${(err as { stderr?: string }).stderr?.trim() || String(err)}`)
    }
  }
  return failures
}

// Traz o trabalho do andar para a branch aberta em cada repositório original. Confere tudo antes
// de juntar qualquer coisa: com conflito ou mudança sem commit, nada é forçado.
export async function landFloor(floor: FloorInfo): Promise<LandResult> {
  const { repos } = await previewLanding(floor)
  const blocked = repos.flatMap((r) => {
    if (r.error) return [`${r.repo}: ${r.error}`]
    if (r.targetDirty) return [t('backend.floors.targetDirty', { repo: r.repo, target: r.target })]
    return r.conflicts.length ? [t('backend.floors.conflict', { repo: r.repo, files: r.conflicts.join(', ') })] : []
  })
  if (blocked.length) return { merged: [], failures: blocked }

  const result: LandResult = { merged: [], failures: [] }
  for (const r of repos) {
    if (!r.commits.length) continue
    try {
      await git(r.repo, [...(await identityArgs(r.repo)), 'merge', '--no-ff', '-m', t('agentsetup.floor.mergeMessage', { name: floor.branch.replace(/^spacepart\//, '') }), floor.branch])
      result.merged.push(`${basename(r.repo)} → ${r.target}`)
    } catch (err) {
      result.failures.push(`${r.repo}: ${(err as { stderr?: string }).stderr?.trim() || String(err)}`)
      await git(r.repo, ['merge', '--abort']).catch(() => undefined)
    }
  }
  return result
}

// Depois de aterrissar: as worktrees saem e a branch também, se o trabalho já entrou (-d recusa
// apagar o que não foi juntado). Devolve o que não saiu.
export async function finishFloor(floor: FloorInfo): Promise<string[]> {
  const failures = await removeFloor(floor)
  for (const wt of floor.worktrees) {
    await git(wt.repo, ['branch', '-d', floor.branch]).catch((err: { stderr?: string }) => {
      failures.push(`${wt.repo}: ${err.stderr?.trim() || String(err)}`)
    })
  }
  return failures
}

// Andar descartado (perdeu a corrida): worktrees e a branch saem, mesmo com trabalho não juntado.
export async function discardFloor(floor: FloorInfo): Promise<string[]> {
  const failures: string[] = []
  for (const wt of floor.worktrees) {
    if (existsSync(wt.path)) {
      await git(wt.repo, ['worktree', 'remove', '--force', wt.path]).catch((err: { stderr?: string }) => {
        failures.push(`${wt.path}: ${err.stderr?.trim() || String(err)}`)
      })
    }
    await git(wt.repo, ['branch', '-D', floor.branch]).catch(() => undefined)
  }
  return failures
}

// Remove as worktrees do andar. As branches ficam (podem ter trabalho para juntar).
// Devolve as que não puderam ser removidas (por exemplo, com mudanças não commitadas).
export async function removeFloor(floor: FloorInfo): Promise<string[]> {
  const failures: string[] = []
  for (const wt of floor.worktrees) {
    if (!existsSync(wt.path)) continue
    try {
      await git(wt.repo, ['worktree', 'remove', wt.path])
    } catch (err) {
      const detail = (err as { stderr?: string }).stderr?.trim() || String(err)
      failures.push(`${wt.path}: ${detail}`)
    }
  }
  return failures
}
