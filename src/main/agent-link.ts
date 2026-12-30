import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { Ask, AskAnswer, AskQuestion } from '@shared/work'
import { claudeChange, summary } from '../core/conversation'

// Os agentes falam com o app por aqui, num endereço que só existe neste computador: o texto
// enquanto escrevem, e as permissões e perguntas. O Claude Code usa os ganchos oficiais dele
// (tipo "http"), o OpenCode o nosso plugin. Cada agente só entra com o código dele.
// Sem resposta da pessoa, o app devolve vazio e o próprio agente continua perguntando no terminal:
// nada é aprovado sozinho.

type Json = Record<string, unknown>
const obj = (value: unknown): Json => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {})
const arr = (value: unknown): Json[] => (Array.isArray(value) ? value.map(obj) : [])
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

const LIVE_MS = 80
const MAX_BODY = 8 * 1024 * 1024

interface Pending {
  ask: Ask
  // O que devolver ao agente
  reply(answer: AskAnswer): unknown
  res: ServerResponse
}

export interface LinkDeps {
  tokenFor(id: string): string
  live(id: string, text: string): void
  asksChanged(asks: Ask[]): void
  // Começou a esperar a pessoa, ou ela respondeu
  waiting(id: string, waiting: boolean): void
}

export class AgentLink {
  private server?: Server
  private port = 0
  private pending = new Map<string, Pending>()
  private live = new Map<string, { key: string; text: string; timer?: ReturnType<typeof setTimeout> }>()

  constructor(private deps: LinkDeps) {}

  async start(): Promise<void> {
    const server = createServer((req, res) => void this.receive(req, res).catch((err) => {
      console.error('Aviso de agente ilegível:', err)
      if (!res.headersSent) this.end(res, {})
    }))
    // Uma permissão pode esperar a pessoa por muito tempo
    server.requestTimeout = 0
    server.timeout = 0
    this.server = server
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    this.port = (server.address() as { port: number }).port
  }

  stop(): void {
    for (const { res } of this.pending.values()) this.end(res, {})
    this.pending.clear()
    this.server?.closeAllConnections()
    this.server?.close()
  }

  urlFor = (id: string): string => `http://127.0.0.1:${this.port}/${encodeURIComponent(id)}`

  asks(): Ask[] {
    return [...this.pending.values()].map(({ ask }) => ask)
  }

  texts(): Record<string, string> {
    return Object.fromEntries([...this.live].map(([id, { text }]) => [id, text]))
  }

  // O agente voltou a trabalhar, terminou ou fechou: o que ele perguntava já foi resolvido no terminal
  settled(id: string, ended: boolean): void {
    for (const [askId, { ask, res }] of this.pending) {
      if (ask.agentId !== id || (!ended && Date.now() - ask.at < 1500)) continue
      this.pending.delete(askId)
      this.end(res, {})
      this.deps.asksChanged(this.asks())
    }
    if (!ended || !this.live.has(id)) return
    // A conversa gravada chega logo depois
    const last = this.live.get(id)
    setTimeout(() => this.live.get(id) === last && this.setLive(id, '', ''), 2500)
  }

  answer(askId: string, answer: AskAnswer): void {
    const entry = this.pending.get(askId)
    if (!entry) return
    this.pending.delete(askId)
    this.end(entry.res, entry.reply(answer))
    this.deps.asksChanged(this.asks())
    if (!this.asks().some((ask) => ask.agentId === entry.ask.agentId)) this.deps.waiting(entry.ask.agentId, false)
  }

  private end(res: ServerResponse, body: unknown): void {
    if (res.writableEnded) return
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body ?? {}))
  }

  private async receive(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const id = decodeURIComponent((req.url ?? '/').slice(1))
    if (req.method !== 'POST' || !id || req.headers['x-spacepart-token'] !== this.deps.tokenFor(id)) {
      res.writeHead(403)
      return void res.end()
    }
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += (chunk as Buffer).length
      if (size > MAX_BODY) return void req.destroy()
      chunks.push(chunk as Buffer)
    }
    const body = obj(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    // Um ajudante do agente fala com ele, não com a pessoa
    if (body.hook_event_name === 'MessageDisplay') {
      if (!body.agent_id) this.delta(id, str(body.message_id), str(body.delta), Number(body.index) === 0)
      return this.end(res, {})
    }
    if (body.hook_event_name === 'PermissionRequest') return this.wait(id, res, claudeAsk(id, body))
    if (body.opencode === 'text') {
      this.setLive(id, str(body.key), str(body.text))
      return this.end(res, {})
    }
    if (body.opencode === 'permission') return this.wait(id, res, openCodePermission(id, obj(body.data)))
    if (body.opencode === 'form') return this.wait(id, res, openCodeForm(id, obj(obj(body.data).form)))
    this.end(res, {})
  }

  private wait(id: string, res: ServerResponse, entry: Omit<Pending, 'res'>): void {
    this.pending.set(entry.ask.id, { ...entry, res })
    // Respondido no terminal, ou o agente fechou
    res.on('close', () => {
      if (this.pending.delete(entry.ask.id)) this.deps.asksChanged(this.asks())
    })
    this.deps.waiting(id, true)
    this.deps.asksChanged(this.asks())
  }

  private delta(id: string, key: string, delta: string, first: boolean): void {
    const now = this.live.get(id)
    this.setLive(id, key, (now?.key === key && !first ? now.text : '') + delta)
  }

  private setLive(id: string, key: string, text: string): void {
    const timer = this.live.get(id)?.timer
    const now = { key, text, timer }
    if (text) this.live.set(id, now)
    else this.live.delete(id)
    now.timer ??= setTimeout(() => {
      const last = this.live.get(id)
      if (last) last.timer = undefined
      this.deps.live(id, last?.text ?? '')
    }, LIVE_MS)
  }
}

// ---------- Claude Code ----------

const decide = (decision: Json): unknown => ({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } })

// "Bash(npm run build)", ou a pasta que passaria a ser liberada
function describeRules(updates: Json[]): string {
  return updates.flatMap((update) => update.type === 'addRules'
    ? arr(update.rules).map((rule) => (rule.ruleContent ? `${str(rule.toolName)}(${str(rule.ruleContent)})` : str(rule.toolName)))
    : update.type === 'addDirectories' ? (update.directories as unknown[]).map(String)
      : update.type === 'setMode' ? [str(update.mode)] : []).join(', ')
}

function claudeAsk(id: string, body: Json): Omit<Pending, 'res'> {
  const input = obj(body.tool_input)
  const tool = str(body.tool_name)
  const base = { id: randomUUID(), agentId: id, tool, at: Date.now() }
  if (tool === 'AskUserQuestion') {
    const questions = arr(input.questions).map((one): AskQuestion => ({
      key: str(one.question), title: str(one.header), text: str(one.question), many: one.multiSelect === true, open: true,
      options: arr(one.options).map((option) => ({ value: str(option.label), label: str(option.label), hint: str(option.description) }))
    }))
    return {
      ask: { ...base, kind: 'question', what: questions[0]?.text ?? '', questions },
      reply: ({ allow, answers = {}, reason }) => decide(allow
        ? { behavior: 'allow', updatedInput: { ...input, answers: Object.fromEntries(Object.entries(answers).map(([key, values]) => [key, values.join(', ')])) } }
        : { behavior: 'deny', message: reason || 'The user did not answer.' })
    }
  }
  if (tool === 'ExitPlanMode') {
    return {
      ask: { ...base, kind: 'plan', what: '', plan: str(input.plan) },
      reply: ({ allow, reason }) => decide(allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: reason || 'The user wants changes to the plan.' })
    }
  }
  // Nunca desliga todas as perguntas: só a regra ou o modo que ele sugeriu
  const offered = arr(body.permission_suggestions).filter((update) => update.type === 'addRules' || update.type === 'addDirectories' || (update.type === 'setMode' && update.mode === 'acceptEdits'))
  return {
    ask: { ...base, kind: 'permission', what: summary(input), why: str(input.description) || undefined, change: claudeChange(tool, input), always: describeRules(offered) || undefined },
    reply: ({ allow, always, reason }) => decide(allow
      ? { behavior: 'allow', ...(always && offered.length ? { updatedPermissions: offered } : {}) }
      : { behavior: 'deny', message: reason || 'The user denied this action.' })
  }
}

// ---------- OpenCode ----------

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [])

function openCodePermission(id: string, data: Json): Omit<Pending, 'res'> {
  const save = strings(data.save)
  return {
    ask: { id: randomUUID(), agentId: id, kind: 'permission', tool: str(data.action), what: strings(data.resources).join('\n'), always: save.join(', ') || undefined, at: Date.now() },
    reply: ({ allow, always }) => ({ decision: allow ? (always && save.length ? 'always' : 'once') : 'reject' })
  }
}

function openCodeForm(id: string, form: Json): Omit<Pending, 'res'> {
  const fields = arr(form.fields)
  return {
    ask: {
      id: randomUUID(), agentId: id, kind: 'question', tool: str(form.title), what: str(fields[0]?.description) || str(form.title), at: Date.now(),
      questions: fields.map((field): AskQuestion => ({
        key: str(field.key), title: str(field.title), text: str(field.description) || str(field.title), many: field.type === 'multiselect', open: field.custom === true || !arr(field.options).length,
        options: arr(field.options).map((option) => ({ value: str(option.value), label: str(option.label) || str(option.value), hint: str(option.description) }))
      }))
    },
    reply: ({ allow, answers = {} }) => allow
      ? { answer: Object.fromEntries(fields.map((field) => [str(field.key), field.type === 'multiselect' ? answers[str(field.key)] ?? [] : (answers[str(field.key)] ?? []).join(', ')])) }
      : { cancel: true }
  }
}
