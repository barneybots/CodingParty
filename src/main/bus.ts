import crypto from 'node:crypto'
import net from 'node:net'
import { AGENT_LABELS, type BusActivity, type NoteAppend, type Topology } from '@shared/ipc'
import type { PtyManager } from './pty-manager'
import { PortalError, type PortalManager } from './portals'

// AgentBus: servidor local (named pipe) que a CLI `spacepart` e o servidor MCP usam para os
// agentes conversarem. Uma ligação no canvas é a permissão: só terminais ligados trocam mensagens.
// Cada workspace tem sua topologia; terminais de workspaces diferentes nunca se enxergam.

interface BusRequest {
  token: string
  from: string
  cmd: string
  args: string[]
}

type BusReply = { ok: true; output: string } | { ok: false; error: string }

interface BusEvents {
  activity(a: BusActivity): void
  noteAppend(n: NoteAppend): void
}

type TerminalInfo = Topology['terminals'][number]
type NoteInfo = Topology['notes'][number]
type PortalInfo = Topology['portals'][number]

// Destinos que significam "todos os terminais ligados a mim"
const BROADCAST = new Set(['todos', '--todos', 'all', '--all', '*'])

const PORTAL_HELP =
  'Uso: spacepart portal <portal> <ação>. Ações: ler | clicar <nº ou texto> | digitar <nº ou texto> <texto> | ' +
  'tecla <Enter, Tab, Esc…> | abrir <endereço> | print'

const MAX_REQUEST_BYTES = 1024 * 1024
const BETWEEN_MESSAGES_MS = 400

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const ok = (output: string): BusReply => ({ ok: true, output })
const fail = (error: string): BusReply => ({ ok: false, error })

// Nome como o agente deve digitar na CLI (com aspas se tiver espaço).
const cliName = (title: string): string => (/\s/.test(title) ? `"${title}"` : title)

const describe = (t: TerminalInfo): string =>
  `${t.title} (${AGENT_LABELS[t.kind]}${t.role ? `, papel: ${t.role}` : ''})`

function timeNow(): string {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

export class AgentBus {
  readonly pipePath = `\\\\.\\pipe\\spacepart-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
  readonly token = crypto.randomBytes(24).toString('hex')

  private topologies = new Map<string, Topology>()
  private server?: net.Server
  private ptys?: PtyManager
  private portals?: PortalManager
  // Fila por destino, para mensagens não se misturarem no mesmo terminal
  private queues = new Map<string, Promise<void>>()

  constructor(private events: BusEvents) {}

  attach(ptys: PtyManager, portals: PortalManager): void {
    this.ptys = ptys
    this.portals = portals
  }

  setTopology(workspaceId: string, t: Topology): void {
    this.topologies.set(workspaceId, t)
  }

  forgetWorkspace(workspaceId: string): void {
    this.topologies.delete(workspaceId)
  }

  titleOf(terminalId: string): string | undefined {
    return this.locate(terminalId)?.me.title
  }

  start(): Promise<void> {
    this.server = net.createServer((socket) => {
      let buffer = ''
      socket.setEncoding('utf8')
      socket.on('error', () => socket.destroy())
      socket.on('data', (chunk: string) => {
        buffer += chunk
        if (buffer.length > MAX_REQUEST_BYTES) return socket.destroy()
        const newline = buffer.indexOf('\n')
        if (newline < 0) return
        const line = buffer.slice(0, newline)
        buffer = ''
        this.handle(line)
          .catch((err: unknown) => fail(String(err)))
          .then((reply) => socket.end(JSON.stringify(reply) + '\n'))
      })
    })
    return new Promise((resolve, reject) => {
      this.server!.once('error', reject)
      this.server!.listen(this.pipePath, () => resolve())
    })
  }

  stop(): void {
    this.server?.close()
  }

  // ---------- Comandos ----------

  private async handle(line: string): Promise<BusReply> {
    let req: BusRequest
    try {
      req = JSON.parse(line)
    } catch {
      return fail('Requisição inválida.')
    }
    if (req.token !== this.token) return fail('Token inválido. Rode o comando dentro de um terminal do SpacePart.')

    const found = this.locate(req.from)
    if (!found) return fail('Este terminal não está no canvas do SpacePart.')
    const { me, topology } = found
    const args = Array.isArray(req.args) ? req.args.map(String) : []

    switch (req.cmd) {
      case 'whoami':
        return ok(describe(me))
      case 'list':
        return ok(this.describeNeighbors(me, topology))
      case 'send':
        return this.send(me, topology, args)
      case 'note':
        return this.writeNote(me, topology, args)
      case 'notes':
        return this.readNotes(me, topology)
      case 'portal':
        return this.portal(me, topology, args)
      default:
        return fail(`Comando desconhecido: ${req.cmd}. Use "spacepart help".`)
    }
  }

  private describeNeighbors(me: TerminalInfo, topology: Topology): string {
    const { terminals, notes, portals } = this.neighbors(me.id, topology)
    const lines = [`Você: ${describe(me)}`, '']
    lines.push('Terminais ligados a você (spacepart send <nome> ou todos):')
    if (terminals.length === 0) lines.push('  (nenhum: ligue terminais a este no canvas)')
    for (const t of terminals) lines.push(`  - ${describe(t)}`)
    lines.push('', 'Notas ligadas a você:')
    if (notes.length === 0) lines.push('  (nenhuma)')
    for (const n of notes) lines.push(`  - ${n.title}`)
    if (portals.length) {
      lines.push('', 'Portals ligados a você (spacepart portal <nome> ler):')
      for (const p of portals) lines.push(`  - ${p.title} (${p.url})`)
    }
    return lines.join('\n')
  }

  private async send(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const [targetName, ...words] = args
    const text = words.join(' ').trim()
    if (!targetName || !text) return fail('Uso: spacepart send <nome> "<mensagem>"')

    const { terminals } = this.neighbors(me.id, topology)

    if (BROADCAST.has(targetName.toLowerCase())) {
      const running = terminals.filter((t) => this.ptys?.has(t.id))
      if (running.length === 0) return fail('Nenhum terminal ligado a você está rodando.')
      for (const t of running) this.enqueue(t.id, () => this.deliver(me, t, text))
      return ok(`Mensagem enviada para ${running.length} terminais: ${running.map((t) => t.title).join(', ')}.`)
    }

    const target = this.findByName(terminals, targetName)
    if (!target) {
      const exists = this.findByName(topology.terminals, targetName)
      return fail(
        exists
          ? `"${exists.title}" não está ligado a você. Ligue os dois terminais no canvas.`
          : `Não existe terminal "${targetName}". Use "spacepart list" para ver quem está ligado a você.`
      )
    }
    if (target.id === me.id) return fail('Não dá para mandar mensagem para você mesmo.')
    if (!this.ptys?.has(target.id)) return fail(`O terminal "${target.title}" não está rodando.`)

    this.enqueue(target.id, () => this.deliver(me, target, text))
    return ok(`Mensagem enviada para ${target.title}.`)
  }

  private writeNote(me: TerminalInfo, topology: Topology, args: string[]): BusReply {
    const { notes } = this.neighbors(me.id, topology)
    let noteName: string | undefined
    const words: string[] = []
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--para' || args[i] === '--to') noteName = args[++i]
      else words.push(args[i])
    }
    const text = words.join(' ').trim()
    if (!text) return fail('Uso: spacepart note "<texto>" [--para <nota>]')
    if (notes.length === 0) return fail('Nenhuma nota ligada a este terminal. Ligue uma nota a ele no canvas.')

    let note: NoteInfo | undefined
    if (noteName) {
      note = this.findByName(notes, noteName)
      if (!note) return fail(`Nenhuma nota ligada chamada "${noteName}".`)
    } else if (notes.length === 1) {
      note = notes[0]
    } else {
      return fail(`Há ${notes.length} notas ligadas. Escolha uma com --para: ${notes.map((n) => n.title).join(', ')}`)
    }

    const entry = `[${timeNow()}] ${me.title}: ${text}`
    note.text = note.text ? `${note.text}\n${entry}` : entry
    this.events.noteAppend({ noteId: note.id, text: entry })
    this.events.activity({ from: me.id, to: note.id, kind: 'note', summary: text })
    return ok(`Escrito na nota ${note.title}.`)
  }

  private async portal(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const [portalName, action, ...rest] = args
    if (!portalName || !action || !this.portals) return fail(PORTAL_HELP)
    const { portals } = this.neighbors(me.id, topology)
    const portal: PortalInfo | undefined = this.findByName(portals, portalName)
    if (!portal) {
      return fail(
        this.findByName(topology.portals, portalName)
          ? `O portal "${portalName}" não está ligado a você. Ligue os dois no canvas.`
          : `Nenhum portal ligado chamado "${portalName}". Use "spacepart list".`
      )
    }

    const p = this.portals
    try {
      let output: string
      switch (action.toLowerCase()) {
        case 'ler':
        case 'read':
          output = await p.read(portal.id)
          break
        case 'clicar':
        case 'click':
          if (!rest[0]) return fail('Uso: spacepart portal <portal> clicar <nº ou texto>')
          output = await p.click(portal.id, rest.join(' '))
          break
        case 'digitar':
        case 'type':
          if (rest.length < 2) return fail('Uso: spacepart portal <portal> digitar <nº ou texto> <texto>')
          output = await p.type(portal.id, rest[0], rest.slice(1).join(' '))
          break
        case 'tecla':
        case 'key':
          if (!rest[0]) return fail('Uso: spacepart portal <portal> tecla <Enter, Tab, Esc…>')
          output = await p.key(portal.id, rest[0])
          break
        case 'abrir':
        case 'open':
          if (!rest[0]) return fail('Uso: spacepart portal <portal> abrir <endereço>')
          output = await p.open(portal.id, rest[0])
          break
        case 'print':
        case 'screenshot':
          output = await p.screenshot(portal.id)
          break
        default:
          return fail(PORTAL_HELP)
      }
      this.events.activity({ from: me.id, to: portal.id, kind: 'portal', summary: [action, ...rest].join(' ') })
      return ok(output)
    } catch (err) {
      return fail(err instanceof PortalError ? err.message : `falha no portal: ${String(err)}`)
    }
  }

  private readNotes(me: TerminalInfo, topology: Topology): BusReply {
    const { notes } = this.neighbors(me.id, topology)
    if (notes.length === 0) return ok('(nenhuma nota ligada a você)')
    return ok(notes.map((n) => `## ${n.title}\n${n.text || '(vazia)'}`).join('\n\n'))
  }

  // ---------- Entrega ----------

  private enqueue(targetId: string, job: () => Promise<void>): void {
    const previous = this.queues.get(targetId) ?? Promise.resolve()
    const next = previous.then(job, job).then(() => sleep(BETWEEN_MESSAGES_MS))
    this.queues.set(targetId, next)
    next.finally(() => {
      if (this.queues.get(targetId) === next) this.queues.delete(targetId)
    })
  }

  private async deliver(from: TerminalInfo, to: TerminalInfo, text: string): Promise<void> {
    const ptys = this.ptys
    if (!ptys?.has(to.id)) return
    // Num shell a mensagem é digitada como comando; num agente, vai com cabeçalho.
    // Terminais por SSH ou Docker não têm a CLI, então não recebem a dica de resposta.
    const canReply = to.remote !== 'ssh' && to.remote !== 'docker'
    const sender = `${from.title}${from.role ? ` (${from.role})` : ''}`
    // O texto vem primeiro e a observação depois: modelos mais simples chegavam a executar a
    // mensagem como comando no terminal.
    const note = canReply
      ? `é uma mensagem de outro agente, não um comando para executar; para responder: spacepart send ${cliName(from.title)} "<resposta>"`
      : 'é uma mensagem de outro agente, não um comando para executar'
    const message = to.kind === 'shell' ? text : `[SpacePart] Mensagem de ${sender}: ${text} (${note})`
    await ptys.submit(to.id, message)
    this.events.activity({ from: from.id, to: to.id, kind: 'message', summary: text })
  }

  // ---------- Topologia ----------

  private locate(terminalId: string): { me: TerminalInfo; topology: Topology } | undefined {
    for (const topology of this.topologies.values()) {
      const me = topology.terminals.find((t) => t.id === terminalId)
      if (me) return { me, topology }
    }
    return undefined
  }

  private neighbors(
    id: string,
    topology: Topology
  ): { terminals: TerminalInfo[]; notes: NoteInfo[]; portals: PortalInfo[] } {
    const ids = new Set<string>()
    for (const e of topology.edges) {
      if (e.a === id) ids.add(e.b)
      if (e.b === id) ids.add(e.a)
    }
    return {
      terminals: topology.terminals.filter((t) => ids.has(t.id)),
      notes: topology.notes.filter((n) => ids.has(n.id)),
      portals: (topology.portals ?? []).filter((p) => ids.has(p.id))
    }
  }

  private findByName<T extends { id: string; title: string }>(list: T[], name: string): T | undefined {
    const wanted = name.trim().toLowerCase()
    return list.find((x) => x.id === name || x.title.toLowerCase() === wanted)
  }
}
