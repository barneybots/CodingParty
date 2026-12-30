import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { AgentKind, ChatEntry, TerminalNodeData, WorkspaceFile, WorkspaceMeta } from '@shared/ipc'
import type { PastTalk, TalkHit, TalkInfo, TalkProject } from '@shared/work'
import { claudeLine, codexHeader, codexLine, openCodeFile, Script } from '../core/conversation'

// Todas as conversas de todos os projetos, para a barra lateral e a busca, e as que os agentes
// guardam sozinhos neste computador (para trazer uma conversa do Claude Code, por exemplo).

const HEAD_BYTES = 512 * 1024
const TOPIC = 90

export interface TalkSource {
  kind: AgentKind
  ref?: string
  // Arquivo da conversa (Claude Code e Codex)
  file?: string
}

const tidy = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > TOPIC ? `${line.slice(0, TOPIC - 1)}…` : line
}

function readHead(path: string): string {
  const file = openSync(path, 'r')
  try {
    const buffer = Buffer.alloc(Math.min(HEAD_BYTES, statSync(path).size))
    return buffer.subarray(0, readSync(file, buffer, 0, buffer.length, 0)).toString('utf8')
  } finally {
    closeSync(file)
  }
}

function entriesOf(kind: AgentKind, text: string): ChatEntry[] {
  const script = new Script()
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue
    try {
      ;(kind === 'codex' ? codexLine : claudeLine)(script, JSON.parse(line))
    } catch {
      // linha cortada no meio
    }
  }
  return script.entries
}

const firstAsk = (kind: AgentKind, path: string): string => entriesOf(kind, readHead(path)).find((entry) => entry.role === 'user')?.text ?? ''

// ---------- Banco do OpenCode ----------

let database: DatabaseSync | undefined
function openCode<T>(read: (db: DatabaseSync) => T, otherwise: T): T {
  if (!existsSync(openCodeFile())) return otherwise
  try {
    database ??= new DatabaseSync(openCodeFile(), { readOnly: true })
    return read(database)
  } catch {
    database = undefined
    return otherwise
  }
}

// ---------- Lista ----------

const folderOf = (file: WorkspaceFile): string => {
  const count = new Map<string, number>()
  for (const { type, data } of file.nodes) {
    const { cwd, host } = data as TerminalNodeData
    if (type === 'terminal' && cwd && (!host || host.type === 'local')) count.set(cwd, (count.get(cwd) ?? 0) + 1)
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? file.settings.lastCwd ?? ''
}

export interface TalksDeps {
  list(): WorkspaceMeta[]
  read(workspaceId: string): WorkspaceFile | null
  source(id: string, data: TerminalNodeData): TalkSource
}

export class Talks {
  // O primeiro pedido não muda: lido uma vez por conversa
  private topics = new Map<string, string>()

  constructor(private deps: TalksDeps) {}

  list(): TalkProject[] {
    return this.deps.list().flatMap((meta): TalkProject[] => {
      const file = this.deps.read(meta.id)
      if (!file) return []
      const talks = file.nodes.flatMap(({ id, type, data }): TalkInfo[] => (type === 'terminal' ? [this.info(id, data as TerminalNodeData)] : []))
      const folder = folderOf(file)
      if (!talks.length && !folder) return []
      return [{ id: meta.id, name: meta.name, folder, modified: meta.modified ?? 0, talks, ...(meta.floor ? { copy: true } : {}) }]
    })
  }

  private info(id: string, data: TerminalNodeData): TalkInfo {
    const source = this.deps.source(id, data)
    if (source.kind === 'opencode' && source.ref) {
      const row = openCode((db) => db.prepare('SELECT title, time_updated AS at FROM session WHERE id = ?').get(source.ref!) as { title: string; at: number } | undefined, undefined)
      return { id, data, topic: row?.title && !/^New session/i.test(row.title) ? tidy(row.title) : undefined, at: row?.at ?? 0 }
    }
    const { file } = source
    if (!file || !existsSync(file)) return { id, data, at: 0 }
    let topic = this.topics.get(file)
    if (!topic) {
      topic = tidy(firstAsk(source.kind, file))
      if (topic) this.topics.set(file, topic)
    }
    return { id, data, topic: topic || undefined, at: statSync(file).mtimeMs }
  }

  // Procura no que foi dito, da conversa mais recente para a mais antiga
  async search(text: string): Promise<TalkHit[]> {
    const wanted = fold(text)
    if (wanted.length < 3) return []
    const all = this.list().flatMap((project) => project.talks.map((talk) => ({ project, talk }))).sort((a, b) => b.talk.at - a.talk.at).slice(0, 80)
    const hits: TalkHit[] = []
    for (const { project, talk } of all) {
      const { kind, file } = this.deps.source(talk.id, talk.data)
      if (!file || !existsSync(file) || statSync(file).size > 40 * 1024 * 1024) continue
      const raw = await readFile(file, 'utf8')
      // Conferir o texto cru primeiro é bem mais rápido do que montar cada conversa
      if (!fold(raw).includes(wanted.split(' ')[0])) continue
      const found = entriesOf(kind, raw).findLast((entry) => entry.role !== 'tool' && fold(entry.text).includes(wanted))
      if (!found) continue
      const at = fold(found.text).indexOf(wanted)
      hits.push({ id: talk.id, workspaceId: project.id, text: tidy(found.text.slice(Math.max(0, at - 30))), at: found.at })
      if (hits.length >= 20) break
    }
    return hits
  }
}

const fold = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

// ---------- O que os agentes guardam ----------

const same = (a: string, b: string): boolean => a.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase() === b.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase()
const claudeProjects = (): string => join(process.env.CLAUDE_CONFIG_DIR || join(os.homedir(), '.claude'), 'projects')
const PAST = 300

interface Found extends PastTalk {
  size: number
}
const pastCache = new Map<string, Found>()

function claudePast(): PastTalk[] {
  const root = claudeProjects()
  if (!existsSync(root)) return []
  const files = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap((entry) =>
    readdirSync(join(root, entry.name)).filter((name) => name.endsWith('.jsonl')).map((name) => {
      const path = join(root, entry.name, name)
      const { mtimeMs, size } = statSync(path)
      return { path, ref: name.slice(0, -6), at: mtimeMs, size }
    }))
  return files.sort((a, b) => b.at - a.at).slice(0, PAST).flatMap(({ path, ref, at, size }) => {
    let known = pastCache.get(path)
    if (!known || known.size !== size) {
      const head = readHead(path)
      const folder = /"cwd":("(?:[^"\\]|\\.)*")/.exec(head)?.[1]
      const topic = tidy(entriesOf('claude', head).find((entry) => entry.role === 'user')?.text ?? '')
      known = { kind: 'claude', ref, folder: folder ? JSON.parse(folder) : '', topic, at, size }
      pastCache.set(path, known)
    }
    return known.topic && known.folder ? [{ ...known, at }] : []
  })
}

function codexPast(): PastTalk[] {
  const root = join(process.env.CODEX_HOME || join(os.homedir(), '.codex'), 'sessions')
  const days = (parent: string): string[] => (existsSync(parent) ? readdirSync(parent).sort().reverse() : [])
  const found: PastTalk[] = []
  for (const year of days(root)) for (const month of days(join(root, year))) for (const day of days(join(root, year, month))) for (const name of days(join(root, year, month, day))) {
    if (found.length >= 100) return found
    const path = join(root, year, month, day, name)
    if (!name.endsWith('.jsonl')) continue
    const { mtimeMs, size } = statSync(path)
    let known = pastCache.get(path)
    if (!known || known.size !== size) {
      const header = codexHeader(path)
      known = { kind: 'codex', ref: path, folder: header?.cwd ?? '', topic: header ? tidy(firstAsk('codex', path)) : '', at: mtimeMs, size }
      pastCache.set(path, known)
    }
    if (known.topic) found.push({ ...known, at: mtimeMs })
  }
  return found
}

const openCodePast = (): PastTalk[] => openCode((db) => (db.prepare('SELECT id, directory, title, time_updated AS at FROM session WHERE parent_id IS NULL ORDER BY time_updated DESC LIMIT 100').all() as { id: string; directory: string; title: string; at: number }[])
  .map(({ id, directory, title, at }): PastTalk => ({ kind: 'opencode', ref: id, folder: directory, topic: tidy(title), at })), [])

// Sem as que já estão no app
export function pastTalks(folder: string | undefined, taken: Set<string>): PastTalk[] {
  return [claudePast, codexPast, openCodePast].flatMap((read) => {
    try {
      return read()
    } catch (err) {
      console.error('Conversas guardadas ilegíveis:', err)
      return []
    }
  }).filter((talk) => !taken.has(talk.ref) && (!folder || same(talk.folder, folder))).sort((a, b) => b.at - a.at)
}
