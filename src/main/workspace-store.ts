import crypto from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, shell } from 'electron'
import type { BoardNodeData, BoardUpdate, MigrationReport, WorkspaceBackup, WorkspaceFile, WorkspaceMeta } from '@shared/ipc'
import { parseProject, toProject } from '@shared/project-file'
import { oldData } from './beta'
import { markMigrationSeen, migrateProjects, readMigration } from './project-migration'
import { getCurrentWorkspaceId, setCurrentWorkspaceId } from './app-settings'
import { t } from '@shared/i18n'

// Um arquivo JSON por projeto em %APPDATA%\CodingParty\projetos\<id>.json (formato em
// shared/project-file.ts). O projeto aberto por último fica em settings.json. A pasta workspaces\,
// da versão 1.x, é só lida, uma vez (project-migration.ts).

const dir = (): string => join(app.getPath('userData'), 'projetos')
export const activityDir = (): string => join(dir(), 'atividade')
export const migrateFromCanvas = (): MigrationReport | undefined => migrateProjects(join(oldData(), 'workspaces'), dir())
export const migration = (): MigrationReport | null => readMigration(dir())
export const migrationSeen = (): void => markMigrationSeen(dir())
const fileFor = (id: string): string => join(dir(), `${id}.json`)
const progressDir = (): string => join(dir(), 'progresso')
const progressFile = (id: string): string => join(progressDir(), `${id}.json`)

type BoardProgress = Pick<BoardNodeData, 'tasks' | 'nextId'>

function readProgress(id: string): Record<string, BoardProgress> {
  const file = progressFile(id)
  return existsSync(file) ? readJson<Record<string, BoardProgress>>(file) : {}
}

function writeProgress(id: string, progress: Record<string, BoardProgress>): void {
  mkdirSync(progressDir(), { recursive: true })
  const file = progressFile(id)
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(progress), 'utf8')
  renameSync(tmp, file)
}

// O despacho depende deste checkpoint, inclusive quando o workspace não está aberto.
export function saveBoardProgress({ workspaceId, boardId, data }: BoardUpdate): void {
  assertId(workspaceId)
  writeProgress(workspaceId, {
    ...readProgress(workspaceId),
    [boardId]: { tasks: data.tasks, nextId: data.nextId }
  })
}

function withBoardProgress(id: string, ws: WorkspaceFile): WorkspaceFile {
  const progress = readProgress(id)
  return {
    ...ws,
    nodes: ws.nodes.map((node) => node.type === 'board' && Object.hasOwn(progress, node.id)
      ? { ...node, data: { ...node.data, ...progress[node.id] } }
      : node)
  }
}

const VALID_ID = /^[\w-]+$/

function assertId(id: string): void {
  if (!VALID_ID.test(id)) throw new Error(`id de workspace inválido: ${id}`)
}

export function emptyWorkspace(name: string): WorkspaceFile {
  return { version: 1, name, viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [], settings: {} }
}

// Lê o JSON tirando o BOM que alguns editores do Windows colocam no início do arquivo.
function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')) as T
}

const readProject = (file: string): WorkspaceFile => parseProject(readJson(file))
const write = (id: string, ws: WorkspaceFile): string => JSON.stringify(toProject(withBoardProgress(id, ws)), null, 2)

// O que ainda não chegou ao disco (na fila ou sendo gravado agora) é mais novo do que o arquivo
function unsaved(id: string): WorkspaceFile | undefined {
  const inFlight = writing.get(id)
  return queued.get(id)?.ws ?? (inFlight && !stale(id, inFlight.seq) ? inFlight.ws : undefined)
}

// A versão mais nova do projeto, gravada ou não
export function latestWorkspace(id: string): WorkspaceFile | null {
  assertId(id)
  const pending = unsaved(id)
  return pending ? withBoardProgress(id, pending) : peekWorkspace(id)
}

export function loadWorkspace(id: string): WorkspaceFile | null {
  assertId(id)
  const pending = unsaved(id)
  if (pending) return withBoardProgress(id, pending)
  const file = fileFor(id)
  if (!existsSync(file)) return null
  let data: WorkspaceFile
  try {
    data = readProject(file)
  } catch (err) {
    // Guarda o arquivo ilegível (com outra extensão, para não aparecer na lista)
    // antes que o salvamento automático grave por cima.
    const backup = join(dir(), `${id}.ilegivel-${Date.now()}.bak`)
    renameSync(file, backup)
    console.error(`Workspace ilegível, guardado em ${backup}:`, err)
    return null
  }
  return withBoardProgress(id, data)
}

// Lê sem efeitos colaterais (não vira backup se estiver ilegível).
export function peekWorkspace(id: string): WorkspaceFile | null {
  assertId(id)
  try {
    return withBoardProgress(id, readProject(fileFor(id)))
  } catch {
    return null
  }
}

// Escreve num arquivo temporário e renomeia: se o app fechar no meio, o arquivo antigo fica inteiro.
// As gravações de um workspace vão uma de cada vez; as que chegam enquanto uma grava viram uma
// só (vale a mais nova). No Windows, renomear por cima de um arquivo que outro programa está
// lendo (antivírus, indexador) falha por um instante com EPERM/EBUSY: tenta de novo antes de
// desistir. Cada gravação tem um número; uma mais antiga nunca grava por cima de uma mais nova.
const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])
const RETRY_DELAYS_MS = [30, 80, 200, 500, 1000]

let saveSeq = 0
const written = new Map<string, number>()
const queued = new Map<string, { ws: WorkspaceFile; seq: number }>()
const writing = new Map<string, { ws: WorkspaceFile; seq: number }>()
const chains = new Map<string, Promise<void>>()

const isRetryable = (err: unknown): boolean => RETRY_CODES.has((err as NodeJS.ErrnoException).code ?? '')
const stale = (id: string, seq: number): boolean => (written.get(id) ?? 0) > seq

export function saveWorkspace(id: string, ws: WorkspaceFile): Promise<void> {
  assertId(id)
  const waiting = queued.has(id)
  queued.set(id, { ws, seq: ++saveSeq })
  // Já há uma gravação esperando a vez: ela vai pegar estes dados
  if (waiting) return chains.get(id)!
  const run = (chains.get(id) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const next = queued.get(id)
      queued.delete(id)
      if (!next || stale(id, next.seq)) return
      writing.set(id, next)
      try {
        await writeAtomic(id, next.ws, next.seq)
      } finally {
        writing.delete(id)
      }
    })
  chains.set(id, run)
  const done = (): void => {
    if (chains.get(id) === run) chains.delete(id)
  }
  run.then(done, done)
  return run
}

async function writeAtomic(id: string, ws: WorkspaceFile, seq: number): Promise<void> {
  await mkdir(dir(), { recursive: true })
  backupOncePerDay(id)
  const tmp = `${fileFor(id)}.${seq}.tmp`
  await writeFile(tmp, write(id, ws), 'utf8')
  try {
    for (let attempt = 0; ; attempt++) {
      // Uma gravação mais nova (a do fechamento do app) já foi para o disco
      if (stale(id, seq)) return
      try {
        renameSync(tmp, fileFor(id))
        written.set(id, seq)
        return
      } catch (err) {
        if (!isRetryable(err) || attempt >= RETRY_DELAYS_MS.length) throw err
        await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]))
      }
    }
  } finally {
    rmSync(tmp, { force: true })
  }
}

// Usada ao fechar a janela: não dá para esperar, então espera parada entre as tentativas
export function saveWorkspaceSync(id: string, ws: WorkspaceFile): void {
  assertId(id)
  mkdirSync(dir(), { recursive: true })
  const seq = ++saveSeq
  // O que estava na fila é mais antigo do que isto
  queued.delete(id)
  backupOncePerDay(id)
  const tmp = `${fileFor(id)}.${seq}.tmp`
  writeFileSync(tmp, write(id, ws), 'utf8')
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        renameSync(tmp, fileFor(id))
        written.set(id, seq)
        return
      } catch (err) {
        if (!isRetryable(err) || attempt >= RETRY_DELAYS_MS.length) throw err
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, RETRY_DELAYS_MS[attempt])
      }
    }
  } finally {
    rmSync(tmp, { force: true })
  }
}

// Usa a versão mais recente disponível, inclusive durante o fechamento de outro workspace.
export function withUnloadedTerminals(ws: WorkspaceFile, terminals?: ReadonlySet<string>): WorkspaceFile {
  if (!terminals?.size) return ws
  const nodes = ws.nodes.map((node) => node.type === 'terminal' && terminals.has(node.id)
    ? { ...node, data: { ...node.data, unloaded: true } }
    : node)
  return { ...ws, nodes }
}

export function pauseWorkspaceTerminals(id: string, terminals: ReadonlySet<string>): void {
  const ws = latestWorkspace(id)
  if (ws) saveWorkspaceSync(id, withUnloadedTerminals(ws, terminals))
}

// Temporários que sobraram de uma gravação interrompida (o app fechou ou caiu no meio)
export function cleanupTempFiles(): void {
  if (!existsSync(dir())) return
  for (const f of readdirSync(dir())) if (/\.json(\.\d+)?\.tmp$/.test(f)) rmSync(join(dir(), f), { force: true })
}

// ---------- Cópias de segurança ----------
// Na primeira gravação de cada dia, o arquivo como estava vai para backups\<id>\<data>.json.
// Ficam as 7 mais recentes. Antes de voltar a uma cópia, o estado atual vira antes-de-voltar.json.

const BACKUPS_KEPT = 7
const BEFORE_RESTORE = 'antes-de-voltar'
const backupDir = (id: string): string => join(dir(), 'backups', id)
const backedUp = new Set<string>()
const today = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function backupOncePerDay(id: string): void {
  const key = `${id}:${today()}`
  if (backedUp.has(key)) return
  backedUp.add(key)
  try {
    if (!existsSync(fileFor(id))) return
    const target = join(backupDir(id), `${today()}.json`)
    if (existsSync(target)) return
    mkdirSync(backupDir(id), { recursive: true })
    copyFileSync(fileFor(id), target)
    const dated = readdirSync(backupDir(id))
      .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f))
      .sort()
      .reverse()
    for (const old of dated.slice(BACKUPS_KEPT)) rmSync(join(backupDir(id), old), { force: true })
  } catch (err) {
    console.error(`Não consegui guardar a cópia do dia do workspace ${id}:`, err)
  }
}

export function listBackups(id: string): WorkspaceBackup[] {
  assertId(id)
  if (!existsSync(backupDir(id))) return []
  return readdirSync(backupDir(id))
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const stat = statSync(join(backupDir(id), f))
      let nodes = 0
      try {
        nodes = readProject(join(backupDir(id), f)).nodes.length
      } catch {
        // cópia ilegível: aparece sem a contagem
      }
      return { name: f.slice(0, -'.json'.length), savedAt: stat.mtimeMs, nodes }
    })
    .sort((a, b) => b.savedAt - a.savedAt)
}

// Devolve o conteúdo da cópia; o atual fica guardado como antes-de-voltar (dá para desfazer)
export function restoreBackup(id: string, name: string): WorkspaceFile {
  assertId(id)
  if (!/^(\d{4}-\d{2}-\d{2}|antes-de-voltar)$/.test(name)) throw new Error(t('backend.ws.invalidBackup', { name }))
  const data = readProject(join(backupDir(id), `${name}.json`))
  if (existsSync(fileFor(id))) {
    mkdirSync(backupDir(id), { recursive: true })
    const current = withBoardProgress(id, readProject(fileFor(id)))
    writeFileSync(join(backupDir(id), `${BEFORE_RESTORE}.json`), JSON.stringify(toProject(current), null, 2), 'utf8')
  }
  const progress: Record<string, BoardProgress> = Object.create(null)
  for (const node of data.nodes) {
    if (node.type !== 'board') continue
    const board = node.data as BoardNodeData
    for (const task of board.tasks) {
      if (task.attempt && task.attempt.state !== 'manual') task.attempt.state = 'uncertain'
    }
    progress[node.id] = { tasks: board.tasks, nextId: board.nextId }
  }
  writeProgress(id, progress)
  return data
}

export const backupsFolder = (id: string): string => (existsSync(backupDir(id)) ? backupDir(id) : dir())

export function listWorkspaces(): WorkspaceMeta[] {
  if (!existsSync(dir())) return []
  return readdirSync(dir())
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const id = f.slice(0, -'.json'.length)
      const file = join(dir(), f)
      let name = id
      let floor = false
      try {
        const project = readJson<{ name?: string; copy?: unknown }>(file)
        name = project.name || id
        floor = Boolean(project.copy)
      } catch {
        // arquivo ilegível: aparece com o id; ao abrir, vira backup
      }
      return { id, name, floor, modified: statSync(file).mtimeMs }
    })
    .filter((w) => VALID_ID.test(w.id))
    .sort((a, b) => b.modified - a.modified)
    .map(({ id, name, floor, modified }) => ({ id, name, modified, ...(floor ? { floor } : {}) }))
}

export function createWorkspace(name: string): WorkspaceMeta {
  const id = `ws-${crypto.randomBytes(4).toString('hex')}`
  saveWorkspaceSync(id, emptyWorkspace(name))
  return { id, name }
}

export function renameWorkspace(id: string, name: string): void {
  const ws = loadWorkspace(id)
  if (ws) saveWorkspaceSync(id, { ...ws, name })
}

// Vai para a Lixeira, não é apagado de vez.
export async function deleteWorkspace(id: string): Promise<void> {
  assertId(id)
  if (existsSync(fileFor(id))) await shell.trashItem(fileFor(id))
}

// ---------- Workspace atual ----------

export function getCurrentWorkspace(): WorkspaceMeta {
  const current = getCurrentWorkspaceId()
  const all = listWorkspaces()
  const found = all.find((w) => w.id === current) ?? all[0]
  if (found) return found
  // Primeira vez: cria o workspace padrão
  const name = t('backend.ws.default')
  saveWorkspaceSync('default', emptyWorkspace(name))
  return { id: 'default', name }
}

export function setCurrentWorkspace(id: string): void {
  assertId(id)
  setCurrentWorkspaceId(id)
}
