import crypto from 'node:crypto'
import net from 'node:net'
import { unseenCompletion } from '@shared/attention'
import { relative } from 'node:path'
import { hasActiveDeliveryReview, pendingDependencies, planTasks, taskExecution, validateExecutionPlan } from '@shared/execution-plan'
import { localeOf, t, tn, type Key } from '@shared/i18n'
import {
  AGENT_LABELS,
  AI_AGENTS,
  EXECUTION_REPORT_LABELS,
  TASK_ATTEMPT_LABELS,
  modelStyle,
  pendingGitDelivery,
  type ModelStyle,
  type BoardAction,
  type AttentionItem,
  type BoardNodeData,
  type BoardTask,
  type AgentKind,
  type AgentRequest,
  type AgentRequestResult,
  type BandRequest,
  type PtyStatusEvent,
  type BoardUpdate,
  type BusActivity,
  type DeliveryAction,
  type ExecutionIntegration,
  type ExecutionIntegrationAction,
  type GitDelivery,
  type TaskCheckout,
  type DeliveryDiff,
  type DeliveryTestResult,
  type ExecutionLocation,
  type ExecutionControlAction,
  type ExecutionPlanningRequest,
  type ExecutionPlanStep,
  type ExecutionRequest,
  type FlowStage,
  type GuardRequest,
  type NoteAppend,
  type Topology
} from '@shared/ipc'
import {
  boardAttention,
  createTask,
  describeBoard,
  describeTask,
  failStage,
  findStage,
  findTask,
  holderOf,
  isLastStage,
  lastNote,
  moveTask,
  nextStage,
  recordTaskEvent,
  stageIndex
} from './boards'
import { captureRevision, captureTaskRevision, combineRevisions, DeliveryTests, landIntegration, prepareIntegration, readDeliveryDiff, seedTaskCheckout } from './delivery-git'
import { appendLine, hasEntry } from '@shared/project'
import { messageOf } from '../core/engine'
import type { GeneratorManager } from './generators'
import type { PtyManager } from './pty-manager'
import { PortalError, type PortalManager } from './portals'

// AgentBus: servidor local (named pipe) que a CLI `spacepart` e o servidor MCP usam para os
// agentes conversarem. Quem alcança quem vem da equipe e dos acessos do projeto.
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
  // Só termina depois de a nota estar gravada
  noteAppend(n: NoteAppend): Promise<void>
  boardUpdate(u: BoardUpdate): void
  persistBoard?(u: BoardUpdate): void
  deliveryFolder?(workspaceId: string, terminalId: string): string | undefined
  bandRequest(r: BandRequest): Promise<void>
  // Projeto liberado sem a trava ("/all on" no modo tudo mesmo): ela não pergunta
  guardOff?(workspaceId: string): boolean
  // Um agente pediu outro agente (spacepart agente novo): quem criar responde em resolveAgentRequest
  agentRequest(r: AgentRequest): void
  guardRequest(r: GuardRequest): void
  guardResolved?(id: string): void
  attentionChanged?(): void
}

interface PlanningRequest {
  id: string
  workspaceId: string
  plannerId: string
  prompt: string
  members: ReadonlySet<string>
  accepting: boolean
  timer: ReturnType<typeof setTimeout>
  resolve(steps: ExecutionPlanStep[]): void
  reject(error: Error): void
}

type TerminalInfo = Topology['terminals'][number]
type NoteInfo = Topology['notes'][number]
type PortalInfo = Topology['portals'][number]
type BoardInfo = Topology['boards'][number]
type FileLink = NonNullable<Topology['files']>[number]
type GeneratorInfo = NonNullable<Topology['generators']>[number]

// Vizinhos de um terminal e o que cada ligação permite
interface Neighbors {
  terminals: TerminalInfo[]
  notes: NoteInfo[]
  portals: PortalInfo[]
  boards: BoardInfo[]
  files: FileLink[]
  generators: GeneratorInfo[]
  // Notas, portals, quadros e geradores que este terminal só pode ler
  readOnly: Set<string>
  // Terminais que mandam neste (ligação "comanda" na direção dele)
  commanders: Set<string>
  // Terminais em que este manda
  subordinates: Set<string>
}

// Destinos que significam "todos os terminais ligados a mim"
const BROADCAST = new Set(['todos', '--todos', 'all', '--all', '*'])

// Estilo do modelo de imagem no idioma atual
const STYLE_KEYS: Record<ModelStyle, Key> = {
  anime: 'bus.modelStyle.anime',
  realista: 'bus.modelStyle.realista',
  geral: 'bus.modelStyle.geral'
}
const styleLabel = (model: string): string => t(STYLE_KEYS[modelStyle(model)])

const MAX_REQUEST_BYTES = 1024 * 1024
const BETWEEN_MESSAGES_MS = 400
const PLANNING_TIMEOUT_MS = 150_000
const PLANNING_READ = new Set(['whoami', 'list', 'notes', 'tasks', 'tarefas', 'ler', 'read', 'progress'])
const GUARD_TIMEOUT_MS = 3 * 60 * 1000
// Agentes que outro agente pode criar
const LEADABLE_KINDS: AgentKind[] = AI_AGENTS
// Quanto a interface tem para criar o agente pedido
const AGENT_REQUEST_TIMEOUT_MS = 20000
// Agentes rodando que um mesmo líder pode ter criado
const MAX_STARTED_PER_LEADER = 8
// esperar: padrão e máximo, em segundos; parado há quanto tempo conta como "terminou"
const WAIT_DEFAULT_S = 600
const WAIT_MAX_S = 1800
const SETTLED_MS = 3000
const WAIT_POLL_MS = 1000
const SCREEN_LINES_DEFAULT = 40

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const ok = (output: string): BusReply => ({ ok: true, output })
const fail = (error: string): BusReply => ({ ok: false, error })

// Nome como o agente deve digitar na CLI (com aspas se tiver espaço).
const cliName = (title: string): string => (/\s/.test(title) ? `"${title}"` : title)

const describe = (term: TerminalInfo): string =>
  term.role
    ? t('bus.describeRole', { title: term.title, agent: AGENT_LABELS[term.kind], role: term.role })
    : t('bus.describe', { title: term.title, agent: AGENT_LABELS[term.kind] })

function timeNow(): string {
  return new Date().toLocaleTimeString(localeOf(), { hour: '2-digit', minute: '2-digit' })
}

export class AgentBus {
  readonly pipePath = `\\\\.\\pipe\\spacepart-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
  private readonly tokenSecret = crypto.randomBytes(32)

  private topologies = new Map<string, Topology>()
  private checkpoints = new WeakMap<BoardInfo, Pick<BoardNodeData, 'tasks' | 'nextId'>>()
  private server?: net.Server
  private stopped = false
  private readonly integratingRepos = new Set<string>()
  private readonly deliveryTests = new DeliveryTests()
  private readonly planning = new Map<string, PlanningRequest>()
  private readonly planningTurns = new Set<string>()
  private taskTimer?: ReturnType<typeof setInterval>
  private ptys?: PtyManager
  private portals?: PortalManager
  private generators?: GeneratorManager
  // Fila por destino, para mensagens não se misturarem no mesmo terminal
  private queues = new Map<string, Promise<void>>()
  // Quem já recebeu mensagem de quem: numa ligação "comanda", o comandado só responde
  // a quem já falou com ele
  private heardFrom = new Map<string, Set<string>>()
  // Pedidos da trava de segurança esperando a resposta da pessoa
  private guards = new Map<string, (allow: boolean) => void>()
  private guardAttention = new Map<string, AttentionItem>()
  // Pedidos de agente novo esperando a interface criar
  private agentRequests = new Map<string, (result: AgentRequestResult) => void>()
  // Agentes criados por cada líder
  private startedBy = new Map<string, Set<string>>()
  // Última mudança de estado de cada terminal e o motivo da última parada
  private statusAt = new Map<string, number>()
  private stopReason = new Map<string, PtyStatusEvent['reason']>()

  constructor(private events: BusEvents) {}

  tokenFor(terminalId: string): string {
    return crypto.createHmac('sha256', this.tokenSecret).update(terminalId).digest('hex')
  }

  attach(ptys: PtyManager, portals: PortalManager, generators: GeneratorManager): void {
    this.ptys = ptys
    this.portals = portals
    this.generators = generators
  }

  setTopology(workspaceId: string, topo: Topology): void {
    // As tarefas de um quadro mudam aqui (agentes e ações da interface passam pelo bus):
    // a cópia que chega da interface pode estar um passo atrás, então vale a daqui.
    const previous = this.topologies.get(workspaceId)
    const boards = (topo.boards ?? []).map((b) => {
      const known = previous?.boards.find((p) => p.id === b.id)
      if (!known) return b
      const locked = known.executionBoard || hasActiveDeliveryReview(known)
      return { ...b, tasks: known.tasks, nextId: Math.max(known.nextId, b.nextId),
        ...(locked ? { executionBoard: known.executionBoard, stages: known.stages } : {}) }
    })
    this.topologies.set(workspaceId, { ...topo, boards })
    for (const pending of this.planning.values()) {
      if (pending.workspaceId === workspaceId && !this.isPlanner(workspaceId, pending.plannerId)) {
        this.rejectPlan(pending, t('bus.plan.plannerGone'))
      }
    }
    for (const b of boards) {
      this.checkpoints.set(b, { tasks: structuredClone(b.tasks), nextId: b.nextId })
      // A interface mostra tarefas antigas (workspace reaberto): manda as daqui
      const sent = topo.boards?.find((x) => x.id === b.id)
      const restoreStages = Boolean(sent && sent.stages !== b.stages && JSON.stringify(sent.stages) !== JSON.stringify(b.stages))
      if (sent && (restoreStages || sent.nextId !== b.nextId || JSON.stringify(sent.tasks) !== JSON.stringify(b.tasks))) {
        this.events.boardUpdate({ workspaceId, boardId: b.id, data: b, restoreStages })
      }
      // Etapa apagada no editor de fluxo: as tarefas dela vão para a primeira
      const first = b.stages[0]
      const orphans = first ? b.tasks.filter((task) => !b.stages.some((s) => s.id === task.stage)) : []
      let changed = orphans.length > 0
      for (const task of orphans) {
        moveTask(b, task, first, 'CodingParty', t('bus.log.stageRemoved'))
        this.prepareAttempt(topo, b, task)
      }
      const existingBoard = previous?.boards.some((board) => board.id === b.id)
      for (const task of b.tasks) {
        const integration = task.execution?.integration
        if (!existingBoard && integration?.test?.state === 'running') {
          integration.test.state = 'interrupted'
          changed = true
        }
        const test = task.delivery?.test
        if (!existingBoard && test?.state === 'running') {
          test.state = 'interrupted'
          changed = true
        }
        const attempt = task.attempt
        if (!attempt) continue
        if (taskExecution(b, task)?.control?.state === 'cancelled') continue
        if (attempt.holder !== holderOf(b, task) || attempt.stage !== task.stage) {
          this.trackHandoff(b, task, holderOf(b, task))
          this.prepareAttempt(topo, b, task)
          changed = true
        } else if (!existingBoard && ['sending', 'sent', 'accepted'].includes(attempt.state)) {
          attempt.state = 'uncertain'
          changed = true
        }
      }
      if (changed) this.boardChanged(b)
    }
    this.events.attentionChanged?.()
  }

  forgetWorkspace(workspaceId: string): void {
    this.topologies.delete(workspaceId)
    for (const pending of this.planning.values()) {
      if (pending.workspaceId === workspaceId) this.rejectPlan(pending, t('bus.plan.workspaceClosed'))
    }
    this.events.attentionChanged?.()
  }

  terminalInWorkspace(workspaceId: string, terminalId: string): boolean {
    return Boolean(this.topologies.get(workspaceId)?.terminals.some((terminal) => terminal.id === terminalId))
  }

  topologyOf(workspaceId: string): Topology | undefined {
    return this.topologies.get(workspaceId)
  }

  markCompletionSeen(workspaceId: string, boardId: string, taskId: number, at: number): void {
    const { board, task } = this.boardTask(workspaceId, boardId, taskId)
    if (!Number.isFinite(at) || unseenCompletion(workspaceId, board, task) !== at) return
    task.completedAt ??= task.log.at(-1)?.at
    task.seenCompletionAt = at
    this.boardChanged(board)
  }

  attentionItems(): AttentionItem[] {
    const items = [...this.guardAttention.values()]
    const guarded = new Set(items.map((item) => item.nodeId))
    for (const [workspaceId, topology] of this.topologies) {
      for (const terminal of topology.terminals) {
        if (guarded.has(terminal.id) || this.stopReason.get(terminal.id) !== 'waiting') continue
        items.push({
          id: `${workspaceId}:${terminal.id}`, workspaceId, nodeId: terminal.id,
          kind: 'waiting', title: terminal.title, detail: t('bus.attention.waiting'),
          since: this.statusAt.get(terminal.id) ?? 0
        })
      }
      for (const board of topology.boards) items.push(...boardAttention(workspaceId, board.id, board))
    }
    return items
  }

  // Projeto em que está um item (agente, nota, quadro, página, gerador)
  projectOf(id: string): string | undefined {
    for (const workspaceId of this.topologies.keys()) if (this.nameOf(workspaceId, id) !== undefined) return workspaceId
    return undefined
  }

  nameOf(workspaceId: string, id: string): string | undefined {
    const items = this.topologies.get(workspaceId)
    return items && [items.terminals, items.notes, items.portals, items.boards, items.generators ?? []].flat().find((item) => item.id === id)?.title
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
      this.server!.listen(this.pipePath, () => {
        this.taskTimer = setInterval(() => this.pumpTasks(), 1000)
        resolve()
      })
    })
  }

  stop(): void {
    this.stopped = true
    this.deliveryTests.stop()
    for (const pending of this.planning.values()) this.rejectPlan(pending, t('bus.shuttingDown'))
    clearInterval(this.taskTimer)
    this.server?.close()
  }

  // ---------- Comandos ----------

  private async handle(line: string): Promise<BusReply> {
    if (this.stopped) return fail(t('bus.shuttingDown'))
    let req: BusRequest
    try {
      req = JSON.parse(line)
    } catch {
      return fail(t('bus.invalidRequest'))
    }
    if (typeof req.from !== 'string' || req.token !== this.tokenFor(req.from)) return fail(t('bus.invalidToken'))

    const found = this.locate(req.from)
    if (!found) return fail(t('bus.notOnCanvas'))
    const { me, topology } = found
    const args = Array.isArray(req.args) ? req.args.map(String) : []
    if (req.cmd === 'plano' || req.cmd === 'plan') return this.acceptPlan(me.id, args)
    const readsCard = (req.cmd === 'task' || req.cmd === 'tarefa') && ['ver', 'show'].includes(args[0]?.toLowerCase())
    if ((this.planning.get(me.id)?.accepting || this.planningTurns.has(me.id)) && !PLANNING_READ.has(req.cmd) && !readsCard) {
      return fail(t('bus.planningOnly'))
    }

    switch (req.cmd) {
      case 'whoami':
        return ok(describe(me))
      case 'list':
        return ok(await this.describeNeighbors(me, topology))
      case 'send':
        return this.send(me, topology, args)
      case 'note':
        return this.writeNote(me, topology, args)
      case 'notes':
        return this.readNotes(me, topology)
      case 'portal':
        return this.portal(me, topology, args)
      case 'progress':
        return this.executionProgress(me, topology, args[0])
      case 'tarefas':
      case 'tasks':
        return this.listTasks(me, topology, args)
      case 'tarefa':
      case 'task':
        return this.task(me, topology, args)
      case 'banda':
      case 'band':
        return this.band(me, topology, args)
      case 'guard':
        return this.guard(me, topology, args)
      case 'gerar':
      case 'generate':
        return this.generate(me, topology, args)
      case 'agente':
      case 'agent':
        return this.startAgent(me, topology, args)
      case 'ler':
      case 'read':
        return this.readAgent(me, topology, args)
      case 'esperar':
      case 'wait':
        return this.waitAgent(me, topology, args)
      case 'parar':
      case 'stop':
        return this.stopAgent(me, topology, args)
      default:
        return fail(t('bus.unknownCommand', { cmd: req.cmd }))
    }
  }

  private executionProgress(me: TerminalInfo, topology: Topology, name?: string): BusReply {
    const linked = this.neighbors(me.id, topology).boards
    const workspaceId = [...this.topologies].find(([, value]) => value === topology)?.[0]
    const boards = topology.boards.filter((board) => linked.includes(board) || board.tasks.some((task) =>
      holderOf(board, task) === me.id || (workspaceId && task.execution?.plannerId === me.id && this.isPlanner(workspaceId, me.id))))
    const target = name ? this.findByName(boards, name) : undefined
    if (name && !target) return fail(t('bus.progress.boardUnavailable'))
    const selected = target ? [target] : boards
    const known = new Set(linked.map((board) => board.id))
    const visible = selected.map((board) => {
      const observed = workspaceId && this.isPlanner(workspaceId, me.id)
        ? new Set(board.tasks.flatMap((task) => task.execution?.plannerId === me.id ? [task.execution.id] : [])) : new Set<string>()
      const tasks = board.tasks.filter((task) => known.has(board.id) || holderOf(board, task) === me.id ||
        observed.has(taskExecution(board, task)?.id ?? ''))
      const holderIds = new Set(tasks.flatMap((task) => [holderOf(board, task), task.lastHolder].filter(Boolean)))
      const agents = topology.terminals.filter((terminal) => holderIds.has(terminal.id))
      return {
        boardId: board.id, title: board.title,
        tasks: tasks.map((task) => ({
          id: task.id, title: task.title, stage: task.stage, holder: holderOf(board, task) ?? task.lastHolder,
          state: task.attempt?.state, blockedBy: pendingDependencies(board, task),
          control: taskExecution(board, task)?.control?.state,
          returned: task.returned?.reason, lastEvent: task.log.at(-1),
          delivery: task.delivery && { commit: task.delivery.commit, review: task.delivery.review?.decision, test: task.delivery.test?.state },
          integration: task.execution?.integration && {
            commit: task.execution.integration.commit, test: task.execution.integration.test?.state, landedAt: task.execution.integration.landedAt
          }
        })),
        delegation: agents.flatMap((terminal) => terminal.delegatedBy && holderIds.has(terminal.delegatedBy)
          ? [{ parent: terminal.delegatedBy, child: terminal.id }] : [])
      }
    })
    return ok(JSON.stringify(visible))
  }

  private async describeNeighbors(me: TerminalInfo, topology: Topology): Promise<string> {
    const { terminals, notes, portals, boards, files, generators, readOnly, commanders, subordinates } = this.neighbors(me.id, topology)
    const ro = (id: string): string => (readOnly.has(id) ? t('bus.list.readOnly') : '')
    const lines = [t('bus.list.you', { me: describe(me) }), '']
    lines.push(t('bus.list.terminals'))
    if (terminals.length === 0) lines.push(t('bus.list.noTerminals'))
    for (const term of terminals) {
      const how = commanders.has(term.id)
        ? t('bus.list.commandsYou')
        : subordinates.has(term.id)
          ? t('bus.list.youCommand')
          : ''
      lines.push(`  - ${describe(term)}${how}`)
    }
    lines.push('', t('bus.list.notes'))
    if (notes.length === 0) lines.push(t('bus.list.none'))
    for (const n of notes) lines.push(`  - ${n.title}${ro(n.id)}`)
    if (portals.length) {
      lines.push('', t('bus.list.portals'))
      for (const p of portals) lines.push(`  - ${p.title} (${p.url})${ro(p.id)}`)
    }
    if (files.length) {
      lines.push('', t('bus.list.files'))
      for (const f of files) lines.push(`  - ${f.title}: ${f.path}`)
    }
    if (generators.length) {
      lines.push('', t('bus.list.generators'))
      for (const g of generators) {
        const { width, height, checkpoint } = g.settings
        const last = g.images[0] ? t('bus.list.lastImage', { path: g.images[0] }) : ''
        lines.push(`  - ${g.title} (${checkpoint || t('bus.list.defaultComfyModel')}, ${width}×${height}${last})${ro(g.id)}`)
      }
      const models = (await this.generators?.models()) ?? []
      if (models.length) {
        lines.push('', t('bus.list.models'))
        for (const m of models) lines.push(`  - ${m} — ${styleLabel(m)}`)
      }
    }
    // Sem isto, o agente acha que não há nenhum e usa o de outro serviço
    const shut = (topology.generators ?? []).filter((g) => !generators.includes(g))
    if (!generators.length && shut.length) lines.push('', t('bus.list.generatorsShut', { names: shut.map((g) => g.title).join(', ') }))
    if (boards.length) {
      lines.push('', t('bus.list.boards'))
      for (const b of boards) lines.push(`  - ${b.title}: ${b.stages.map((s) => s.name).join(' → ')}${ro(b.id)}`)
    }
    return lines.join('\n')
  }

  // Numa ligação "comanda", quem é comandado só fala com o comandante para responder
  private mayStart(me: TerminalInfo, target: TerminalInfo, commanders: Set<string>): boolean {
    return !commanders.has(target.id) || Boolean(this.heardFrom.get(me.id)?.has(target.id))
  }

  private async send(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const [targetName, ...words] = args
    const text = words.join(' ').trim()
    if (!targetName || !text) return fail(t('bus.send.usage'))

    const { terminals, commanders } = this.neighbors(me.id, topology)
    const expiresAt = Date.now() + 7500

    if (BROADCAST.has(targetName.toLowerCase())) {
      const running = terminals.filter((term) => this.ptys?.has(term.id) && !this.planning.get(term.id)?.accepting && !this.planningTurns.has(term.id) && this.mayStart(me, term, commanders))
      if (running.length === 0) return fail(t('bus.send.noneRunning'))
      const delivered = await Promise.all(running.map((term) => this.enqueue(term.id, () => this.deliver(me, term, text, expiresAt), expiresAt)))
      const failed = running.filter((_, index) => !delivered[index])
      if (failed.length) return fail(t('bus.send.notDeliveredMany', { names: failed.map((item) => item.title).join(', ') }))
      return ok(t('bus.send.deliveredMany', { names: running.map((term) => term.title).join(', ') }))
    }

    const target = this.findByName(terminals, targetName)
    if (!target) {
      const exists = this.findByName(topology.terminals, targetName)
      return fail(
        exists
          ? t('bus.notLinkedTerminal', { name: exists.title })
          : t('bus.noSuchTerminal', { name: targetName })
      )
    }
    if (target.id === me.id) return fail(t('bus.send.self'))
    if (!this.mayStart(me, target, commanders)) {
      return fail(t('bus.send.commander', { name: target.title }))
    }
    if (!this.ptys?.has(target.id)) return fail(t('bus.send.notRunning', { name: target.title }))

    if (this.planning.get(target.id)?.accepting || this.planningTurns.has(target.id)) return fail(t('bus.send.planning'))
    const delivered = await this.enqueue(target.id, () => this.deliver(me, target, text, expiresAt), expiresAt)
    return delivered ? ok(t('bus.send.delivered', { name: target.title }))
      : fail(t('bus.send.notDelivered', { name: target.title }))
  }

  private async writeNote(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const { notes: linked, readOnly } = this.neighbors(me.id, topology)
    // Notas só de leitura não contam para escrever
    const notes = linked.filter((n) => !readOnly.has(n.id))
    if (notes.length === 0 && linked.length > 0) return fail(t('bus.note.readOnly'))
    let noteName: string | undefined
    const words: string[] = []
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--para' || args[i] === '--to') noteName = args[++i]
      else words.push(args[i])
    }
    const text = words.join(' ').trim()
    if (!text) return fail(t('bus.note.usage'))
    if (notes.length === 0) return fail(t('bus.note.none'))

    let note: NoteInfo | undefined
    if (noteName) {
      note = this.findByName(notes, noteName)
      if (!note) return fail(t('bus.note.notFound', { name: noteName }))
    } else if (notes.length === 1) {
      note = notes[0]
    } else {
      return fail(t('bus.note.pick', { n: notes.length, names: notes.map((n) => n.title).join(', ') }))
    }

    const entry = `[${timeNow()}] ${me.title}: ${text}`
    const workspaceId = [...this.topologies].find(([, item]) => item === topology)?.[0]
    if (!workspaceId) return fail(t('bus.workspaceNotFound'))
    try {
      await this.events.noteAppend({ workspaceId, noteId: note.id, text: entry })
    } catch (err) {
      console.error('Falha ao gravar a nota de um agente:', err)
      return fail(t('bus.notSaved', { error: messageOf(err) }))
    }
    // A lista pode ter sido trocada durante a gravação (e já trazer a entrada)
    const current = this.topologies.get(workspaceId)?.notes.find((item) => item.id === note.id)
    if (current && !hasEntry(current.text, entry)) current.text = appendLine(current.text, entry)
    this.events.activity({ from: me.id, to: note.id, kind: 'note', summary: text })
    return ok(t('bus.note.written', { name: note.title }))
  }

  private async portal(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const [portalName, action, ...rest] = args
    if (!portalName || !action || !this.portals) return fail(t('bus.portal.help'))
    const { portals, readOnly } = this.neighbors(me.id, topology)
    const portal: PortalInfo | undefined = this.findByName(portals, portalName)
    if (!portal) {
      return fail(
        this.findByName(topology.portals, portalName)
          ? t('bus.portal.notLinked', { name: portalName })
          : t('bus.portal.notFound', { name: portalName })
      )
    }
    if (readOnly.has(portal.id) && !['ler', 'read', 'print', 'screenshot'].includes(action.toLowerCase())) {
      return fail(t('bus.portal.readOnly', { name: portal.title }))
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
          if (!rest[0]) return fail(t('bus.portal.usageClick'))
          output = await p.click(portal.id, rest.join(' '))
          break
        case 'digitar':
        case 'type':
          if (rest.length < 2) return fail(t('bus.portal.usageType'))
          output = await p.type(portal.id, rest[0], rest.slice(1).join(' '))
          break
        case 'tecla':
        case 'key':
          if (!rest[0]) return fail(t('bus.portal.usageKey'))
          output = await p.key(portal.id, rest[0])
          break
        case 'abrir':
        case 'open':
          if (!rest[0]) return fail(t('bus.portal.usageOpen'))
          output = await p.open(portal.id, rest[0])
          break
        case 'print':
        case 'screenshot':
          output = await p.screenshot(portal.id)
          break
        default:
          return fail(t('bus.portal.help'))
      }
      this.events.activity({ from: me.id, to: portal.id, kind: 'portal', summary: [action, ...rest].join(' ') })
      return ok(output)
    } catch (err) {
      return fail(err instanceof PortalError ? err.message : t('bus.portal.failed', { error: String(err) }))
    }
  }

  private readNotes(me: TerminalInfo, topology: Topology): BusReply {
    const { notes } = this.neighbors(me.id, topology)
    if (notes.length === 0) return ok(t('bus.notes.none'))
    return ok(notes.map((n) => `## ${n.title}\n${n.text || t('bus.notes.empty')}`).join('\n\n'))
  }

  // ---------- Gerador de imagens ----------

  // Põe o pedido na fila do gerador e responde na hora; quando a imagem fica pronta (minutos,
  // dependendo da placa de vídeo), o caminho chega ao agente como uma mensagem [CodingParty].
  private async generate(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const USAGE = t('bus.gen.usage')
    const [name, ...rest] = args
    const prompt = this.withoutOptions(rest, ['--modelo', '--negativo', '--tamanho', '--seed', '--passos']).join(' ').trim()
    if (!name || !prompt || !this.generators) return fail(USAGE)
    const { generators, readOnly } = this.neighbors(me.id, topology)
    const gen = this.findByName(generators, name)
    if (!gen) {
      return fail(
        this.findByName(topology.generators ?? [], name)
          ? t('bus.gen.notLinked', { name })
          : t('bus.gen.notFound', { name })
      )
    }
    if (readOnly.has(gen.id)) return fail(t('bus.gen.readOnly', { name: gen.title }))

    const settings = { ...gen.settings, prompt }
    // Modelo pelo nome (ou um pedaço dele) ou pelo estilo: "anime" pega o primeiro modelo anime
    const wanted = this.option(rest, '--modelo')?.trim()
    if (wanted) {
      const models = await this.generators.models()
      const key = wanted.toLowerCase()
      const chosen =
        models.find((m) => m.toLowerCase() === key) ??
        models.find((m) => m.toLowerCase().includes(key)) ??
        models.find((m) => modelStyle(m) === (key === 'realistic' || key === 'foto' ? 'realista' : key))
      if (!chosen) {
        const list = models.map((m) => `${m} (${styleLabel(m)})`).join(', ')
        return fail(t('bus.gen.noModel', { model: wanted, list: list || t('bus.gen.noModels') }))
      }
      settings.checkpoint = chosen
    }
    const negative = this.option(rest, '--negativo')
    if (negative !== undefined) settings.negative = negative
    const size = this.option(rest, '--tamanho')
    if (size) {
      const m = /^(\d{3,4})\s*[x×]\s*(\d{3,4})$/i.exec(size)
      if (!m) return fail(t('bus.gen.sizeFormat'))
      const [w, h] = [Number(m[1]), Number(m[2])]
      if (w < 256 || h < 256 || w > 2048 || h > 2048) return fail(t('bus.gen.sizeRange'))
      // O ComfyUI trabalha em múltiplos de 8
      settings.width = Math.round(w / 8) * 8
      settings.height = Math.round(h / 8) * 8
    }
    const seed = this.option(rest, '--seed')
    if (seed !== undefined) {
      if (!/^\d+$/.test(seed)) return fail(t('bus.gen.seed'))
      settings.seed = Number(seed)
    }
    const steps = this.option(rest, '--passos')
    if (steps !== undefined) {
      if (!/^\d+$/.test(steps) || Number(steps) < 1 || Number(steps) > 100) return fail(t('bus.gen.steps'))
      settings.steps = Number(steps)
    }

    const workspaceId = [...this.topologies].find(([, item]) => item === topology)?.[0] ?? ''
    const run = { workspaceId, nodeId: gen.id, title: gen.title, settings, by: me.title, byId: me.id }
    const ahead = this.generators.run(run, (result) => {
      if (result.images?.length) {
        this.events.activity({ from: gen.id, to: me.id, kind: 'image', summary: t('bus.gen.imageReady'), image: result.images[0] })
      }
      this.enqueue(me.id, () => this.deliverImage(gen, me, prompt, result))
    })
    this.events.activity({ from: me.id, to: gen.id, kind: 'image', summary: prompt })
    const queue = ahead > 0 ? ' ' + tn('bus.gen.queue', ahead) : ''
    return ok(t('bus.gen.sent', {
      name: gen.title, model: settings.checkpoint || t('bus.gen.defaultModel'), width: settings.width, height: settings.height, queue
    }))
  }

  private async deliverImage(gen: GeneratorInfo, to: TerminalInfo, prompt: string, result: { images?: string[]; error?: string }): Promise<void> {
    const ptys = this.ptys
    if (!ptys?.has(to.id)) return
    const text = result.images?.length
      ? t('bus.gen.ready', { name: gen.title, images: result.images.join(' '), prompt: prompt.slice(0, 200) })
      : t('bus.gen.failed', { name: gen.title, error: result.error ?? t('bus.gen.unknownError') })
    await ptys.submitAgent(to.id, t('bus.gen.notice', { text }))
  }

  // ---------- Trava de segurança ----------

  private async guard(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    let ask: { category?: string; reason?: string; command?: string } = {}
    try {
      ask = JSON.parse(args[0] ?? '{}')
    } catch {
      return fail(t('bus.guard.invalid'))
    }
    const workspaceId = [...this.topologies].find(([, item]) => item === topology)?.[0] ?? ''
    if (this.events.guardOff?.(workspaceId)) return ok(t('bus.guard.allowed'))
    const id = crypto.randomBytes(6).toString('hex')
    const reason = ask.reason ?? t('bus.guard.defaultReason')
    let timer: ReturnType<typeof setTimeout> | undefined
    const answer = new Promise<boolean>((resolve) => {
      this.guards.set(id, resolve)
      // Sem resposta em 3 minutos: fica bloqueado
      timer = setTimeout(() => resolve(false), GUARD_TIMEOUT_MS)
    })
    this.guardAttention.set(id, {
      id, workspaceId, nodeId: me.id, kind: 'permission', title: me.title, detail: reason, since: Date.now()
    })
    this.events.attentionChanged?.()
    this.events.guardRequest({
      id,
      workspaceId,
      terminalId: me.id,
      title: me.title,
      category: (['admin', 'registro', 'apagar'].includes(ask.category ?? '') ? ask.category : 'admin') as GuardRequest['category'],
      reason,
      command: String(ask.command ?? '').slice(0, 2000)
    })
    const allowed = await answer
    clearTimeout(timer)
    this.guards.delete(id)
    this.guardAttention.delete(id)
    this.events.guardResolved?.(id)
    this.events.attentionChanged?.()
    return allowed ? ok(t('bus.guard.allowed')) : fail(t('bus.guard.denied'))
  }

  answerGuard(id: string, allow: boolean): void {
    this.guards.get(id)?.(allow)
  }

  // ---------- Banda ----------

  // Junta agentes ao seu alcance num painel só
  private async band(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const [title, ...names] = args
    if (!title || names.length < 2) return fail(t('bus.band.usage'))
    const { terminals } = this.neighbors(me.id, topology)
    const pool = [me, ...terminals]
    const members: TerminalInfo[] = []
    for (const name of names) {
      const found = this.findByName(pool, name)
      if (!found) return fail(t('bus.band.notLinked', { name }))
      if (!members.includes(found)) members.push(found)
    }
    if (members.length < 2) return fail(t('bus.band.twoAgents'))
    const workspaceId = [...this.topologies].find(([, item]) => item === topology)?.[0]
    if (!workspaceId) return fail(t('bus.workspaceNotFound'))
    try {
      await this.events.bandRequest({ workspaceId, title, members: members.map((m) => m.id) })
    } catch (err) {
      console.error('Falha ao criar a banda pedida por um agente:', err)
      return fail(t('bus.notSaved', { error: messageOf(err) }))
    }
    return ok(t('bus.band.created', { name: title, members: members.map((m) => m.title).join(', ') }))
  }

  // ---------- Quadro de tarefas ----------

  private listTasks(me: TerminalInfo, topology: Topology, args: string[]): BusReply {
    const { boards } = this.neighbors(me.id, topology)
    if (boards.length === 0) return fail(t('bus.tasks.none'))
    const wanted = this.option(args, '--quadro')
    const chosen = wanted ? boards.filter((b) => b.title.toLowerCase() === wanted.toLowerCase()) : boards
    if (chosen.length === 0) return fail(t('bus.tasks.boardNotFound', { name: wanted }))
    const titleOf = (tid: string): string | undefined => topology.terminals.find((term) => term.id === tid)?.title
    return ok(chosen.map((b) => describeBoard(b, titleOf)).join('\n\n'))
  }

  private async task(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const [action = '', ...rest] = args
    const titleOf = (tid: string): string | undefined => topology.terminals.find((term) => term.id === tid)?.title
    const { boards, readOnly } = this.neighbors(me.id, topology)
    const boardName = this.option(rest, '--quadro')
    const attemptId = this.option(rest, '--tentativa')
    const words = this.withoutOptions(rest, ['--quadro', '--detalhe', '--etapa', '--tentativa', '--commit', '--base'])
    const matchesBoard = (b: BoardInfo): boolean => !boardName || b.id === boardName || b.title.toLowerCase() === boardName.toLowerCase()
    const USAGE = t('bus.task.usage')

    // Quadro para criar: o pedido, ou o único ligado
    const pickBoard = (): BoardInfo | BusReply => {
      const usable = boards.filter((b) => !readOnly.has(b.id))
      if (boardName) {
        const b = boards.find(matchesBoard)
        if (!b) return fail(t('bus.tasks.boardNotFound', { name: boardName }))
        if (readOnly.has(b.id)) return fail(t('bus.task.boardReadOnly', { name: b.title }))
        return b
      }
      if (usable.length === 1) return usable[0]
      if (usable.length === 0) return fail(boards.length ? t('bus.task.boardsReadOnly') : t('bus.task.noBoards'))
      return fail(t('bus.task.pickBoard', { n: usable.length, names: usable.map((b) => b.title).join(', ') }))
    }

    // Tarefa pelo número: procura nos quadros ligados e também naqueles em que ela está com você
    const locateTask = (raw: string | undefined): { board: BoardInfo; task: BoardTask } | BusReply => {
      const n = Number(String(raw ?? '').replace('#', ''))
      if (!Number.isInteger(n) || n <= 0) return fail(USAGE)
      const pool = [...boards, ...(topology.boards ?? []).filter((b) => !boards.includes(b))]
      const found = pool
        .filter(matchesBoard)
        .map((board) => ({ board, task: findTask(board, n) }))
        .filter((x): x is { board: BoardInfo; task: BoardTask } => Boolean(x.task))
        .filter(({ board, task }) => boards.includes(board) || holderOf(board, task) === me.id)
      if (found.length === 0) return fail(t('bus.task.notFound', { n }))
      if (found.length > 1) return fail(t('bus.task.ambiguous', { n, names: found.map((f) => f.board.title).join(', ') }))
      return found[0]
    }
    // Mexer na tarefa: precisa do quadro ligado (sem ser só leitura) ou estar com a tarefa
    const checkAttempt = (board: BoardInfo, task: BoardTask, planning = false): BusReply | undefined => {
      if (taskExecution(board, task)?.control?.state === 'cancelled') return fail(t('bus.exec.cancelled'))
      if (task.execution?.mode === 'automatic') return fail(t('bus.task.automatic'))
      if (pendingGitDelivery(task)) return fail(t('bus.task.gitPending'))
      if (task.delivery?.review?.decision === 'rejected' && task.returned) return fail(t('bus.task.rejectedWaits'))
      if (pendingDependencies(board, task).length) return fail(t('bus.task.dependencies'))
      if (task.planStep && task.returned) return fail(t('bus.task.returnedWaits'))
      if (task.execution && !task.execution.startedAt) return fail(t('bus.task.draft'))
      if (isLastStage(board, task.stage)) return fail(t('bus.task.finalStage', { id: task.id }))
      const holder = holderOf(board, task)
      if (planning && !holder && task.createdBy === me.id && boards.includes(board) && !readOnly.has(board.id)) return
      if (holder !== me.id) return fail(t('bus.task.otherHolder', { id: task.id }))
      const attempt = task.attempt
      if (!attempt && !attemptId && !taskExecution(board, task)) return // cartão legado
      if (!attempt || attempt.id !== attemptId || attempt.stage !== task.stage || attempt.holder !== me.id) {
        return fail(t('bus.task.attemptChanged', { id: task.id }))
      }
      if (attempt.state === 'pending' || attempt.state === 'sending') {
        return fail(t('bus.task.attemptPending', { id: task.id }))
      }
    }
    const isReply = (x: unknown): x is BusReply => typeof x === 'object' && x !== null && 'ok' in x

    switch (action.toLowerCase()) {
      case 'nova':
      case 'new':
      case 'criar': {
        const title = words.join(' ').trim()
        if (!title) return fail(USAGE)
        const board = pickBoard()
        if (isReply(board)) return board
        if (board.executionBoard) return fail(t('bus.task.executionBoard'))
        const stageName = this.option(rest, '--etapa')
        const stage = stageName ? findStage(board, stageName) : undefined
        if (stageName && !stage) return fail(t('bus.task.noStage', { board: board.title, stage: stageName, stages: board.stages.map((s) => s.name).join(', ') }))
        const task = createTask(board, { title, detail: this.option(rest, '--detalhe'), stage, createdBy: me.id }, me.title)
        this.prepareAttempt(topology, board, task)
        this.boardChanged(board, me.id, t('bus.activity.created', { id: task.id, title }))
        const where = board.stages.find((s) => s.id === task.stage)!
        const holder = holderOf(board, task)
        return ok(holder
          ? t('bus.task.createdAssigned', { id: task.id, stage: where.name, name: titleOf(holder) ?? '?' })
          : t('bus.task.created', { id: task.id, stage: where.name }))
      }
      case 'assumir':
      case 'accept': {
        const found = locateTask(words[0])
        if (isReply(found)) return found
        const { board, task } = found
        const rejected = checkAttempt(board, task)
        if (rejected) return rejected
        if (!task.attempt) return fail(t('bus.task.noAttempt'))
        if (task.attempt.state !== 'accepted') {
          task.attempt.state = 'accepted'
          recordTaskEvent(task, me.title, t('bus.log.accepted'))
          this.boardChanged(board, me.id, t('bus.activity.accepted', { id: task.id }))
        }
        return ok(t('bus.task.accepted', { id: task.id }))
      }
      case 'pronta':
      case 'feita':
      case 'done': {
        const found = locateTask(words[0])
        if (isReply(found)) return found
        const { board, task } = found
        const rejected = checkAttempt(board, task)
        if (rejected) return rejected
        const summary = words.slice(1).join(' ').trim()
        const commit = this.option(rest, '--commit')
        const base = this.option(rest, '--base')
        if ((rest.includes('--commit') && !commit) || (rest.includes('--base') && !base)) {
          return fail(t('bus.task.hashMissing'))
        }
        if (commit) {
          const workspaceId = [...this.topologies].find(([, item]) => item === topology)?.[0]
          if (!workspaceId) return fail(t('bus.task.projectUnavailable'))
          try {
            await this.submitDelivery(workspaceId, board.id, task.id, {
              type: 'submit', terminalId: me.id, summary,
              commit, base
            }, me.title, true)
            return ok(t('bus.task.gitRegistered'))
          } catch (error) {
            return fail(error instanceof Error ? error.message : String(error))
          }
        }
        if (base || task.requiredDeliveryStage === task.stage) return fail(t('bus.task.commitRequired'))
        const next = nextStage(board, task)
        if (!next) return fail(t('bus.task.lastStage', { id: task.id, stage: board.stages.at(-1)?.name }))
        moveTask(board, task, next, me.title, summary || t('bus.log.done'))
        this.prepareAttempt(topology, board, task)
        this.boardChanged(board, me.id, summary ? t('bus.activity.doneSummary', { id: task.id, summary }) : t('bus.activity.done', { id: task.id }))
        this.notifyTaskFinished(topology, board, task)
        const holder = holderOf(board, task)
        return ok(holder
          ? t('bus.task.movedToHolder', { id: task.id, stage: next.name, name: titleOf(holder) ?? '?' })
          : t('bus.task.movedTo', { id: task.id, stage: next.name }))
      }
      case 'falhou':
      case 'falha':
      case 'fail': {
        const found = locateTask(words[0])
        if (isReply(found)) return found
        const { board, task } = found
        const rejected = checkAttempt(board, task)
        if (rejected) return rejected
        const reason = words.slice(1).join(' ').trim()
        if (!reason) return fail(t('bus.task.reasonMissing'))
        if (task.planStep) {
          delete task.attempt
          task.returned = { at: Date.now(), reason }
          recordTaskEvent(task, me.title, t('bus.log.returned', { reason }))
          this.boardChanged(board, me.id, t('bus.activity.returned', { id: task.id, reason }))
          return ok(t('bus.task.returned', { id: task.id }))
        }
        const back = failStage(board, task)
        moveTask(board, task, back, me.title, t('bus.log.returned', { reason }))
        task.returned = { at: Date.now(), reason }
        this.prepareAttempt(topology, board, task)
        this.boardChanged(board, me.id, t('bus.activity.failed', { id: task.id, reason }))
        return ok(t('bus.task.wentBack', { id: task.id, stage: back.name }))
      }
      case 'mover':
      case 'move': {
        const found = locateTask(words[0])
        if (isReply(found)) return found
        const { board, task } = found
        if (task.requiredDeliveryStage === task.stage) return fail(t('bus.task.reviewRequired'))
        if (holderOf(board, task)) return fail(t('bus.task.assignedMove'))
        const rejected = checkAttempt(board, task, true)
        if (rejected) return rejected
        const stage = findStage(board, words.slice(1).join(' '))
        if (!stage) return fail(t('bus.task.stages', { board: board.title, stages: board.stages.map((s) => s.name).join(', ') }))
        if (task.stage === stage.id) return ok(t('bus.task.alreadyIn', { id: task.id, stage: stage.name }))
        moveTask(board, task, stage, me.title)
        this.prepareAttempt(topology, board, task)
        this.boardChanged(board, me.id, `#${task.id} → ${stage.name}`)
        this.notifyTaskFinished(topology, board, task)
        return ok(t('bus.task.movedTo', { id: task.id, stage: stage.name }))
      }
      case 'passar':
      case 'assign': {
        const found = locateTask(words[0])
        if (isReply(found)) return found
        const { board, task } = found
        const rejected = checkAttempt(board, task, true)
        if (rejected) return rejected
        const target = this.findByName(topology.terminals, words.slice(1).join(' '))
        if (!target) return fail(t('bus.task.assignUsage'))
        if (holderOf(board, task) === target.id && task.attempt) return ok(t('bus.task.alreadyWith', { id: task.id, name: target.title }))
        const workspaceId = [...this.topologies].find(([, item]) => item === topology)?.[0]
        if (task.checkout && (!workspaceId || !this.usesTaskFolder(workspaceId, task, target.id))) {
          return fail(t('bus.task.folder'))
        }
        this.trackHandoff(board, task, target.id)
        task.assignee = target.id
        recordTaskEvent(task, me.title, t('bus.log.passedTo', { name: target.title }))
        this.prepareAttempt(topology, board, task)
        this.boardChanged(board, me.id, t('bus.activity.passed', { id: task.id, name: target.title }))
        return ok(t('bus.task.nowWith', { id: task.id, name: target.title }))
      }
      case 'ver':
      case 'show': {
        const found = locateTask(words[0])
        if (isReply(found)) return found
        return ok(describeTask(found.board, found.task, titleOf))
      }
      default:
        return fail(USAGE)
    }
  }

  private isPlanner(workspaceId: string, id: string): boolean {
    const terminal = this.topologies.get(workspaceId)?.terminals.find((item) => item.id === id)
    return Boolean(terminal && terminal.roleId === 'cerebro' && terminal.kind !== 'shell' && !terminal.remote)
  }

  requestExecutionPlan(workspaceId: string, request: ExecutionPlanningRequest): Promise<ExecutionPlanStep[]> {
    if (this.stopped || !request || typeof request.id !== 'string' || !/^[a-z0-9-]{12,64}$/i.test(request.id) ||
        !this.isPlanner(workspaceId, request.plannerId)) throw new Error(t('bus.plan.pickPlanner'))
    if (this.planning.has(request.plannerId) || [...this.planning.values()].some((item) => item.id === request.id)) {
      throw new Error(t('bus.plan.inProgress'))
    }
    const objective = this.executionText(request.objective, 140, 'bus.field.objective')
    const projectFolder = this.executionText(request.projectFolder, 2048, 'bus.field.projectFolder')
    const context = this.executionText(request.context, 6000, 'bus.field.context')
    const criteria = this.executionText(request.criteria, 2000, 'bus.field.criteria')
    if (!objective) throw new Error(t('bus.plan.objective'))
    if (!Array.isArray(request.members) || !request.members.length || request.members.length > 30) {
      throw new Error(t('bus.plan.score'))
    }
    const members = request.members.map((member) => {
      if (!member || typeof member.key !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(member.key)) {
        throw new Error(t('bus.plan.badKey'))
      }
      const title = this.executionText(member.title, 100, 'bus.field.agentName')
      if (!title) throw new Error(t('bus.plan.unnamed'))
      return { key: member.key, title, role: this.executionText(member.role, 100, 'bus.field.agentRole') }
    })
    const keys = new Set(members.map((member) => member.key))
    if (keys.size !== members.length) throw new Error(t('bus.plan.dupKeys'))
    const prompt = [
      t('bus.plan.prompt.intro'),
      t('bus.plan.prompt.split'),
      t('bus.plan.prompt.fields'),
      t('bus.plan.prompt.detail'),
      t('bus.plan.prompt.propose', { id: request.id }),
      t('bus.plan.prompt.briefing', { data: JSON.stringify({ objective, projectFolder, context, criteria, members }) })
    ].join('\n')
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const pending = this.planning.get(request.plannerId)
        if (pending?.id === request.id) this.rejectPlan(pending, t('bus.plan.timeout'))
      }, PLANNING_TIMEOUT_MS)
      timer.unref()
      this.planning.set(request.plannerId, { id: request.id, workspaceId, plannerId: request.plannerId,
        prompt, members: keys, accepting: false, timer, resolve, reject })
    })
  }

  cancelExecutionPlan(workspaceId: string, id: string): void {
    const pending = [...this.planning.values()].find((item) => item.workspaceId === workspaceId && item.id === id)
    if (pending) this.rejectPlan(pending, t('bus.plan.cancelled'))
  }

  private rejectPlan(pending: PlanningRequest, message: string): void {
    clearTimeout(pending.timer)
    this.planning.delete(pending.plannerId)
    pending.reject(new Error(message))
  }

  private acceptPlan(plannerId: string, [id, raw]: string[]): BusReply {
    const pending = this.planning.get(plannerId)
    if (!pending?.accepting || pending.id !== id || !this.isPlanner(pending.workspaceId, plannerId)) {
      return fail(t('bus.plan.noRequest'))
    }
    try {
      const steps = validateExecutionPlan(JSON.parse(raw ?? ''), pending.members)
      if (steps.some((step) => !step.criteria)) throw new Error(t('bus.plan.criteria'))
      clearTimeout(pending.timer)
      this.planning.delete(plannerId)
      pending.resolve(steps)
      return ok(t('bus.plan.sent'))
    } catch (error) {
      return fail(error instanceof Error ? error.message : t('bus.plan.invalid'))
    }
  }

  private async deliverPlan(pending: PlanningRequest): Promise<void> {
    if (this.planning.get(pending.plannerId) !== pending) return
    try {
      const sent = await this.ptys?.submitAgent(pending.plannerId, pending.prompt, () => {
        if (this.planning.get(pending.plannerId) !== pending || !this.isPlanner(pending.workspaceId, pending.plannerId)) return false
        pending.accepting = true
        this.planningTurns.add(pending.plannerId)
        return true
      })
      if (!sent && pending.accepting && this.planning.get(pending.plannerId) === pending) {
        this.rejectPlan(pending, t('bus.plan.interrupted'))
      }
    } catch {
      if (this.planning.get(pending.plannerId) === pending) this.rejectPlan(pending, t('bus.plan.sendFailed'))
    }
  }

  findExecution(workspaceId: string, executionId: string): ExecutionLocation | undefined {
    for (const board of this.topologies.get(workspaceId)?.boards ?? []) {
      const task = board.tasks.find((item) => item.execution?.id === executionId)
      if (!task) continue
      const terminalFolders = Object.fromEntries(planTasks(board, executionId).flatMap((item) =>
        item.checkout && item.assignee ? [[item.assignee, item.checkout.cwd]] : []))
      return { boardId: board.id, taskId: task.id, ...(Object.keys(terminalFolders).length ? { terminalFolders } : {}) }
    }
  }

  createExecution(workspaceId: string, boardId: string, request: ExecutionRequest, checkouts = new Map<string, TaskCheckout>()): ExecutionLocation {
    const topology = this.topologies.get(workspaceId)
    const board = topology?.boards.find((item) => item.id === boardId)
    if (!topology || !board) throw new Error(t('bus.exec.boardUnavailable'))
    if (!request || typeof request.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(request.id) ||
        !['direct', 'planned', 'automatic'].includes(request.mode) || typeof request.report !== 'string' ||
        !Object.hasOwn(EXECUTION_REPORT_LABELS, request.report)) {
      throw new Error(t('bus.exec.invalidConfig'))
    }

    const existing = this.findExecution(workspaceId, request.id)
    if (existing) return existing

    const title = this.executionText(request.title, 140, 'bus.field.objective')
    const detail = this.executionText(request.detail, 6000, 'bus.field.context')
    const criteria = this.executionText(request.criteria, 2000, 'bus.field.criteria')
    const stage = board.stages.find((item) => item.id === request.stage)
    if (!title) throw new Error(t('bus.exec.objective'))
    if (!stage || isLastStage(board, stage.id)) throw new Error(t('bus.exec.stage'))
    if (request.mode === 'automatic') {
      if (!board.executionBoard || board.stages.length !== 2 || board.tasks.length) {
        throw new Error(t('bus.exec.ownBoard'))
      }
      const name = this.executionText(request.plan?.name, 80, 'bus.field.scoreName')
      if (!name) throw new Error(t('bus.exec.score'))
      const assignees = new Set(topology.terminals.filter((agent) => this.canReceiveTask(agent)).map((agent) => agent.id))
      const steps = validateExecutionPlan(request.plan?.steps, assignees)
      const root = createTask(board, { title, detail, stage }, t('bus.you'))
      root.execution = { id: request.id, mode: request.mode, report: request.report, criteria, partitura: name, startedAt: Date.now(),
        ...(request.plannerId && this.isPlanner(workspaceId, request.plannerId) ? { plannerId: request.plannerId } : {}) }
      const ids = new Map(steps.map((step, index) => [step.key, board.nextId + index]))
      for (const step of steps) {
        const task = createTask(board, { title: step.title, detail: step.detail, stage }, t('bus.you'))
        task.assignee = step.assignee
        const checkout = checkouts.get(step.assignee)
        if (checkout) task.checkout = checkout
        if (step.requireGit) task.requiredDeliveryStage = stage.id
        task.planStep = { executionId: request.id, dependsOn: step.dependsOn.map((dependency) => ids.get(dependency)!),
          ...(step.criteria ? { criteria: step.criteria } : {}) }
      }
      this.boardChanged(board)
      return this.findExecution(workspaceId, request.id)!
    }
    if (board.executionBoard) throw new Error(t('bus.exec.flowBoard'))
    if (request.agentId !== undefined || request.mode === 'direct') this.executionAgent(topology, request.agentId)

    const task = createTask(board, { title, detail, stage }, t('bus.you'))
    task.assignee = request.agentId
    task.execution = { id: request.id, mode: request.mode, report: request.report, criteria }
    if (request.mode === 'direct') {
      task.execution.startedAt = Date.now()
      this.prepareAttempt(topology, board, task)
    }
    this.boardChanged(board)
    return { boardId, taskId: task.id }
  }

  startExecution(workspaceId: string, boardId: string, executionId: string): void {
    const topology = this.topologies.get(workspaceId)
    const board = topology?.boards.find((item) => item.id === boardId)
    const task = board?.tasks.find((item) => item.execution?.id === executionId)
    const execution = task?.execution
    if (!topology || !board || !task || !execution) throw new Error(t('bus.exec.unavailable'))
    if (execution.control?.state === 'cancelled') throw new Error(t('bus.exec.cancelled'))
    if (execution.startedAt) return
    if (stageIndex(board, task.stage) < 0 || isLastStage(board, task.stage)) throw new Error(t('bus.exec.moveToStart'))
    if (task.assignee && !topology.terminals.some((terminal) => terminal.id === task.assignee)) {
      throw new Error(t('bus.exec.holderLeft'))
    }
    execution.startedAt = Date.now()
    recordTaskEvent(task, t('bus.you'), t('bus.log.started'))
    this.prepareAttempt(topology, board, task)
    this.boardChanged(board)
  }

  executionControl(workspaceId: string, boardId: string, taskId: number, action: ExecutionControlAction): string[] {
    const { topology, board, task } = this.boardTask(workspaceId, boardId, taskId)
    const execution = taskExecution(board, task)
    if (!execution) throw new Error(t('bus.exec.unavailable'))
    if (execution.control?.state === 'cancelled') {
      if (action.type === 'cancel') return []
      throw new Error(t('bus.exec.cancelled'))
    }
    if (isLastStage(board, task.stage)) throw new Error(t('bus.exec.stageDone'))

    if (action.type === 'replace' || action.type === 'recover') {
      if (task.execution?.mode === 'automatic' || pendingGitDelivery(task)) throw new Error(t('bus.exec.cannotReplace'))
      if (action.stage !== task.stage || (task.attempt?.id ?? null) !== action.attemptId) {
        throw new Error(t('bus.exec.attemptChanged'))
      }
      const holder = holderOf(board, task)
      if (action.type === 'replace') {
        this.executionAgent(topology, action.terminalId)
        if (!this.usesTaskFolder(workspaceId, task, action.terminalId)) throw new Error(t('bus.exec.floorAgent'))
        if (holder === action.terminalId) return []
        this.trackHandoff(board, task, action.terminalId)
        task.assignee = action.terminalId
        delete task.returned
        const name = topology.terminals.find((agent) => agent.id === action.terminalId)!.title
        recordTaskEvent(task, t('bus.you'), t('bus.log.replaced', { name }))
      } else {
        if (task.attempt?.state !== 'uncertain') throw new Error(t('bus.exec.noRecovery'))
        this.executionAgent(topology, holder)
        recordTaskEvent(task, t('bus.you'), t('bus.log.recovered'))
      }
      this.prepareAttempt(topology, board, task)
      this.boardChanged(board)
      return !execution.control && task.attempt?.state === 'pending' && !this.ptys?.has(task.attempt.holder) ? [task.attempt.holder] : []
    }

    if (!task.execution) throw new Error(t('bus.exec.openCard'))
    if (action.type === 'cancel') {
      execution.control = { state: 'cancelled', at: Date.now() }
      recordTaskEvent(task, t('bus.you'), t('bus.log.cancelled'))
      this.boardChanged(board)
      return []
    }
    if (action.type !== 'pause' && action.type !== 'resume') throw new Error(t('bus.exec.invalidControl'))
    if (!execution.startedAt) throw new Error(t('bus.exec.startDraft'))
    if (action.type === 'pause') {
      if (execution.control?.state !== 'paused') {
        execution.control = { state: 'paused', at: Date.now() }
        recordTaskEvent(task, t('bus.you'), t('bus.log.paused'))
        this.boardChanged(board)
      }
      return []
    }
    if (execution.control?.state === 'paused') {
      delete execution.control
      recordTaskEvent(task, t('bus.you'), t('bus.log.resumed'))
      this.boardChanged(board)
    }
    const tasks = execution.mode === 'automatic' ? planTasks(board, execution.id) : [task]
    return [...new Set(tasks.flatMap((item) => item.attempt?.state === 'pending' && !this.ptys?.has(item.attempt.holder)
      ? [item.attempt.holder] : []))]
  }

  private trackHandoff(board: BoardInfo, task: BoardTask, target: string | undefined): void {
    const attempt = task.attempt
    if (task.handoff || !taskExecution(board, task) || !attempt || attempt.holder === target ||
        attempt.state === 'pending' || attempt.state === 'manual') return
    task.handoff = { previousHolder: attempt.holder }
  }

  private handoffReady(task: BoardTask): boolean {
    const previous = task.handoff?.previousHolder
    return !previous || previous === task.attempt?.holder || !this.ptys?.has(previous) || this.ptys.canDispatchTask(previous)
  }

  private executionText(value: unknown, limit: number, field: Key): string | undefined {
    if (value === undefined) return
    if (typeof value !== 'string' || value.length > limit) throw new Error(t('bus.field.review', { field: t(field) }))
    return value.trim() || undefined
  }

  private executionAgent(topology: Topology, id: string | undefined): void {
    const agent = topology.terminals.find((terminal) => terminal.id === id)
    if (!agent || !this.canReceiveTask(agent)) {
      throw new Error(t('bus.exec.pickAgent'))
    }
  }

  private canReceiveTask(agent: TerminalInfo): boolean {
    return agent.kind !== 'shell' && agent.remote !== 'ssh' && agent.remote !== 'docker'
  }

  // Ação feita na interface (arrastar, criar, passar, apagar): mesmas regras e mesma entrega
  applyBoardAction(workspaceId: string, boardId: string, action: BoardAction): void {
    const topology = this.topologies.get(workspaceId)
    const board = topology?.boards.find((b) => b.id === boardId)
    if (!topology || !board) return
    const who = t('bus.you')
    const task = 'taskId' in action ? findTask(board, action.taskId) : undefined
    if (task?.execution?.mode === 'automatic' || (task && (pendingGitDelivery(task) ||
        taskExecution(board, task)?.control?.state === 'cancelled'))) return
    if (task?.planStep && (isLastStage(board, task.stage) || action.type === 'remove')) return
    switch (action.type) {
      case 'create': {
        if (board.executionBoard) return
        const stage = action.stage ? board.stages.find((s) => s.id === action.stage) : undefined
        const created = createTask(board, { title: action.title, detail: action.detail, stage }, who)
        if (action.assignee && topology.terminals.some((term) => term.id === action.assignee)) created.assignee = action.assignee
        this.prepareAttempt(topology, board, created)
        this.boardChanged(board)
        this.notifyTaskFinished(topology, board, created)
        return
      }
      case 'move': {
        const stage = board.stages.find((s) => s.id === action.stage)
        if (!task || !stage || task.stage === stage.id) return
        if (task.requiredDeliveryStage === task.stage ||
            (task.delivery?.review?.decision === 'rejected' && task.returned) || pendingDependencies(board, task).length ||
            (task.execution && !task.execution.startedAt && isLastStage(board, stage.id))) return
        moveTask(board, task, stage, who)
        break
      }
      case 'return': {
        const reason = String(action.reason).trim().slice(0, 2000)
        if (!task || !reason || task.planStep || task.execution || isLastStage(board, task.stage)) return
        const back = failStage(board, task)
        const author = task.lastHolder
        moveTask(board, task, back, who, t('bus.log.returned', { reason }))
        if (!back.owner && topology.terminals.some((term) => term.id === author)) task.assignee = author
        task.returned = { at: Date.now(), reason }
        break
      }
      case 'assign':
        if (!task || !this.usesTaskFolder(workspaceId, task, action.terminalId ?? undefined)) return
        if ((task.assignee ?? null) === action.terminalId && task.attempt) return
        if (action.terminalId) task.assignee = action.terminalId
        else delete task.assignee
        this.trackHandoff(board, task, holderOf(board, task))
        task.log.push({ at: Date.now(), who, text: action.terminalId
          ? t('bus.log.passedTo', { name: topology.terminals.find((term) => term.id === action.terminalId)?.title ?? '?' })
          : t('bus.log.backToStage') })
        break
      case 'require-git':
        if (!task || isLastStage(board, task.stage)) return
        if (task.checkout) return
        if (action.required) task.requiredDeliveryStage = task.stage
        else delete task.requiredDeliveryStage
        this.boardChanged(board)
        return
      case 'retry': {
        const rejectedDelivery = task?.delivery?.review?.decision === 'rejected' && task.returned
        if (!task || (!(task.planStep && task.returned) && !rejectedDelivery &&
            (!task.attempt || !['sent', 'uncertain'].includes(task.attempt.state)))) return
        if (task.planStep || rejectedDelivery) delete task.returned
        recordTaskEvent(task, who, t('bus.log.retry'))
        break
      }
      case 'remove':
        board.tasks = board.tasks.filter((t) => t.id !== action.taskId)
        this.boardChanged(board)
        return
    }
    if (task) this.prepareAttempt(topology, board, task)
    this.boardChanged(board)
    if (task) this.notifyTaskFinished(topology, board, task)
  }

  private boardTask(workspaceId: string, boardId: string, taskId: number): { topology: Topology; board: BoardInfo; task: BoardTask } {
    const topology = this.topologies.get(workspaceId)
    const board = topology?.boards.find((item) => item.id === boardId)
    const task = board && findTask(board, taskId)
    if (!topology || !board || !task) throw new Error(t('bus.exec.taskUnavailable'))
    return { topology, board, task }
  }

  private async submitDelivery(workspaceId: string, boardId: string, taskId: number,
    action: Extract<DeliveryAction, { type: 'submit' }>, author: string, fromAgent = false): Promise<void> {
    const { topology, board, task } = this.boardTask(workspaceId, boardId, taskId)
    if (taskExecution(board, task)?.control?.state === 'cancelled' || !nextStage(board, task) || task.execution?.mode === 'automatic' || (task.execution && !task.execution.startedAt) ||
        pendingDependencies(board, task).length || pendingGitDelivery(task) ||
        (task.delivery?.review?.decision === 'rejected' && task.returned)) {
      throw new Error(t('bus.delivery.notReady'))
    }
    const terminal = topology.terminals.find((item) => item.id === action.terminalId)
    const folder = terminal && !terminal.remote && this.events.deliveryFolder?.(workspaceId, terminal.id)
    if (!folder) throw new Error(t('bus.delivery.localTerminal'))
    const summary = this.executionText(action.summary, 2000, 'bus.field.summary') ?? ''
    const { stage, attempt, delivery } = task
    const holder = holderOf(board, task)
    if (fromAgent && holder !== action.terminalId) throw new Error(t('bus.delivery.otherHolder'))
    const commit = this.executionText(action.commit, 64, 'bus.field.commit')
    const base = this.executionText(action.base, 64, 'bus.field.base')
    if (!this.usesTaskFolder(workspaceId, task, action.terminalId)) throw new Error(t('bus.delivery.floorTerminal'))
    const revision = task.checkout ? await captureTaskRevision(task.checkout, commit, base) : await captureRevision(folder, commit, base)
    const live = this.boardTask(workspaceId, boardId, taskId)
    if (this.stopped || live.task !== task || task.stage !== stage || task.attempt?.id !== attempt?.id ||
        task.delivery !== delivery || holderOf(live.board, task) !== holder || taskExecution(live.board, task)?.control?.state === 'cancelled' ||
        this.events.deliveryFolder?.(workspaceId, action.terminalId) !== folder) {
      throw new Error(t('bus.delivery.changed'))
    }
    task.delivery = { id: crypto.randomUUID(), stage, author, at: Date.now(), summary, ...revision }
    delete task.attempt
    delete task.returned
    recordTaskEvent(task, author, t('bus.log.gitDelivery', { commit: revision.commit }))
    this.boardChanged(live.board)
  }


  async executionIntegration(workspaceId: string, boardId: string, taskId: number, action: ExecutionIntegrationAction): Promise<void> {
    const snapshot = () => {
      const { board, task } = this.boardTask(workspaceId, boardId, taskId)
      const execution = task.execution
      if (execution?.mode !== 'automatic' || execution.control?.state === 'cancelled' || !isLastStage(board, task.stage)) {
        throw new Error(t('bus.integ.finishFirst'))
      }
      const steps = planTasks(board, execution.id).filter((item) => item.checkout?.workspaceId === workspaceId)
      const repo = steps[0]?.checkout?.repo
      const receipts = steps.map((item) => item.delivery).filter((item): item is GitDelivery =>
        item?.review?.decision === 'approved' && item.repo === repo && Boolean(item.branch))
      if (!repo || !receipts.length || steps.some((item) => item.requiredDeliveryStage && !receipts.includes(item.delivery!))) {
        throw new Error(t('bus.integ.needsApproved'))
      }
      return { board, task, execution, repo, receipts }
    }
    const { execution, repo, receipts } = snapshot()
    const candidate = execution.integration
    if (candidate?.landedAt) return
    if (this.integratingRepos.has(repo)) throw new Error(t('bus.integ.busy'))
    this.integratingRepos.add(repo)
    const current = (expected?: ExecutionIntegration) => {
      const live = snapshot()
      if (this.stopped || live.execution.id !== execution.id || live.execution.integration !== expected ||
          live.receipts.some((receipt, index) => receipt.id !== receipts[index]?.id) || live.receipts.length !== receipts.length) {
        throw new Error(t('bus.integ.changed'))
      }
      return live
    }
    try {
      if (action.type === 'prepare') {
        const prepared = await prepareIntegration(repo, receipts, candidate)
        const live = current(candidate)
        if (candidate === prepared) return
        live.execution.integration = prepared
        recordTaskEvent(live.task, 'CodingParty', t('bus.log.prepared', { commit: prepared.commit }))
        this.boardChanged(live.board)
        return
      }
      if (!candidate || candidate.commit !== action.commit ||
          candidate.deliveries.length !== receipts.length || candidate.deliveries.some((id, index) => id !== receipts[index].id)) {
        throw new Error(t('bus.integ.prepareFirst'))
      }
      if (action.type === 'test') {
        const command = this.executionText(action.command, 2000, 'bus.field.testCommand')
        if (!command || (candidate.configuredTestCommand && command !== candidate.configuredTestCommand)) {
          throw new Error(t('bus.integ.confirmCommand'))
        }
        const live = current(candidate)
        const runId = crypto.randomUUID()
        candidate.testCommand = command
        candidate.test = { runId, state: 'running', at: Date.now() }
        this.boardChanged(live.board)
        const result = await this.deliveryTests.run(candidate).catch((error) => ({
          state: 'fail' as const, exitCode: null, output: error instanceof Error ? error.message : String(error)
        }))
        const finished = current(candidate)
        candidate.test = { ...result, runId, at: Date.now() }
        recordTaskEvent(finished.task, 'CodingParty', t(result.state === 'pass' ? 'bus.log.integTestPassed' : 'bus.log.integTestFailed'))
        try {
          this.boardChanged(finished.board)
        } catch (error) {
          const saved = findTask(finished.board, taskId)?.execution?.integration
          if (saved?.test?.runId === runId) {
            saved.test.state = 'interrupted'
            this.events.boardUpdate({ workspaceId, boardId, data: finished.board })
          }
          throw error
        }
        return
      }
      if (action.type !== 'land' || candidate.test?.state !== 'pass') throw new Error(t('bus.integ.testFirst'))
      await landIntegration(candidate, () => { current(candidate) })
      const live = current(candidate)
      candidate.landedAt = Date.now()
      recordTaskEvent(live.task, 'CodingParty', t('bus.log.landed', { commit: candidate.commit, branch: candidate.branch }))
      this.boardChanged(live.board)
    } finally {
      this.integratingRepos.delete(repo)
    }
  }

  private async prepareTaskFolder(workspaceId: string, boardId: string, taskId: number, attemptId: string): Promise<void> {
    const current = () => {
      const { board, task } = this.boardTask(workspaceId, boardId, taskId)
      if (task.attempt?.id !== attemptId || task.attempt.state !== 'pending' || taskExecution(board, task)?.control) return
      return { board, task }
    }
    const active = current()
    const checkout = active?.task.checkout
    if (!active || !checkout) return
    if (!this.usesTaskFolder(workspaceId, active.task, active.task.attempt?.holder)) {
      throw new Error(t('bus.delivery.agentFolder'))
    }
    if (!checkout.seed) {
      const visited = new Set<number>()
      const commits: string[] = []
      const visit = (id: number): void => {
        if (visited.has(id)) return
        visited.add(id)
        const dependency = findTask(active.board, id)
        for (const earlier of dependency?.planStep?.dependsOn ?? []) visit(earlier)
        const receipt = dependency?.delivery
        if (receipt?.review?.decision === 'approved' && receipt.repo === checkout.repo) commits.push(receipt.commit)
      }
      for (const id of active.task.planStep?.dependsOn ?? []) visit(id)
      const seed = await combineRevisions(checkout.repo, checkout.base, commits)
      const live = current()
      if (!live || live.task.checkout !== checkout) return
      checkout.seed = seed
      this.boardChanged(live.board)
    }
    await seedTaskCheckout(checkout, checkout.seed)
    const live = current()
    if (live?.task.checkout?.error) {
      delete live.task.checkout.error
      this.boardChanged(live.board)
    }
  }

  private usesTaskFolder(workspaceId: string, task: BoardTask, terminalId: string | undefined): boolean {
    if (!task.checkout) return true
    if (task.checkout.workspaceId !== workspaceId) return false
    const folder = terminalId && this.events.deliveryFolder?.(workspaceId, terminalId)
    return Boolean(folder && relative(task.checkout.cwd, folder) === '')
  }

  hasDeliveryTests(): boolean {
    return this.deliveryTests.running || this.integratingRepos.size > 0
  }

  async taskDelivery(workspaceId: string, boardId: string, taskId: number, action: DeliveryAction, reviewer = t('bus.you')): Promise<DeliveryDiff | void> {
    if (action.type === 'submit') return this.submitDelivery(workspaceId, boardId, taskId, action, t('bus.you'))
    const { topology, board, task } = this.boardTask(workspaceId, boardId, taskId)
    const delivery = task.delivery
    if (!delivery || delivery.id !== action.deliveryId) throw new Error(t('bus.delivery.reviewChanged'))
    if (action.type === 'diff') return readDeliveryDiff(delivery)
    if (taskExecution(board, task)?.control?.state === 'cancelled') throw new Error(t('bus.exec.cancelled'))
    if (!pendingGitDelivery(task)) throw new Error(t('bus.delivery.alreadyReviewed'))
    if (delivery.test?.state === 'running') throw new Error(t('bus.delivery.testRunning'))

    if (action.type === 'test') {
      if (!delivery.testCommand || action.command !== delivery.testCommand) throw new Error(t('bus.delivery.testCommand'))
      const runId = crypto.randomUUID()
      delivery.test = { runId, state: 'running', at: Date.now() }
      this.boardChanged(board)
      let result: DeliveryTestResult
      try {
        result = await this.deliveryTests.run(delivery)
      } catch (error) {
        result = { state: 'fail', exitCode: null, output: error instanceof Error ? error.message : String(error) }
      }
      const current = this.topologies.get(workspaceId)?.boards.find((item) => item.id === boardId)
      const live = current && findTask(current, taskId)
      const receipt = live && pendingGitDelivery(live)
      if (!this.stopped && current && live && receipt?.id === delivery.id && receipt.test?.runId === runId) {
        receipt.test = { ...result, runId, at: Date.now() }
        recordTaskEvent(live, 'CodingParty', t(result.state === 'pass' ? 'bus.log.testPassed' : 'bus.log.testFailed', { commit: receipt.commit }))
        try {
          this.boardChanged(current)
        } catch (error) {
          const restored = findTask(current, taskId)?.delivery
          if (restored?.test?.runId === runId) {
            restored.test.state = 'interrupted'
            this.events.boardUpdate({ workspaceId, boardId, data: current })
          }
          throw error
        }
      }
      return
    }

    if (action.type !== 'review' || (action.decision !== 'approved' && action.decision !== 'rejected')) {
      throw new Error(t('bus.delivery.invalidReview'))
    }
    const note = this.executionText(action.note, 2000, 'bus.field.reviewNote')
    const next = nextStage(board, task)
    if (action.decision === 'approved') {
      if (delivery.testCommand && delivery.test?.state !== 'pass') throw new Error(t('bus.delivery.testBeforeApproval'))
      if (!next) throw new Error(t('bus.delivery.noNextStage'))
    } else if (!note) {
      throw new Error(t('bus.delivery.reasonRequired'))
    }
    delivery.review = { decision: action.decision, note, at: Date.now(), reviewer }
    recordTaskEvent(task, reviewer, t(action.decision === 'approved' ? 'bus.log.approved' : 'bus.log.rejected', { commit: delivery.commit }) + (note ? ' · ' + note : ''))
    if (action.decision === 'rejected') {
      task.returned = { at: Date.now(), reason: note! }
    } else {
      moveTask(board, task, next!, reviewer, delivery.summary || t('bus.log.gitDeliveryNote', { commit: delivery.commit }))
      this.prepareAttempt(topology, board, task)
    }
    this.boardChanged(board)
    this.notifyTaskFinished(topology, board, task)
  }

  private boardChanged(board: BoardInfo, actor?: string, summary?: string): void {
    const { id, ...data } = board
    const entry = [...this.topologies].find(([, topology]) => topology.boards.includes(board))
    if (!entry) return
    const [workspaceId, topology] = entry
    if (board.executionBoard) this.reconcilePlan(topology, board)
    const update = { workspaceId, boardId: id, data }
    try {
      this.events.persistBoard?.(update)
    } catch (err) {
      const checkpoint = this.checkpoints.get(board)
      if (checkpoint) Object.assign(board, structuredClone(checkpoint))
      throw err
    }
    this.checkpoints.set(board, { tasks: structuredClone(board.tasks), nextId: board.nextId })
    this.events.boardUpdate(update)
    this.events.attentionChanged?.()
    if (actor) this.events.activity({ from: actor, to: id, kind: 'task', summary: summary ?? board.title })
  }

  private reconcilePlan(topology: Topology, board: BoardInfo): void {
    const root = board.tasks.find((task) => task.execution?.mode === 'automatic')
    const last = board.stages.at(-1)
    if (!root?.execution || !last || root.execution.control?.state === 'cancelled') return
    const steps = planTasks(board, root.execution.id)
    if (steps.length && steps.every((task) => task.stage === last.id)) {
      if (root.stage !== last.id) moveTask(board, root, last, 'CodingParty', t('bus.log.planDone'))
      return
    }
    for (const task of steps) {
      if (!task.attempt && !task.returned && !isLastStage(board, task.stage) && !pendingDependencies(board, task).length) {
        this.prepareAttempt(topology, board, task)
      }
    }
  }

  private prepareAttempt(topology: Topology, board: BoardInfo, task: BoardTask): void {
    const holder = holderOf(board, task)
    if (!holder || isLastStage(board, task.stage) || task.execution?.mode === 'automatic' || pendingGitDelivery(task) ||
        taskExecution(board, task)?.control?.state === 'cancelled' ||
        (task.delivery?.review?.decision === 'rejected' && task.returned) ||
        (task.execution && !task.execution.startedAt) ||
        (task.planStep && (task.returned || pendingDependencies(board, task).length))) {
      delete task.attempt
      return
    }
    const target = topology.terminals.find((t) => t.id === holder)
    const manual = !target || !this.canReceiveTask(target)
    task.lastHolder = holder
    task.attempt = { id: crypto.randomUUID(), holder, stage: task.stage, state: manual ? 'manual' : 'pending' }
  }

  private pumpTasks(): void {
    const active = new Set<string>()
    for (const topology of this.topologies.values()) {
      for (const board of topology.boards) {
        for (const task of board.tasks) {
          const attempt = task.attempt
          if (attempt && attempt.state !== 'pending' && attempt.state !== 'manual' &&
              taskExecution(board, task)?.control?.state !== 'cancelled') active.add(attempt.holder)
        }
      }
    }
    for (const pending of this.planning.values()) {
      const id = pending.plannerId
      if (!pending.accepting && !this.planningTurns.has(id) && !active.has(id) && !this.queues.has(id) && this.ptys?.canDispatchTask(id)) {
        this.enqueue(id, () => this.deliverPlan(pending))
      }
    }
    for (const [workspaceId, topology] of this.topologies) {
      for (const board of topology.boards) {
        for (const task of board.tasks) {
          const attempt = task.attempt
          if (attempt?.state !== 'pending' || active.has(attempt.holder) || this.queues.has(attempt.holder) || this.planning.has(attempt.holder) || this.planningTurns.has(attempt.holder)) continue
          if (taskExecution(board, task)?.control || !this.handoffReady(task) || !this.ptys?.canDispatchTask(attempt.holder)) continue
          this.enqueue(attempt.holder, () => this.deliverTask(workspaceId, board.id, task.id, attempt.id))
        }
      }
    }
  }

  private async deliverTask(workspaceId: string, boardId: string, taskId: number, attemptId: string): Promise<void> {
    const current = () => {
      const board = this.topologies.get(workspaceId)?.boards.find((b) => b.id === boardId)
      const task = board && findTask(board, taskId)
      const attempt = task?.attempt
      const stage = board?.stages.find((s) => s.id === task?.stage)
      if (!board || !task || !attempt || !stage || attempt.id !== attemptId || attempt.stage !== stage.id ||
        attempt.holder !== holderOf(board, task) || pendingGitDelivery(task) || pendingDependencies(board, task).length) return
      return { board, task, attempt, stage }
    }
    const item = current()
    if (!item || !this.ptys) return
    const { task, attempt, stage, board } = item

    if (task.checkout) {
      try {
        await this.prepareTaskFolder(workspaceId, boardId, taskId, attemptId)
      } catch (error) {
        const live = current()
        if (live?.attempt.state === 'pending' && live.task.checkout && !taskExecution(live.board, live.task)?.control) {
          live.task.checkout.error = (error instanceof Error ? error.message : String(error)).slice(0, 2000)
          live.attempt.state = 'uncertain'
          recordTaskEvent(live.task, 'CodingParty', t('bus.log.floorAttention'))
          this.boardChanged(live.board)
        }
        return
      }
      if (!current() || taskExecution(board, task)?.control) return
    }
    const before = lastNote(task)
    const root = task.planStep && board.tasks.find((item) => item.execution?.id === task.planStep?.executionId)
    const execution = root?.execution ?? task.execution
    const prerequisites = (task.planStep?.dependsOn ?? []).map((id) => {
      const dependency = findTask(board, id)
      if (!dependency) return ''
      return '#' + id + ' ' + dependency.title + ' — ' + (lastNote(dependency)?.slice(0, 360) ?? t('bus.deliver.depDone'))
    }).filter(Boolean)
    const report = execution && t(({
      result: 'bus.deliver.report.result',
      summary: 'bus.deliver.report.summary',
      detail: 'bus.deliver.report.detail'
    } as const)[execution.report])
    const reference = `${task.id} --quadro ${cliName(boardId)} --tentativa ${attemptId}`
    const text = [
      t('bus.deliver.header', { id: task.id, board: board.title, stage: stage.name, title: task.title }),
      task.detail ? t('bus.deliver.detail', { detail: task.detail }) : '',
      before ? t('bus.deliver.before', { before }) : '',
      stage.done ? t('bus.deliver.doneWhen', { done: stage.done }) : '',
      root ? t('bus.deliver.objective', { title: root.title }) : '',
      root?.detail ? t('bus.deliver.context', { detail: root.detail }) : '',
      prerequisites.length ? t('bus.deliver.dependencies', { list: prerequisites.join(' | ') }) : '',
      execution?.criteria ? t('bus.deliver.executionCriteria', { criteria: execution.criteria }) : '',
      task.planStep?.criteria ? t('bus.deliver.taskCriteria', { criteria: task.planStep.criteria }) : '',
      report ?? '',
      task.checkout ? t('bus.deliver.folder', { cwd: task.checkout.cwd, branch: task.checkout.branch, seed: task.checkout.seed }) : '',
      task.requiredDeliveryStage === task.stage ? t('bus.deliver.gitRequired') : t('bus.deliver.gitOptional'),
      t('bus.deliver.accept', { ref: reference }),
      t('bus.deliver.finish', { ref: reference })
    ].filter(Boolean).join(' ')
    let sent = false
    try {
      sent = await this.ptys.submitAgent(attempt.holder, text, () => {
        const live = current()
        if (!live || live.attempt.state !== 'pending' || taskExecution(live.board, live.task)?.control || !this.handoffReady(live.task)) return false
        delete live.task.handoff
        live.attempt.state = 'sending'
        try {
          this.boardChanged(live.board)
        } catch (err) {
          live.attempt.state = 'pending'
          throw err
        }
        return true
      })
    } finally {
      const live = current()
      if (live?.attempt.state === 'sending') {
        live.attempt.state = sent ? 'sent' : 'uncertain'
        recordTaskEvent(live.task, 'CodingParty', t(sent ? 'bus.log.sent' : 'bus.log.uncertain'))
        try {
          this.boardChanged(live.board, live.board.id, t(sent ? 'bus.activity.sent' : 'bus.activity.uncertain', { id: taskId }))
        } catch (err) {
          // O checkpoint ainda está em "enviando". O texto pode ter chegado à CLI.
          this.markUncertain(workspaceId, live.board, taskId)
          throw err
        }
      }
    }
  }

  onTerminalStopped(id: string): void {
    this.stopReason.delete(id)
    this.statusAt.delete(id)
    this.planningTurns.delete(id)
    const pending = this.planning.get(id)
    if (pending) this.rejectPlan(pending, t('bus.plan.plannerStopped'))
    for (const [guardId, item] of this.guardAttention) {
      if (item.nodeId === id) this.answerGuard(guardId, false)
    }
    this.events.attentionChanged?.()
    for (const [workspaceId, topology] of this.topologies) {
      for (const board of topology.boards) {
        const affected = board.tasks.filter((task) => task.attempt?.holder === id &&
          ['sending', 'sent', 'accepted'].includes(task.attempt.state) && taskExecution(board, task)?.control?.state !== 'cancelled')
        if (!affected.length) continue
        for (const task of affected) {
          task.attempt!.state = 'uncertain'
          recordTaskEvent(task, 'CodingParty', t('bus.log.agentLeft'))
        }
        try {
          this.boardChanged(board)
        } catch (err) {
          for (const task of affected) this.markUncertain(workspaceId, board, task.id)
          console.error('Falha ao registrar a interrupção da tarefa:', err)
        }
      }
    }
  }

  private markUncertain(workspaceId: string, board: BoardInfo, taskId: number): void {
    const task = findTask(board, taskId)
    if (task?.attempt) task.attempt.state = 'uncertain'
    this.events.boardUpdate({ workspaceId, boardId: board.id, data: board })
    this.events.attentionChanged?.()
  }

  private notifyTaskFinished(topology: Topology, board: BoardInfo, task: BoardTask): void {
    if (!isLastStage(board, task.stage)) return
    const creator = topology.terminals.find((term) => term.id === task.createdBy)
    if (!creator) return
    const note = lastNote(task)
    const text = note
      ? t('bus.deliver.finishedNote', { id: task.id, board: board.title, title: task.title, note })
      : t('bus.deliver.finished', { id: task.id, board: board.title, title: task.title })
    this.events.activity({ from: board.id, to: creator.id, kind: 'task', summary: text })
    if (creator.kind !== 'shell') this.enqueue(creator.id, async () => { await this.ptys?.submitAgent(creator.id, `[CodingParty] ${text}`) })
  }

  // --opção valor
  private option(args: string[], name: string): string | undefined {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : undefined
  }

  private withoutOptions(args: string[], names: string[]): string[] {
    const out: string[] = []
    for (let i = 0; i < args.length; i++) {
      if (names.includes(args[i])) i++
      else out.push(args[i])
    }
    return out
  }

  // ---------- Agentes que lideram agentes ----------

  // Estado dos terminais, vindo do PtyManager (para o "esperar")
  onStatus(ev: PtyStatusEvent): void {
    if (ev.state === 'idle' && ev.reason !== 'waiting') this.planningTurns.delete(ev.id)
    const wasWaiting = this.stopReason.get(ev.id) === 'waiting'
    this.statusAt.set(ev.id, Date.now())
    if (ev.state === 'idle') this.stopReason.set(ev.id, ev.reason)
    else this.stopReason.delete(ev.id)
    if (wasWaiting || ev.reason === 'waiting') this.events.attentionChanged?.()
  }

  // Por que o terminal parou, se o próprio agente disse
  reasonOf(id: string): PtyStatusEvent['reason'] {
    return this.stopReason.get(id)
  }

  // A interface criou (ou não) o agente pedido
  resolveAgentRequest(requestId: string, result: AgentRequestResult): void {
    const resolve = this.agentRequests.get(requestId)
    if (!resolve) return
    this.agentRequests.delete(requestId)
    resolve(result)
  }

  // spacepart agente novo <tipo> "<tarefa>" [--nome N] [--papel P] [--pasta P]
  private async startAgent(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const usage = t('bus.agent.usage', { kinds: AI_AGENTS.join('|') })
    const [sub, kindArg, ...rest] = args
    if (sub !== 'novo' && sub !== 'new') return fail(usage)
    const kind = LEADABLE_KINDS.find((k) => k === kindArg?.toLowerCase())
    if (!kind) return fail(usage)
    let title: string | undefined
    let role: string | undefined
    let cwd: string | undefined
    const words: string[] = []
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i]
      if (a === '--nome' || a === '--name') title = rest[++i]
      else if (a === '--papel' || a === '--role') role = rest[++i]
      else if (a === '--pasta' || a === '--cwd') cwd = rest[++i]
      else words.push(a)
    }
    const prompt = words.join(' ').trim()
    if (!prompt) return fail(usage)
    const mine = [...(this.startedBy.get(me.id) ?? [])].filter((id) => this.ptys?.has(id))
    if (mine.length >= MAX_STARTED_PER_LEADER) {
      return fail(t('bus.agent.max', { n: mine.length }))
    }
    const workspaceId = [...this.topologies.entries()].find(([, item]) => item === topology)?.[0]
    if (!workspaceId) return fail(t('bus.workspaceNotFound'))
    const requestId = crypto.randomUUID()
    const result = await new Promise<AgentRequestResult>((resolve) => {
      const timer = setTimeout(
        () => this.resolveAgentRequest(requestId, { error: t('bus.agent.noUi') }),
        AGENT_REQUEST_TIMEOUT_MS
      )
      this.agentRequests.set(requestId, (reply) => { clearTimeout(timer); resolve(reply) })
      this.events.agentRequest({ requestId, workspaceId, leaderId: me.id, kind, title, role, cwd, prompt })
    })
    if ('error' in result) return fail(result.error)
    const started = this.startedBy.get(me.id) ?? new Set<string>()
    started.add(result.id)
    this.startedBy.set(me.id, started)
    // A tarefa inicial é um pedido do líder, permitindo a primeira resposta do novo agente.
    const heard = this.heardFrom.get(result.id) ?? new Set<string>()
    heard.add(me.id)
    this.heardFrom.set(result.id, heard)
    return ok(t('bus.agent.created', { title: result.title, agent: AGENT_LABELS[kind], name: cliName(result.title) }))
  }

  // Terminal ligado a mim (ou criado por mim) pelo nome
  private linkedTerminal(me: TerminalInfo, topology: Topology, name: string | undefined): TerminalInfo | BusReply {
    if (!name) return fail(t('bus.agent.nameMissing'))
    const { terminals } = this.neighbors(me.id, topology)
    const started = this.startedBy.get(me.id)
    const pool = [...terminals, ...topology.terminals.filter((term) => started?.has(term.id) && !terminals.includes(term))]
    const target = this.findByName(pool, name)
    if (!target) {
      return fail(
        this.findByName(topology.terminals, name)
          ? t('bus.notLinkedTerminal', { name })
          : t('bus.noSuchTerminal', { name })
      )
    }
    if (target.id === me.id) return fail(t('bus.agent.self'))
    return target
  }

  private stateLine(term: TerminalInfo): string {
    const name = term.title
    const state = this.ptys?.stateOf(term.id)
    if (!state) return t('bus.state.notRunning', { name })
    if (state === 'working') return t('bus.state.working', { name })
    const reason = this.stopReason.get(term.id)
    return reason === 'waiting'
      ? t('bus.state.waiting', { name })
      : reason === 'done'
        ? t('bus.state.done', { name })
        : t('bus.state.idle', { name })
  }

  private screenOf(term: TerminalInfo, lines: number): string {
    const screen = this.ptys?.readScreen(term.id, lines)
    return screen ? t('bus.state.screen', { name: term.title, screen }) : ''
  }

  // spacepart ler <nome> [--linhas N]
  private readAgent(me: TerminalInfo, topology: Topology, args: string[]): BusReply {
    const linesAt = args.findIndex((a) => a === '--linhas' || a === '--lines')
    const lines = linesAt >= 0 ? Math.min(200, Math.max(5, Number(args[linesAt + 1]) || SCREEN_LINES_DEFAULT)) : SCREEN_LINES_DEFAULT
    const name = args.filter((_, i) => linesAt < 0 || (i !== linesAt && i !== linesAt + 1)).join(' ')
    const target = this.linkedTerminal(me, topology, name)
    if ('ok' in target) return target
    if (!this.ptys?.has(target.id)) return fail(t('bus.state.notRunning', { name: target.title }))
    return ok([this.stateLine(target), this.screenOf(target, lines)].filter(Boolean).join('\n\n'))
  }

  // spacepart esperar <nome> [--max segundos]: até ele terminar o turno, pedir uma resposta ou sair
  private async waitAgent(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const maxAt = args.findIndex((a) => a === '--max')
    const maxS = maxAt >= 0 ? Math.min(WAIT_MAX_S, Math.max(5, Number(args[maxAt + 1]) || WAIT_DEFAULT_S)) : WAIT_DEFAULT_S
    const name = args.filter((_, i) => maxAt < 0 || (i !== maxAt && i !== maxAt + 1)).join(' ')
    const target = this.linkedTerminal(me, topology, name)
    if ('ok' in target) return target
    const ptys = this.ptys
    if (!ptys?.has(target.id)) return fail(t('bus.state.notRunning', { name: target.title }))
    const deadline = Date.now() + maxS * 1000
    const settled = (): boolean => {
      if (!ptys.has(target.id)) return true
      if (ptys.stateOf(target.id) === 'working' || this.queues.has(target.id) || ptys.hasPendingPrompt(target.id)) return false
      const since = Math.max(this.statusAt.get(target.id) ?? 0, ptys.lastOutputAt(target.id) ?? 0)
      return this.stopReason.get(target.id) !== undefined || Date.now() - since >= SETTLED_MS
    }
    while (!settled()) {
      if (Date.now() >= deadline) {
        return ok([t('bus.state.stillWorking', { s: maxS, name: target.title }), this.screenOf(target, 20)].filter(Boolean).join('\n\n'))
      }
      await sleep(WAIT_POLL_MS)
    }
    return ok([this.stateLine(target), this.screenOf(target, SCREEN_LINES_DEFAULT)].filter(Boolean).join('\n\n'))
  }

  // spacepart parar <nome>: só quem você comanda (ligação "comanda") ou criou
  private stopAgent(me: TerminalInfo, topology: Topology, args: string[]): BusReply {
    const target = this.linkedTerminal(me, topology, args.join(' '))
    if ('ok' in target) return target
    const { subordinates } = this.neighbors(me.id, topology)
    if (!subordinates.has(target.id) && !this.startedBy.get(me.id)?.has(target.id)) {
      return fail(t('bus.agent.cannotStop', { name: target.title }))
    }
    if (!this.ptys?.has(target.id)) return fail(t('bus.agent.alreadyStopped', { name: target.title }))
    this.ptys.stop(target.id)
    return ok(t('bus.agent.stopped', { name: target.title }))
  }

  // ---------- Entrega ----------

  private enqueue(targetId: string, job: () => Promise<void>, expiresAt?: number): Promise<boolean> {
    const previous = this.queues.get(targetId) ?? Promise.resolve()
    const delivered = previous.then(async () => {
      if (this.stopped || (expiresAt !== undefined && Date.now() >= expiresAt)) return false
      await job()
      return true
    }).catch((err: unknown) => {
      console.error('Falha na entrega do CodingParty:', err)
      return false
    })
    const next = delivered.then(() => sleep(BETWEEN_MESSAGES_MS))
    this.queues.set(targetId, next)
    void next.finally(() => {
      if (this.queues.get(targetId) === next) this.queues.delete(targetId)
    })
    if (expiresAt === undefined) return delivered
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), Math.max(0, expiresAt - Date.now()))
      void delivered.then((result) => { clearTimeout(timer); resolve(result) })
    })
  }

  private async deliver(from: TerminalInfo, to: TerminalInfo, text: string, expiresAt?: number): Promise<void> {
    const ptys = this.ptys
    if (!ptys?.has(to.id)) throw new Error('O terminal de destino foi encerrado antes do envio.')
    // Terminais por SSH ou Docker não têm a CLI, então não recebem a dica de resposta.
    const canReply = to.remote !== 'ssh' && to.remote !== 'docker'
    const sender = `${from.title}${from.role ? ` (${from.role})` : ''}`
    // O texto vem primeiro e a observação depois: modelos mais simples chegavam a executar a
    // mensagem como comando no terminal.
    const note = canReply
      ? t('bus.message.replyHint', { name: cliName(from.title) })
      : t('bus.message.noReplyHint')
    const message = t('bus.message', { sender, text, note })
    // O painel de Atividade recebe a mensagem mesmo se o destino for um shell.
    if (to.kind !== 'shell' && !await ptys.submitAgent(to.id, message, undefined, expiresAt)) {
      throw new Error('O terminal recusou a mensagem porque não está disponível para receber texto.')
    }
    const heard = this.heardFrom.get(to.id) ?? new Set<string>()
    heard.add(from.id)
    this.heardFrom.set(to.id, heard)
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

  private neighbors(id: string, topology: Topology): Neighbors {
    const ids = new Set<string>()
    const readOnly = new Set<string>()
    const commanders = new Set<string>()
    const subordinates = new Set<string>()
    for (const e of topology.edges) {
      const other = e.a === id ? e.b : e.b === id ? e.a : undefined
      if (!other) continue
      ids.add(other)
      if (e.readOnly) readOnly.add(other)
      if (e.kind === 'comanda') (e.b === id ? commanders : subordinates).add(other)
    }
    return {
      terminals: topology.terminals.filter((t) => ids.has(t.id)),
      notes: topology.notes.filter((n) => ids.has(n.id)),
      portals: (topology.portals ?? []).filter((p) => ids.has(p.id)),
      boards: (topology.boards ?? []).filter((b) => ids.has(b.id)),
      files: (topology.files ?? []).filter((f) => ids.has(f.id)),
      generators: (topology.generators ?? []).filter((g) => ids.has(g.id)),
      readOnly,
      commanders,
      subordinates
    }
  }

  private findByName<T extends { id: string; title: string }>(list: T[], name: string): T | undefined {
    const wanted = name.trim().toLowerCase()
    return list.find((x) => x.id === name || x.title.toLowerCase() === wanted)
  }
}
