import { existsSync, readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import type { SavedTeam } from '@shared/ipc'

// Equipes que a pessoa salvou a partir de uma equipe do projeto, em %APPDATA%\CodingParty\equipes.json.
// Valem para todos os workspaces, como os papéis.

const file = (): string => join(app.getPath('userData'), 'equipes.json')
let saveSeq = 0

export function loadTeams(): SavedTeam[] {
  if (!existsSync(file())) return []
  try {
    const list = JSON.parse(readFileSync(file(), 'utf8').replace(/^﻿/, ''))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

async function write(list: SavedTeam[]): Promise<void> {
  const tmp = `${file()}.${++saveSeq}.tmp`
  await writeFile(tmp, JSON.stringify(list, null, 2), 'utf8')
  await rename(tmp, file())
}

// Salva (ou substitui, se já houver uma com o mesmo nome) e devolve a lista
export async function saveTeam(team: SavedTeam): Promise<SavedTeam[]> {
  const list = loadTeams().filter((t) => t.id !== team.id && t.name.toLowerCase() !== team.name.toLowerCase())
  list.push(team)
  await write(list)
  return list
}

export async function removeTeam(id: string): Promise<SavedTeam[]> {
  const list = loadTeams().filter((t) => t.id !== id)
  await write(list)
  return list
}
