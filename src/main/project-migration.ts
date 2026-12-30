import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BoardNodeData, MigratedProject, MigrationReport, WorkspaceFile } from '@shared/ipc'
import { convertCanvas, parseProject, toProject } from '@shared/project-file'

// Primeira vez no 2.0: cada projeto do canvas (workspaces\) ganha um arquivo no formato novo
// (projetos\). A pasta antiga só é lida, então a versão 1.x continua abrindo tudo como estava.

const REPORT = 'conversao.txt'
export const reportFile = (dir: string): string => join(dir, REPORT)

type Progress = Record<string, Pick<BoardNodeData, 'tasks' | 'nextId'>>

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as T

function withProgress(ws: WorkspaceFile, progress: Progress): WorkspaceFile {
  return { ...ws, nodes: ws.nodes.map((node) => (node.type === 'board' && Object.hasOwn(progress, node.id) ? { ...node, data: { ...node.data, ...progress[node.id] } } : node)) }
}

// Devolve o relatório, ou nada quando não havia o que converter. Se algo falhar no meio, a pasta
// nova não aparece: na próxima abertura começa de novo.
export function migrateProjects(oldDir: string, newDir: string): MigrationReport | undefined {
  if (existsSync(newDir) || !existsSync(oldDir)) return undefined
  const files = readdirSync(oldDir).filter((file) => /^[\w-]+\.json$/.test(file))
  if (!files.length) return undefined
  const draft = `${newDir}.convertendo`
  rmSync(draft, { recursive: true, force: true })
  mkdirSync(join(draft, 'progresso'), { recursive: true })
  const projects: MigratedProject[] = []
  const unreadable: string[] = []
  for (const file of files) {
    const id = file.slice(0, -'.json'.length)
    const source = join(oldDir, file)
    // Falha de disco para tudo (e tenta de novo depois); só o arquivo estragado é pulado
    const raw = readFileSync(source, 'utf8').replace(/^\uFEFF/, '')
    let old: WorkspaceFile
    try {
      old = parseProject(JSON.parse(raw))
    } catch {
      unreadable.push(file)
      continue
    }
    const progressFile = join(oldDir, 'progresso', file)
    let progress: Progress = {}
    try {
      if (existsSync(progressFile)) progress = readJson<Progress>(progressFile)
    } catch {
      unreadable.push(`progresso/${file}`)
    }
    const { ws, report } = convertCanvas(withProgress(old, progress))
    const target = join(draft, file)
    writeFileSync(target, JSON.stringify(toProject(ws), null, 2), 'utf8')
    // Mantém a data: é ela que diz qual projeto é o mais recente
    const { atime, mtime } = statSync(source)
    utimesSync(target, atime, mtime)
    projects.push({ id, ...report })
  }
  const result: MigrationReport = { at: Date.now(), from: oldDir, projects, unreadable, seen: false }
  writeFileSync(reportFile(draft), JSON.stringify(result, null, 2), 'utf8')
  renameSync(draft, newDir)
  return result
}

export function readMigration(dir: string): MigrationReport | null {
  try {
    return readJson<MigrationReport>(reportFile(dir))
  } catch {
    return null
  }
}

export function markMigrationSeen(dir: string): void {
  const report = readMigration(dir)
  if (report && !report.seen) writeFileSync(reportFile(dir), JSON.stringify({ ...report, seen: true }, null, 2), 'utf8')
}
