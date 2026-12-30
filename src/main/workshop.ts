import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { open, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import type { AgentKind } from '@shared/ipc'
import type { Connection, ModelInfo, OpenedFile, RunOption } from '@shared/work'
import { git, run } from './git'

// Abrir e salvar arquivos, descobrir como ligar o projeto e ver as conexões de cada agente.

const MAX_FILE = 2 * 1024 * 1024

export async function readTextFile(path: string): Promise<OpenedFile> {
  const { size, mtimeMs } = await stat(path)
  const stamp = `${mtimeMs}-${size}`
  if (size > MAX_FILE) return { path, text: '', stamp, tooBig: true }
  const content = await readFile(path)
  return content.includes(0) ? { path, text: '', stamp, binary: true } : { path, text: content.toString('utf8'), stamp }
}

export const fileStamp = (path: string): Promise<string> => stat(path).then(({ size, mtimeMs }) => `${mtimeMs}-${size}`, () => '')

// null: o arquivo mudou desde que foi aberto
export async function writeTextFile(path: string, text: string, stamp: string): Promise<OpenedFile | null> {
  if ((await fileStamp(path)) !== stamp) return null
  const file = await open(path, 'r')
  const head = Buffer.alloc(64 * 1024)
  const { bytesRead } = await file.read(head, 0, head.length, 0)
  await file.close()
  // Mantém o fim de linha e a marca que o arquivo já tinha
  const before = head.subarray(0, bytesRead).toString('utf8')
  const lines = text.replace(/\r\n/g, '\n').replace(/^\uFEFF/, '')
  await writeFile(path, (before.startsWith('\uFEFF') ? '\uFEFF' : '') + (before.includes('\r\n') ? lines.replace(/\n/g, '\r\n') : lines), 'utf8')
  return readTextFile(path)
}

// ---------- Procurar arquivos ----------

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'target', '.next', '.venv', 'venv', '__pycache__', '.cache'])
const MAX_FILES = 20_000
let listed: { root: string; at: number; files: Promise<string[]> } | undefined

async function walk(root: string): Promise<string[]> {
  const files: string[] = []
  const folders = ['']
  while (folders.length && files.length < MAX_FILES) {
    const folder = folders.shift()!
    for (const entry of await readdir(join(root, folder), { withFileTypes: true }).catch(() => [])) {
      const path = folder ? `${folder}/${entry.name}` : entry.name
      if (entry.isFile()) files.push(path)
      else if (entry.isDirectory() && !SKIP.has(entry.name)) folders.push(path)
    }
  }
  return files
}

const plain = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

export async function findFiles(root: string, text: string): Promise<string[]> {
  if (!root) return []
  if (listed?.root !== root || Date.now() - listed.at > 15_000) {
    listed = { root, at: Date.now(), files: git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { timeout: 15_000 }).then((out) => out.split('\0').filter(Boolean), () => walk(root)) }
  }
  const words = plain(text).split(/[\s/\\]+/).filter(Boolean)
  const score = (path: string): number => (plain(path.slice(path.lastIndexOf('/') + 1)).startsWith(words[0]) ? 0 : 1000) + path.length
  return (await listed.files).filter((path) => words.every((word) => plain(path).includes(word))).sort((a, b) => score(a) - score(b)).slice(0, 30)
}

// ---------- Modelos ----------

const models = new Map<AgentKind, Promise<ModelInfo[]>>()

export function listModels(kind: AgentKind, program: string | null): Promise<ModelInfo[]> {
  const args = { codex: ['debug', 'models'], opencode: ['models'] }[kind as string]
  if (!args || !program) return Promise.resolve([])
  let known = models.get(kind)
  if (!known) {
    const script = /\.(cmd|bat)$/i.test(program)
    known = run(script ? process.env.ComSpec || 'cmd.exe' : program, script ? ['/d', '/c', program, ...args] : args, os.homedir(), { timeout: 20_000 }).then((out) => {
      if (kind !== 'codex') return out.split(/\r?\n/).map((line) => line.trim()).filter((line) => /^[\w.-]+\/\S+$/.test(line)).map((id) => ({ id, label: id }))
      const { models: list = [] } = JSON.parse(out.slice(out.indexOf('{'))) as { models?: { slug: string; display_name?: string; visibility?: string }[] }
      return list.filter((one) => one.visibility !== 'hide').map((one) => ({ id: one.slug, label: one.display_name || one.slug }))
    }).catch((err) => {
      console.error('Lista de modelos:', String(err).slice(0, 200))
      models.delete(kind)
      return []
    })
    models.set(kind, known)
  }
  return known
}

// ---------- Ligar o projeto ----------

export class RunCommands {
  private known: Record<string, string[]> = {}

  constructor(private file: string) {
    try {
      if (existsSync(file)) this.known = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      // ilegível: pergunta de novo
    }
  }

  options(folder: string): RunOption[] {
    const known = this.known[folder.toLowerCase()] ?? []
    const found: { id: string; command: string }[] = []
    const has = (name: string): boolean => existsSync(join(folder, name))
    try {
      const { scripts = {} } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }
      // Pelo .cmd: o PowerShell bloqueia o .ps1 de quem não mudou a segurança do Windows
      const tool = has('pnpm-lock.yaml') ? 'pnpm.cmd' : has('yarn.lock') ? 'yarn.cmd' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm.cmd'
      const order = ['dev', 'start', 'serve', 'preview']
      const names = [...order.filter((name) => scripts[name]), ...Object.keys(scripts).filter((name) => !order.includes(name) && !/^(pre|post)/.test(name))]
      for (const name of names.slice(0, 12)) found.push({ id: name, command: `${tool} run ${name}` })
    } catch {
      // não é um projeto do Node
    }
    if (has('Cargo.toml')) found.push({ id: 'cargo', command: 'cargo run' })
    if (has('manage.py')) found.push({ id: 'django', command: 'python manage.py runserver' })
    for (const name of ['main.py', 'app.py']) if (has(name)) found.push({ id: name, command: `python ${name}` })
    for (const command of known) if (!found.some((one) => one.command === command)) found.unshift({ id: command, command })
    return found.map((one) => ({ ...one, known: known.includes(one.command) }))
  }

  confirm(folder: string, command: string): void {
    const list = (this.known[folder.toLowerCase()] ??= [])
    if (list.includes(command)) return
    list.push(command)
    writeFileSync(this.file, JSON.stringify(this.known), 'utf8')
  }
}

// ---------- Conexões (MCP) e skills ----------

type Json = Record<string, unknown>
const obj = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {})
const json = (path: string): Json => {
  try {
    // Aceita comentários e vírgula sobrando (opencode.jsonc)
    const text = readFileSync(path, 'utf8')
    try {
      return obj(JSON.parse(text))
    } catch {
      return obj(JSON.parse(text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '$1').replace(/,(\s*[}\]])/g, '$1')))
    }
  } catch {
    return {}
  }
}
const describe = (server: Json): string => [server.url, server.command, ...(Array.isArray(server.args) ? server.args : [])].flat().filter(Boolean).join(' ').slice(0, 160)

export class Connections {
  // "claude:nome", por pasta. Vale só para os agentes abertos pelo app: a configuração dos
  // programas não é alterada
  private off: Record<string, string[]> = {}

  constructor(private file: string) {
    try {
      if (existsSync(file)) this.off = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      // ilegível: tudo ligado, como os programas usam
    }
  }

  offFor(folder: string, kind: AgentKind): string[] {
    return (this.off[folder.toLowerCase()] ?? []).filter((one) => one.startsWith(`${kind}:`)).map((one) => one.slice(kind.length + 1))
  }

  // Como o OpenCode descreve a conexão: desligar exige repetir a descrição inteira
  openCodeServers(folder: string): Json {
    const config = process.env.XDG_CONFIG_HOME || join(os.homedir(), '.config')
    return Object.assign({}, ...[join(config, 'opencode'), folder].flatMap((dir) => ['opencode.json', 'opencode.jsonc'].map((name) => {
      const mcp = obj(json(join(dir, name)).mcp)
      return 'servers' in mcp ? obj(mcp.servers) : mcp
    })))
  }

  list(folder: string): Connection[] {
    const found: Connection[] = []
    const add = (kind: AgentKind, servers: Json): void => {
      const off = this.offFor(folder, kind)
      for (const [name, server] of Object.entries(servers)) {
        if (name === 'spacepart' || found.some((one) => one.kind === kind && one.name === name)) continue
        found.push({ kind, name, detail: describe(obj(server)), on: !off.includes(name) })
      }
    }
    const claude = json(join(os.homedir(), '.claude.json'))
    const project = Object.entries(obj(claude.projects)).find(([path]) => path.replace(/\\/g, '/').toLowerCase() === folder.replace(/\\/g, '/').toLowerCase())?.[1]
    add('claude', obj(claude.mcpServers))
    add('claude', obj(obj(project).mcpServers))
    add('claude', obj(json(join(folder, '.mcp.json')).mcpServers))
    try {
      const toml = readFileSync(join(process.env.CODEX_HOME || join(os.homedir(), '.codex'), 'config.toml'), 'utf8')
      const servers: Json = {}
      for (const [, quoted, plain, body] of toml.matchAll(/^\[mcp_servers\.(?:"([^"]+)"|([\w-]+))\]\s*\n((?:(?!\[)[^\n]*\n?)*)/gm)) {
        servers[quoted ?? plain] = { url: /^url\s*=\s*"([^"]*)"/m.exec(body)?.[1], command: /^command\s*=\s*["']([^"']*)["']/m.exec(body)?.[1] }
      }
      add('codex', servers)
    } catch {
      // sem Codex
    }
    add('opencode', this.openCodeServers(folder))
    return found
  }

  set(folder: string, kind: AgentKind, name: string, on: boolean): void {
    const key = folder.toLowerCase()
    const rest = (this.off[key] ?? []).filter((one) => one !== `${kind}:${name}`)
    this.off[key] = on ? rest : [...rest, `${kind}:${name}`]
    writeFileSync(this.file, JSON.stringify(this.off), 'utf8')
  }
}
