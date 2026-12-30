import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { AgentKind, ChatChange, ChatEntry, ChatSnapshot, PlanStep } from '@shared/ipc'

// A conversa de um agente, como a interface mostra: o que foi pedido, as respostas, o que ele fez
// (com um resumo do resultado) e as mensagens do CodingParty. Sai do que o próprio agente grava:
// Claude Code e Codex num arquivo que só cresce (lê-se apenas o que chegou de novo), OpenCode num
// banco SQLite (aberto só para leitura). Pensamentos e registros internos ficam de fora.

const MAX_ENTRIES = 200
// Numa conversa antiga, começa por este tanto do fim
const MAX_BYTES = 4 * 1024 * 1024
const RESULT_PREVIEW = 600
const CHANGE_LINES = 60

// Textos que os agentes gravam como "do usuário" mas são avisos deles mesmos
const INTERNAL = /^<(local-command|command-|system-reminder|bash-|user-memory|environment_context|user_instructions|permissions|turn_aborted|subagent)|^# AGENTS\.md/
// Mensagens que o CodingParty entrega, e o texto que abre a primeira delas (português ou inglês)
const FROM_APP = /^\[(CodingParty|SpacePart)\]|^(Você está rodando dentro do|You are running inside) (CodingParty|SpacePart)/

type Row = Record<string, unknown>
const row = (value: unknown): Row => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {})
const list = (value: unknown): Row[] => (Array.isArray(value) ? value.map(row) : [])
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

export function summary(input: Row): string {
  for (const key of ['command', 'cmd', 'file_path', 'filePath', 'path', 'pattern', 'query', 'url', 'message', 'description', 'code']) {
    if (typeof input[key] === 'string') return input[key]
    if (Array.isArray(input[key])) return input[key].join(' ')
  }
  return JSON.stringify(input).slice(0, 200)
}

function resultText(content: unknown): string {
  const text = typeof content === 'string' ? content : list(content).map((part) => str(part.text)).filter(Boolean).join('\n')
  const clean = text.trim()
  return clean.length > RESULT_PREVIEW ? `${clean.slice(0, RESULT_PREVIEW)}…` : clean
}

const linesOf = (text: string): string[] => (text ? text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : [])

// O que uma edição tirou e pôs, sem as linhas iguais do começo e do fim
export function changeOf(before: string, after: string): ChatChange {
  let [a, b] = [linesOf(before), linesOf(after)]
  while (a.length && b.length && a[0] === b[0]) [a, b] = [a.slice(1), b.slice(1)]
  while (a.length && b.length && a.at(-1) === b.at(-1)) [a, b] = [a.slice(0, -1), b.slice(0, -1)]
  return { added: b.length, removed: a.length, lines: [...a.map((line) => `- ${line}`), ...b.map((line) => `+ ${line}`)].slice(0, CHANGE_LINES) }
}

export function changeOfPatch(patch: string): ChatChange {
  const lines = linesOf(patch).filter((line) => /^[-+]/.test(line) && !/^(---|\+\+\+)/.test(line))
  return {
    added: lines.filter((line) => line[0] === '+').length,
    removed: lines.filter((line) => line[0] === '-').length,
    lines: lines.slice(0, CHANGE_LINES).map((line) => `${line[0]} ${line.slice(1)}`)
  }
}

export function claudeChange(name: string, input: Row): ChatChange | undefined {
  if (name === 'Write') return changeOf('', str(input.content))
  if (name === 'Edit') return changeOf(str(input.old_string), str(input.new_string))
  if (name !== 'MultiEdit') return undefined
  const all = list(input.edits).map((edit) => changeOf(str(edit.old_string), str(edit.new_string)))
  return { added: all.reduce((n, c) => n + c.added, 0), removed: all.reduce((n, c) => n + c.removed, 0), lines: all.flatMap((c) => c.lines).slice(0, CHANGE_LINES) }
}

const stepState = (status: unknown): PlanStep['state'] => (status === 'completed' || status === 'done' ? 'done' : status === 'in_progress' ? 'doing' : 'todo')

// Monta as falas a partir das linhas de um agente
export class Script {
  entries: ChatEntry[] = []
  plan: PlanStep[] = []
  // Passos criados um a um: o número só vem na resposta
  private steps = new Map<string, PlanStep>()
  private tools = new Map<string, ChatEntry>()

  // As ferramentas de anotar passos: a lista inteira de uma vez, ou um passo por vez
  note(id: string, name: string, input: Row): void {
    const whole = list(input.todos ?? input.plan)
    if (whole.length) this.plan = whole.map((one) => ({ text: str(one.content) || str(one.step) || str(one.text), state: stepState(one.status) }))
    else if (name === 'TaskCreate') {
      if (this.plan.length && this.plan.every((step) => step.state === 'done')) this.plan = []
      const step: PlanStep = { text: str(input.subject), state: 'todo' }
      this.plan.push(step)
      this.steps.set(id, step)
    } else if (name === 'TaskUpdate') {
      const step = this.steps.get(`#${String(input.taskId)}`)
      if (!step) return
      if (input.status === 'deleted') this.plan = this.plan.filter((one) => one !== step)
      else if (input.status) step.state = stepState(input.status)
      if (str(input.subject)) step.text = str(input.subject)
    }
  }

  user(text: string, at: number): void {
    const clean = text.trim()
    if (clean && !INTERNAL.test(clean)) this.entries.push({ role: FROM_APP.test(clean) ? 'spacepart' : 'user', text: clean, at })
  }

  // Respostas seguidas viram uma fala só
  assistant(text: string, at: number): void {
    const clean = text.trim()
    if (!clean) return
    const last = this.entries.at(-1)
    if (last?.role === 'assistant') last.text += `\n\n${clean}`
    else this.entries.push({ role: 'assistant', text: clean, at })
  }

  tool(id: string, name: string, text: string, at: number, change?: ChatChange): ChatEntry {
    const entry: ChatEntry = { role: 'tool', tool: name.replace(/^mcp__spacepart__/, ''), text, at, ...(change ? { change } : {}) }
    this.entries.push(entry)
    if (id) this.tools.set(id, entry)
    return entry
  }

  result(id: string, content: unknown, error: boolean): void {
    const entry = this.tools.get(id)
    if (!entry) return
    this.tools.delete(id)
    entry.result = resultText(content)
    const step = this.steps.get(id)
    const number = step && /#(\d+)/.exec(entry.result)?.[1]
    if (number) this.steps.set(`#${number}`, step)
    if (error) entry.error = true
  }

  trim(): void {
    if (this.entries.length > MAX_ENTRIES * 2) this.entries = this.entries.slice(-MAX_ENTRIES)
  }
}

export function claudeLine(script: Script, line: Row): void {
  if ((line.type !== 'user' && line.type !== 'assistant') || line.isMeta || line.isSidechain || !line.message) return
  const at = Date.parse(str(line.timestamp)) || 0
  const { content } = row(line.message)
  const blocks = typeof content === 'string' ? [{ type: 'text', text: content } as Row] : list(content)
  for (const block of blocks) {
    if (block.type === 'text') line.type === 'user' ? script.user(str(block.text), at) : script.assistant(str(block.text), at)
    else if (block.type === 'tool_use') {
      const input = row(block.input)
      script.tool(str(block.id), str(block.name), summary(input), at, claudeChange(str(block.name), input))
      script.note(str(block.id), str(block.name), input)
    } else if (block.type === 'tool_result') script.result(str(block.tool_use_id), block.content, block.is_error === true)
  }
}

export function codexLine(script: Script, line: Row): void {
  if (line.type !== 'response_item') return
  const at = Date.parse(str(line.timestamp)) || 0
  const item = row(line.payload)
  if (item.type === 'message') {
    // Imagem anexada vem entre duas marcas de texto
    const text = list(item.content).map((part) => str(part.text)).filter((part) => !/^<\/?image\b/.test(part)).join('\n')
    if (item.role === 'user') script.user(text, at)
    else if (item.role === 'assistant') script.assistant(text, at)
  } else if (item.type === 'function_call' || item.type === 'custom_tool_call') {
    const raw = str(item.arguments) || str(item.input)
    let input: Row = {}
    try {
      input = row(JSON.parse(raw))
    } catch {
      // Texto livre: um patch ou um comando
    }
    const patch = raw.includes('*** Begin Patch') ? str(input.input) || str(input.patch) || raw : ''
    const files = [...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map((match) => match[1].trim())
    const text = files.length ? files.join(', ') : Object.keys(input).length ? summary(input) : raw.slice(0, 400)
    script.tool(str(item.call_id), files.length ? 'apply_patch' : str(item.name), text, at, files.length ? changeOfPatch(patch) : undefined)
    script.note(str(item.call_id), str(item.name), input)
  } else if (item.type === 'function_call_output' || item.type === 'custom_tool_call_output') script.result(str(item.call_id), item.output, false)
}

// Arquivo de linhas JSON que só cresce: guarda até onde já leu
class LineFile {
  private script = new Script()
  private offset = -1
  private rev = 0

  constructor(private path: string, private take: (script: Script, line: Row) => void) {}

  read(): ChatSnapshot {
    if (existsSync(this.path)) this.readNew()
    return { rev: `${this.path}:${this.rev}`, entries: this.script.entries.slice(-MAX_ENTRIES), plan: this.script.plan }
  }

  private readNew(): void {
    const file = openSync(this.path, 'r')
    try {
      const { size } = fstatSync(file)
      // Primeira leitura, ou o arquivo foi trocado por outro menor
      let skipFirst = false
      if (this.offset < 0 || size < this.offset) {
        this.script = new Script()
        this.offset = Math.max(0, size - MAX_BYTES)
        skipFirst = this.offset > 0
        this.rev++
      }
      if (size <= this.offset) return
      const buffer = Buffer.alloc(size - this.offset)
      const length = readSync(file, buffer, 0, buffer.length, this.offset)
      // A última linha pode estar pela metade: fica para a próxima leitura
      const end = buffer.subarray(0, length).lastIndexOf(10) + 1
      if (!end) return
      this.offset += end
      const lines = buffer.subarray(0, end).toString('utf8').split('\n')
      for (const line of skipFirst ? lines.slice(1) : lines) {
        if (!line.startsWith('{')) continue
        try {
          this.take(this.script, row(JSON.parse(line)))
        } catch {
          // linha que não deu para ler
        }
      }
      this.script.trim()
      this.rev++
    } finally {
      closeSync(file)
    }
  }
}

const parse = (data: unknown): Row => {
  try {
    return row(JSON.parse(String(data)))
  } catch {
    return {}
  }
}

// ---------- OpenCode ----------

export const openCodeFile = (): string => join(process.env.XDG_DATA_HOME || join(os.homedir(), '.local', 'share'), 'opencode', 'opencode.db')

class OpenCodeChat {
  private db?: DatabaseSync

  read(session: string, known: string | undefined): ChatSnapshot | null {
    const file = openCodeFile()
    if (!existsSync(file)) return { rev: '', entries: [] }
    try {
      this.db ??= new DatabaseSync(file, { readOnly: true })
      const stamp = (table: string): string => {
        const { n, at } = this.db!.prepare(`SELECT count(*) AS n, max(time_updated) AS at FROM ${table} WHERE session_id = ?`).get(session) as { n: number; at: number }
        return `${n}-${at}`
      }
      const rev = `${session}:${stamp('session_message')}:${stamp('session_part')}`
      if (rev === known) return null
      return { rev, ...this.build(session) }
    } catch (err) {
      // Banco trocado numa atualização do OpenCode: tenta abrir de novo na próxima
      this.db = undefined
      console.error('Conversa do OpenCode ilegível:', err)
      return { rev: '', entries: [] }
    }
  }

  private build(session: string): Omit<ChatSnapshot, 'rev'> {
    const messages = this.db!.prepare('SELECT id, type, time_created AS at, data FROM session_message WHERE session_id = ? ORDER BY seq DESC LIMIT ?').all(session, MAX_ENTRIES).reverse()
    const parts = this.db!.prepare('SELECT type, data, time_created AS at FROM session_part WHERE message_id = ? ORDER BY ordinal')
    const script = new Script()
    for (const message of messages as { id: string; type: string; at: number; data: string }[]) {
      if (message.type === 'user') script.user(str(parse(message.data).text), message.at)
      if (message.type !== 'assistant') continue
      for (const part of parts.all(message.id) as { type: string; data: string; at: number }[]) {
        const data = parse(part.data)
        if (part.type === 'text') script.assistant(str(data.text), part.at)
        if (part.type !== 'tool') continue
        const state = row(data.state)
        const input = row(state.input)
        const files = list(row(state.metadata).files)
        const change = files.length ? changeOfPatch(files.map((file) => str(file.patch)).join('\n')) : data.name === 'write' ? changeOf('', str(input.content)) : undefined
        script.tool(str(data.id), str(data.name), summary(input), part.at, change)
        script.note(str(data.id), str(data.name), input)
        if (state.status === 'completed' || state.status === 'error') script.result(str(data.id), state.content, state.status === 'error')
      }
    }
    return { entries: script.entries.slice(-MAX_ENTRIES), plan: script.plan }
  }
}

// ---------- Codex ----------

const codexSessionsDir = (): string => join(process.env.CODEX_HOME || join(os.homedir(), '.codex'), 'sessions')
const samePath = (a: string, b: string): boolean => a.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase() === b.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase()

// Primeira linha do arquivo: pasta e hora em que a conversa começou
export function codexHeader(path: string): { cwd: string; at: number } | undefined {
  const file = openSync(path, 'r')
  try {
    const buffer = Buffer.alloc(512 * 1024)
    const length = readSync(file, buffer, 0, buffer.length, 0)
    const text = buffer.subarray(0, length).toString('utf8')
    const end = text.indexOf('\n')
    const meta = row(parse(end < 0 ? text : text.slice(0, end)).payload)
    // Agente auxiliar do próprio Codex: não é a conversa da pessoa
    if (typeof meta.source !== 'string') return undefined
    return { cwd: str(meta.cwd), at: Date.parse(str(meta.timestamp)) || 0 }
  } finally {
    closeSync(file)
  }
}

// O Codex não diz qual arquivo é o dele: acha pela pasta e pela hora. Cada conversa pertence a um
// terminal só.
export function findCodexSession(cwd: string, startedAt: number, resumed: boolean, taken: Set<string>, dir = codexSessionsDir()): string | undefined {
  const found: { path: string; order: number }[] = []
  const days = (parent: string): string[] => (existsSync(parent) ? readdirSync(parent).sort().reverse() : [])
  let checked = 0
  for (const year of days(dir)) for (const month of days(join(dir, year))) for (const day of days(join(dir, year, month))) {
    // Uma conversa retomada pode ter começado dias atrás; uma nova, no máximo na virada do dia
    if (++checked > (resumed ? 30 : 2)) return pick()
    for (const name of readdirSync(join(dir, year, month, day))) {
      const path = join(dir, year, month, day, name)
      if (!name.endsWith('.jsonl') || taken.has(path)) continue
      const { mtimeMs } = statSync(path)
      if (mtimeMs < startedAt - 2000) continue
      const header = codexHeader(path)
      if (!header || !samePath(header.cwd, cwd) || (!resumed && header.at < startedAt - 2000)) continue
      found.push({ path, order: resumed ? -mtimeMs : header.at })
    }
  }
  return pick()

  function pick(): string | undefined {
    return found.sort((a, b) => a.order - b.order)[0]?.path
  }
}

// ---------- Leitor ----------

export const canReadChat = (kind: AgentKind): boolean => kind === 'claude' || kind === 'codex' || kind === 'opencode'

export class ConversationReader {
  private files = new Map<string, LineFile>()
  private openCode = new OpenCodeChat()

  // source: o arquivo da conversa (Claude Code, Codex) ou o id dela (OpenCode). null: nada mudou.
  read(kind: AgentKind, source: string, known?: string): ChatSnapshot | null {
    if (kind === 'opencode') return this.openCode.read(source, known)
    let file = this.files.get(source)
    if (!file) this.files.set(source, (file = new LineFile(source, kind === 'codex' ? codexLine : claudeLine)))
    const snapshot = file.read()
    return snapshot.rev === known ? null : snapshot
  }
}
