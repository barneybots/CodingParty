import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import os from 'node:os'
import { dirname, join, parse, relative } from 'node:path'
import type { AgentKind, SkillInfo } from '@shared/ipc'

// Skills e comandos dos agentes, lidos das pastas que cada um usa, para o "/" do Composer. Uma skill
// do próprio agente vai como /nome (no Codex, $nome); a de outro agente vai como um pedido para ler
// o SKILL.md e seguir as instruções (nada é copiado nem instalado). Ideia do Octo (MIT).

type Source = { dir: string; type: 'skill' | 'command' }

const home = os.homedir()
const MAX_FILE_BYTES = 256 * 1024
const MAX_PER_DIR = 300

// Pastas de cada agente: as do usuário e as do projeto (da pasta do agente até a raiz do repositório)
function sourcesFor(kind: AgentKind, projectDirs: string[]): Source[] {
  const user = (...p: string[]): string => join(home, ...p)
  const inProject = (...p: string[]): string[] => projectDirs.map((d) => join(d, ...p))
  const skills = (dirs: string[]): Source[] => dirs.map((dir) => ({ dir, type: 'skill' }))
  const commands = (dirs: string[]): Source[] => dirs.map((dir) => ({ dir, type: 'command' }))
  switch (kind) {
    case 'claude':
      return [
        ...skills([user('.claude', 'skills'), ...inProject('.claude', 'skills')]),
        ...commands([user('.claude', 'commands'), ...inProject('.claude', 'commands')])
      ]
    case 'codex':
      return skills([user('.codex', 'skills'), user('.agents', 'skills'), ...inProject('.agents', 'skills')])
    case 'opencode':
    case 'kilo': {
      const name = kind === 'kilo' ? 'kilo' : 'opencode'
      const cfg = join(process.env.XDG_CONFIG_HOME || user('.config'), name)
      return [
        ...skills([join(cfg, 'skill'), join(cfg, 'skills'), ...inProject(`.${name}`, 'skill'), ...inProject(`.${name}`, 'skills')]),
        ...commands([join(cfg, 'command'), join(cfg, 'commands'), ...inProject(`.${name}`, 'command'), ...inProject(`.${name}`, 'commands')])
      ]
    }
    case 'qwen':
      return [
        ...skills([user('.qwen', 'skills'), ...inProject('.qwen', 'skills'), ...inProject('.agents', 'skills')]),
        ...commands([user('.qwen', 'commands'), ...inProject('.qwen', 'commands')])
      ]
    case 'kimi':
      return skills([user('.kimi-code', 'skills'), ...inProject('.kimi-code', 'skills'), ...inProject('.agents', 'skills')])
    case 'pi':
      return skills([user('.pi', 'agent', 'skills'), user('.agents', 'skills'), ...inProject('.pi', 'skills'), ...inProject('.agents', 'skills')])
    case 'grok':
      return [
        ...skills([user('.grok', 'skills'), ...inProject('.grok', 'skills')]),
        ...commands([user('.grok', 'commands'), ...inProject('.grok', 'commands')])
      ]
    case 'agy':
      return skills([user('.gemini', 'antigravity-cli', 'skills'), ...inProject('.agents', 'skills')])
    default:
      return []
  }
}

// Pasta do agente e as de cima, até a raiz do repositório git (ou só a própria pasta)
function projectDirsOf(cwd: string): string[] {
  if (!cwd || !existsSync(cwd)) return []
  const dirs: string[] = []
  let dir = cwd
  for (let i = 0; i < 12; i++) {
    dirs.push(dir)
    if (existsSync(join(dir, '.git'))) return dirs
    const up = dirname(dir)
    if (up === dir) break
    dir = up
  }
  return [cwd]
}

// name e description do cabeçalho (--- ... ---) de um .md; sem cabeçalho, a primeira linha com texto
function frontmatter(text: string): { name?: string; description?: string } {
  const out: { name?: string; description?: string } = {}
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const kv = /^(name|description):\s*(.*)$/.exec(line)
      if (kv) out[kv[1] as 'name' | 'description'] = kv[2].trim().replace(/^["']|["']$/g, '')
    }
  } else {
    out.description = text.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#'))?.trim()
  }
  return out
}

function readSmall(file: string): string {
  try {
    return statSync(file).size > MAX_FILE_BYTES ? '' : readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

function scan(source: Source, owner: AgentKind): SkillInfo[] {
  if (!existsSync(source.dir)) return []
  const found: SkillInfo[] = []
  if (source.type === 'skill') {
    // <pasta>/<skill>/SKILL.md
    let entries: string[] = []
    try {
      entries = readdirSync(source.dir)
    } catch {
      return []
    }
    for (const entry of entries.slice(0, MAX_PER_DIR)) {
      const file = join(source.dir, entry, 'SKILL.md')
      if (!existsSync(file)) continue
      const meta = frontmatter(readSmall(file))
      found.push({ name: meta.name || entry, description: (meta.description ?? '').slice(0, 200), path: file, owner, type: 'skill' })
    }
    return found
  }
  // Comandos: qualquer .md, inclusive em subpastas (vira pasta/comando)
  const walk = (dir: string, depth: number): void => {
    if (depth > 3 || found.length >= MAX_PER_DIR) return
    let entries: string[] = []
    try {
      entries = readdirSync(dir)
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry)
      let isDir = false
      try {
        isDir = statSync(full).isDirectory()
      } catch {
        continue
      }
      if (isDir) walk(full, depth + 1)
      else if (entry.toLowerCase().endsWith('.md')) {
        const rel = relative(source.dir, full).replace(/\\/g, '/')
        const name = rel.slice(0, -parse(rel).ext.length)
        const meta = frontmatter(readSmall(full))
        found.push({ name, description: (meta.description ?? '').slice(0, 200), path: full, owner, type: 'command' })
      }
    }
  }
  walk(source.dir, 0)
  return found
}

// Skills de todos os agentes; as do agente de destino vêm primeiro e ganham num nome repetido
export function listSkills(target: AgentKind, cwd: string, kinds: AgentKind[]): SkillInfo[] {
  const projectDirs = projectDirsOf(cwd)
  const order = [target, ...kinds.filter((k) => k !== target)]
  const seen = new Set<string>()
  const list: SkillInfo[] = []
  for (const kind of order) {
    for (const source of sourcesFor(kind, projectDirs)) {
      for (const skill of scan(source, kind)) {
        const key = `${skill.name.toLowerCase()}|${skill.path.toLowerCase()}`
        if (seen.has(key)) continue
        seen.add(key)
        list.push(skill)
      }
    }
  }
  return list
}
