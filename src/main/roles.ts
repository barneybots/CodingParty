import { existsSync, readFileSync } from 'node:fs'
import { writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { migrateColor, type Role } from '@shared/ipc'
import { LANGUAGES, t, translate, type Key } from '@shared/i18n'

// Papéis são globais (valem para todos os workspaces) e ficam em %APPDATA%\CodingParty\roles.json.

// Nome e instruções dos papéis prontos ficam em agentsetup.role.<id>.name/.instructions, no idioma
// do app. Aqui eles são lidos na hora (getters): quem pede os padrões recebe o idioma atual.
type BuiltinRole = Omit<Role, 'name' | 'instructions' | 'builtin'>

const BUILTIN: BuiltinRole[] = [
  { id: 'cerebro', color: '#e07b4f', coordinatorOnly: true, defaultKind: 'claude', defaultModel: 'sonnet', usesSecondBrain: true },
  { id: 'regente', color: '#d4d4d8' },
  { id: 'lider', color: '#f0a33a' },
  { id: 'programador', color: '#a1a1aa' },
  { id: 'revisor', color: '#9b8afb' },
  { id: 'testador', color: '#3fb27f' },
  { id: 'detetive', color: '#e5484d' },
  { id: 'git', color: '#d8689f' },
  { id: 'documentador', color: '#4f8cff' }
]

const BUILTIN_IDS = new Set(BUILTIN.map((r) => r.id))
const roleKey = (id: string, field: 'name' | 'instructions'): Key => `agentsetup.role.${id}.${field}` as Key

export const DEFAULT_ROLES: Role[] = BUILTIN.map((base) => {
  const role = { ...base, builtin: true } as Role
  for (const field of ['name', 'instructions'] as const) {
    Object.defineProperty(role, field, { enumerable: true, get: () => t(roleKey(base.id, field)) })
  }
  return role
})

// Papel pronto que a pessoa não editou: o nome e as instruções guardados são exatamente os
// padrões de algum idioma. Esses campos seguem o idioma atual; o que ela mudou fica como está.
function localizeRole(role: Role): Role {
  if (!BUILTIN_IDS.has(role.id)) return role
  const out = { ...role }
  for (const field of ['name', 'instructions'] as const) {
    const key = roleKey(role.id, field)
    const stored = role[field]
    if (LANGUAGES.some(({ id }) => translate(id, key) === stored)) out[field] = t(key)
  }
  return out
}

const file = (): string => join(app.getPath('userData'), 'roles.json')

let cache: Role[] | null = null

function readRoles(): Role[] {
  if (cache) return cache
  try {
    if (existsSync(file())) {
      const parsed = JSON.parse(readFileSync(file(), 'utf8').replace(/^﻿/, '')) as Role[]
      // Cores neon das versões antigas viram as sóbrias de agora
      if (Array.isArray(parsed)) return (cache = parsed.map((r) => ({ ...r, color: migrateColor(r.color) })))
    }
  } catch (err) {
    console.error('roles.json ilegível, usando os papéis padrão:', err)
  }
  return (cache = DEFAULT_ROLES)
}

// O arquivo guarda o texto como foi salvo; os papéis prontos não editados saem no idioma atual
export function loadRoles(): Role[] {
  return readRoles().map(localizeRole)
}

// Temporário próprio por gravação (duas gravações seguidas não disputam o mesmo arquivo)
let saveSeq = 0

export async function saveRoles(roles: Role[]): Promise<void> {
  cache = roles
  const tmp = `${file()}.${++saveSeq}.tmp`
  await writeFile(tmp, JSON.stringify(roles, null, 2), 'utf8')
  await rename(tmp, file())
}

export function findRole(id: string | undefined): Role | undefined {
  return id ? loadRoles().find((r) => r.id === id) : undefined
}
