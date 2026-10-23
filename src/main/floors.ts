import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename, dirname, join, normalize, relative } from 'node:path'
import { promisify } from 'node:util'
import type { FloorInfo, FloorResult, SavedNode, TerminalNodeData, WorkspaceFile } from '@shared/ipc'
import { saveWorkspaceSync } from './workspace-store'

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

// Pasta das worktrees: ao lado do repositório, em "<repo>.andares\<nome>"
const worktreePath = (root: string, slug: string): string => join(dirname(root), `${basename(root)}.andares`, slug)

// Só terminais locais têm pasta no Windows para virar worktree
function isLocalTerminal(n: SavedNode): n is SavedNode & { data: TerminalNodeData } {
  if (n.type !== 'terminal') return false
  const host = (n.data as TerminalNodeData).host
  return !host || host.type === 'local'
}

export async function createFloor(sourceId: string, ws: WorkspaceFile, name: string): Promise<FloorResult> {
  const terminals = ws.nodes.filter(isLocalTerminal).filter((n) => n.data.cwd)
  const rootOf = new Map<string, string | null>()
  for (const t of terminals) {
    if (!rootOf.has(t.data.cwd)) rootOf.set(t.data.cwd, await repoRoot(t.data.cwd))
  }
  const roots = [...new Set([...rootOf.values()].filter((r): r is string => r !== null))]
  if (roots.length === 0) {
    throw new Error('Nenhum terminal deste workspace está numa pasta com repositório git.')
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
  for (const repo of roots) {
    const path = worktreePath(repo, slug)
    try {
      await git(repo, ['worktree', 'add', '-b', branch, path])
    } catch (err) {
      // Desfaz o que já foi criado, para não deixar meio andar para trás
      await removeFloor({ baseWorkspaceId: sourceId, branch, worktrees })
      const detail = (err as { stderr?: string }).stderr?.trim() || String(err)
      throw new Error(`Não consegui criar a worktree de ${repo}: ${detail}`)
    }
    worktrees.push({ repo, path })
  }

  // Copia o workspace com ids novos (os terminais do andar são processos novos)
  const newIds = new Map(ws.nodes.map((n) => [n.id, `${n.id.split('-')[0]}-${crypto.randomUUID().slice(0, 8)}`]))
  const nodes: SavedNode[] = ws.nodes.map((n) => {
    const copy = { ...n, id: newIds.get(n.id)!, data: { ...n.data } } as SavedNode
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
    source: newIds.get(e.source) ?? e.source,
    target: newIds.get(e.target) ?? e.target
  }))

  const floorName = `${ws.name} · ${name.trim() || slug}`
  const id = `ws-${crypto.randomBytes(4).toString('hex')}`
  saveWorkspaceSync(id, {
    ...ws,
    name: floorName,
    nodes,
    edges,
    drafts: {},
    floor: { baseWorkspaceId: sourceId, branch, worktrees }
  })

  const unchanged = [...rootOf.entries()].filter(([, r]) => r === null).map(([cwd]) => cwd)
  return { meta: { id, name: floorName, floor: true }, unchanged }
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
