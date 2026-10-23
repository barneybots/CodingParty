import crypto from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, shell } from 'electron'
import type { WorkspaceFile, WorkspaceMeta } from '@shared/ipc'

// Um arquivo JSON por workspace em %APPDATA%\SpacePart\workspaces\<id>.json.
// O workspace aberto por último fica em settings.json.

const dir = (): string => join(app.getPath('userData'), 'workspaces')
const fileFor = (id: string): string => join(dir(), `${id}.json`)
const settingsFile = (): string => join(app.getPath('userData'), 'settings.json')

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

export function loadWorkspace(id: string): WorkspaceFile | null {
  assertId(id)
  const file = fileFor(id)
  if (!existsSync(file)) return null
  try {
    const data = readJson<WorkspaceFile>(file)
    if (data.version !== 1) throw new Error(`versão desconhecida: ${data.version}`)
    return data
  } catch (err) {
    // Guarda o arquivo ilegível (com outra extensão, para não aparecer na lista)
    // antes que o salvamento automático grave por cima.
    const backup = join(dir(), `${id}.ilegivel-${Date.now()}.bak`)
    renameSync(file, backup)
    console.error(`Workspace ilegível, guardado em ${backup}:`, err)
    return null
  }
}

// Lê sem efeitos colaterais (não vira backup se estiver ilegível).
export function peekWorkspace(id: string): WorkspaceFile | null {
  assertId(id)
  try {
    return readJson<WorkspaceFile>(fileFor(id))
  } catch {
    return null
  }
}

// Escreve num arquivo temporário e renomeia: se o app fechar no meio, o arquivo antigo fica inteiro.
export async function saveWorkspace(id: string, ws: WorkspaceFile): Promise<void> {
  assertId(id)
  await mkdir(dir(), { recursive: true })
  const tmp = fileFor(id) + '.tmp'
  await writeFile(tmp, JSON.stringify(ws, null, 2), 'utf8')
  await rename(tmp, fileFor(id))
}

export function saveWorkspaceSync(id: string, ws: WorkspaceFile): void {
  assertId(id)
  mkdirSync(dir(), { recursive: true })
  const tmp = fileFor(id) + '.tmp'
  writeFileSync(tmp, JSON.stringify(ws, null, 2), 'utf8')
  renameSync(tmp, fileFor(id))
}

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
        const ws = readJson<WorkspaceFile>(file)
        name = ws.name || id
        floor = Boolean(ws.floor)
      } catch {
        // arquivo ilegível: aparece com o id; ao abrir, vira backup
      }
      return { id, name, floor, created: statSync(file).birthtimeMs }
    })
    .filter((w) => VALID_ID.test(w.id))
    .sort((a, b) => a.created - b.created)
    .map(({ id, name, floor }) => ({ id, name, ...(floor ? { floor } : {}) }))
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
  let current: string | undefined
  try {
    current = readJson<{ currentWorkspace?: string }>(settingsFile()).currentWorkspace
  } catch {
    // sem settings ainda
  }
  const all = listWorkspaces()
  const found = all.find((w) => w.id === current) ?? all[0]
  if (found) return found
  // Primeira vez: cria o workspace padrão
  saveWorkspaceSync('default', emptyWorkspace('Workspace padrão'))
  return { id: 'default', name: 'Workspace padrão' }
}

export function setCurrentWorkspace(id: string): void {
  assertId(id)
  writeFileSync(settingsFile(), JSON.stringify({ currentWorkspace: id }, null, 2), 'utf8')
}
