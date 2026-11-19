import crypto from 'node:crypto'
import net from 'node:net'
import { unseenCompletion } from '@shared/attention'
import { relative } from 'node:path'
import { hasActiveDeliveryReview, pendingDependencies, planTasks, taskExecution, validateExecutionPlan } from '@shared/execution-plan'
import {
  AGENT_LABELS,
  AI_AGENTS,
  MODEL_STYLE_LABELS,
  EXECUTION_REPORT_LABELS,
  TASK_ATTEMPT_LABELS,
  modelStyle,
  pendingGitDelivery,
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
import type { GeneratorManager } from './generators'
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
  boardUpdate(u: BoardUpdate): void
  persistBoard?(u: BoardUpdate): void
  deliveryFolder?(workspaceId: string, terminalId: string): string | undefined
  bandRequest(r: BandRequest): void
  // Um agente pediu outro agente (spacepart agente novo): a interface cria o nó e responde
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

const PORTAL_HELP =
  'Uso: spacepart portal <portal> <ação>. Ações: ler | clicar <nº ou texto> | digitar <nº ou texto> <texto> | ' +
  'tecla <Enter, Tab, Esc…> | abrir <endereço> | print'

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

const describe = (t: TerminalInfo): string =>
  `${t.title} (${AGENT_LABELS[t.kind]}${t.role ? `, papel: ${t.role}` : ''})`

function timeNow(): string {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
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

  setTopology(workspaceId: string, t: Topology): void {
    // As tarefas de um quadro mudam aqui (agentes e ações da interface passam pelo bus):
    // a cópia que chega da interface pode estar um passo atrás, então vale a daqui.
    const previous = this.topologies.get(workspaceId)
    const boards = (t.boards ?? []).map((b) => {
      const known = previous?.boards.find((p) => p.id === b.id)
      if (!known) return b
      const locked = known.executionBoard || hasActiveDeliveryReview(known)
      return { ...b, tasks: known.tasks, nextId: Math.max(known.nextId, b.nextId),
        ...(locked ? { executionBoard: known.executionBoard, stages: known.stages } : {}) }
    })
    this.topologies.set(workspaceId, { ...t, boards })
    for (const pending of this.planning.values()) {
      if (pending.workspaceId === workspaceId && !this.isPlanner(workspaceId, pending.plannerId)) {
        this.rejectPlan(pending, 'O Cérebro foi removido ou mudou de papel.')
      }
    }
    for (const b of boards) {
      this.checkpoints.set(b, { tasks: structuredClone(b.tasks), nextId: b.nextId })
      // A interface mostra tarefas antigas (workspace reaberto): manda as daqui
      const sent = t.boards?.find((x) => x.id === b.id)
      const restoreStages = Boolean(sent && sent.stages !== b.stages && JSON.stringify(sent.stages) !== JSON.stringify(b.stages))
      if (sent && (restoreStages || sent.nextId !== b.nextId || JSON.stringify(sent.tasks) !== JSON.stringify(b.tasks))) {
        this.events.boardUpdate({ workspaceId, boardId: b.id, data: b, restoreStages })
      }
      // Etapa apagada no editor de fluxo: as tarefas dela vão para a primeira
      const first = b.stages[0]
      const orphans = first ? b.tasks.filter((task) => !b.stages.some((s) => s.id === task.stage)) : []
      let changed = orphans.length > 0
      for (const task of orphans) {
        moveTask(b, task, first, 'CodingParty', 'a etapa dela foi tirada do fluxo')
        this.prepareAttempt(t, b, task)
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
          this.prepareAttempt(t, b, task)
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
      if (pending.workspaceId === workspaceId) this.rejectPlan(pending, 'O projeto do plano foi fechado.')
    }
    this.events.attentionChanged?.()
  }

  terminalInWorkspace(workspaceId: string, terminalId: string): boolean {
    return Boolean(this.topologies.get(workspaceId)?.terminals.some((terminal) => terminal.id === terminalId))
  }

  hasWorkspace(id: string): boolean {
    return this.topologies.has(id)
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
          kind: 'waiting', title: terminal.title, detail: 'Aguarda resposta ou permissão no terminal',
          since: this.statusAt.get(terminal.id) ?? 0
        })
      }
      for (const board of topology.boards) items.push(...boardAttention(workspaceId, board.id, board))
    }
    return items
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
    for (const pending of this.planning.values()) this.rejectPlan(pending, 'O CodingParty está encerrando.')
    clearInterval(this.taskTimer)
    this.server?.close()
  }

  // ---------- Comandos ----------

  private async handle(line: string): Promise<BusReply> {
    if (this.stopped) return fail('O CodingParty está encerrando.')
    let req: BusRequest
    try {
      req = JSON.parse(line)
    } catch {
      return fail('Requisição inválida.')
    }
    if (typeof req.from !== 'string' || req.token !== this.tokenFor(req.from)) return fail('Token inválido. Rode o comando dentro de um terminal do CodingParty.')

    const found = this.locate(req.from)
    if (!found) return fail('Este terminal não está no canvas do CodingParty.')
    const { me, topology } = found
    const args = Array.isArray(req.args) ? req.args.map(String) : []
    if (req.cmd === 'plano' || req.cmd === 'plan') return this.acceptPlan(me.id, args)
    const readsCard = (req.cmd === 'task' || req.cmd === 'tarefa') && ['ver', 'show'].includes(args[0]?.toLowerCase())
    if ((this.planning.get(me.id)?.accepting || this.planningTurns.has(me.id)) && !PLANNING_READ.has(req.cmd) && !readsCard) {
      return fail('Este pedido é somente de planejamento. Envie a proposta com spacepart_plan_propose ou spacepart plano <id> --arquivo <plano.json>.')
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
        return fail(`Comando desconhecido: ${req.cmd}. Use "spacepart help".`)
    }
  }

  private executionProgress(me: TerminalInfo, topology: Topology, name?: string): BusReply {
    const linked = this.neighbors(me.id, topology).boards
    const workspaceId = [...this.topologies].find(([, value]) => value === topology)?.[0]
    const boards = topology.boards.filter((board) => linked.includes(board) || board.tasks.some((task) =>
      holderOf(board, task) === me.id || (workspaceId && task.execution?.plannerId === me.id && this.isPlanner(workspaceId, me.id))))
    const target = name ? this.findByName(boards, name) : undefined
    if (name && !target) return fail('Quadro indisponível para este agente.')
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
    const ro = (id: string): string => (readOnly.has(id) ? ' (só leitura)' : '')
    const lines = [`Você: ${describe(me)}`, '']
    lines.push('Terminais ligados a você (spacepart send <nome> ou todos):')
    if (terminals.length === 0) lines.push('  (nenhum: ligue terminais a este no canvas)')
    for (const t of terminals) {
      const how = commanders.has(t.id)
        ? ' — manda em você: responda a ele quando ele pedir'
        : subordinates.has(t.id)
          ? ' — você manda nele'
          : ''
      lines.push(`  - ${describe(t)}${how}`)
    }
    lines.push('', 'Notas ligadas a você:')
    if (notes.length === 0) lines.push('  (nenhuma)')
    for (const n of notes) lines.push(`  - ${n.title}${ro(n.id)}`)
    if (portals.length) {
      lines.push('', 'Portals ligados a você (spacepart portal <nome> ler):')
      for (const p of portals) lines.push(`  - ${p.title} (${p.url})${ro(p.id)}`)
    }
    if (files.length) {
      lines.push('', 'Arquivos ligados a você (leia ou use pelo caminho):')
      for (const f of files) lines.push(`  - ${f.title}: ${f.path}`)
    }
    if (generators.length) {
      lines.push('', 'Geradores de imagem ligados a você (spacepart gerar <nome> "<prompt em inglês>" [--modelo <modelo ou estilo>]):')
      for (const g of generators) {
        const { width, height, checkpoint } = g.settings
        const last = g.images[0] ? `; última imagem: ${g.images[0]}` : ''
        lines.push(`  - ${g.title} (${checkpoint || 'modelo padrão do ComfyUI'}, ${width}×${height}${last})${ro(g.id)}`)
      }
      const models = (await this.generators?.models()) ?? []
      if (models.length) {
        lines.push(
          '',
          'Modelos de imagem (escolha pelo estilo que pediram: --modelo anime, --modelo realista ou o nome do arquivo):'
        )
        for (const m of models) lines.push(`  - ${m} — ${MODEL_STYLE_LABELS[modelStyle(m)]}`)
      }
    }
    if (boards.length) {
      lines.push('', 'Quadros de tarefas ligados a você (spacepart tarefas):')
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
    if (!targetName || !text) return fail('Uso: spacepart send <nome> "<mensagem>"')

    const { terminals, commanders } = this.neighbors(me.id, topology)
    const expiresAt = Date.now() + 7500

    if (BROADCAST.has(targetName.toLowerCase())) {
      const running = terminals.filter((t) => this.ptys?.has(t.id) && !this.planning.get(t.id)?.accepting && !this.planningTurns.has(t.id) && this.mayStart(me, t, commanders))
      if (running.length === 0) return fail('Nenhum terminal ligado a você está rodando.')
      const delivered = await Promise.all(running.map((t) => this.enqueue(t.id, () => this.deliver(me, t, text, expiresAt), expiresAt)))
      const failed = running.filter((_, index) => !delivered[index])
      if (failed.length) return fail(`A mensagem não foi entregue a ${failed.map((item) => item.title).join(', ')}. Confira os terminais antes de reenviar.`)
      return ok(`Mensagem entregue aos terminais de ${running.map((t) => t.title).join(', ')}.`)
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
    if (!this.mayStart(me, target, commanders)) {
      return fail(
        `${target.title} manda em você (ligação de comando): você responde quando ele pedir algo, mas não começa a conversa.`
      )
    }
    if (!this.ptys?.has(target.id)) return fail(`O terminal "${target.title}" não está rodando.`)

    if (this.planning.get(target.id)?.accepting || this.planningTurns.has(target.id)) return fail('Este agente está preparando um plano. Tente novamente após a proposta.')
    const delivered = await this.enqueue(target.id, () => this.deliver(me, target, text, expiresAt), expiresAt)
    return delivered ? ok(`Mensagem entregue ao terminal de ${target.title}.`)
      : fail(`Não foi possível entregar a mensagem a ${target.title}. Confira o terminal antes de reenviar.`)
  }

  private writeNote(me: TerminalInfo, topology: Topology, args: string[]): BusReply {
    const { notes: linked, readOnly } = this.neighbors(me.id, topology)
    // Notas só de leitura não contam para escrever
    const notes = linked.filter((n) => !readOnly.has(n.id))
    if (notes.length === 0 && linked.length > 0) return fail('As notas ligadas a você são só de leitura.')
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
    const { portals, readOnly } = this.neighbors(me.id, topology)
    const portal: PortalInfo | undefined = this.findByName(portals, portalName)
    if (!portal) {
      return fail(
        this.findByName(topology.portals, portalName)
          ? `O portal "${portalName}" não está ligado a você. Ligue os dois no canvas.`
          : `Nenhum portal ligado chamado "${portalName}". Use "spacepart list".`
      )
    }
    if (readOnly.has(portal.id) && !['ler', 'read', 'print', 'screenshot'].includes(action.toLowerCase())) {
      return fail(`O portal "${portal.title}" é só de leitura para você: dá para ler e tirar print, não para agir nele.`)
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

  // ---------- Gerador de imagens ----------

  // Põe o pedido na fila do gerador e responde na hora; quando a imagem fica pronta (minutos,
  // dependendo da placa de vídeo), o caminho chega ao agente como uma mensagem [CodingParty].
  private async generate(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const USAGE =
      'Uso: spacepart gerar <gerador> "<prompt>" [--modelo <anime | realista | arquivo>] [--negativo "<o que evitar>"] ' +
      '[--tamanho 512x768] [--seed <nº>] [--passos <nº>]'
    const [name, ...rest] = args
    const prompt = this.withoutOptions(rest, ['--modelo', '--negativo', '--tamanho', '--seed', '--passos']).join(' ').trim()
    if (!name || !prompt || !this.generators) return fail(USAGE)
    const { generators, readOnly } = this.neighbors(me.id, topology)
    const gen = this.findByName(generators, name)
    if (!gen) {
      return fail(
        this.findByName(topology.generators ?? [], name)
          ? `O gerador "${name}" não está ligado a você. Ligue os dois no canvas.`
          : `Nenhum gerador de imagens ligado chamado "${name}". Use "spacepart list".`
      )
    }
    if (readOnly.has(gen.id)) return fail(`O gerador "${gen.title}" é só de leitura para você: dá para ver as imagens, não para gerar.`)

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
        const list = models.map((m) => `${m} (${MODEL_STYLE_LABELS[modelStyle(m)]})`).join(', ')
        return fail(`Não achei o modelo "${wanted}". Modelos: ${list || '(nenhum)'}`)
      }
      settings.checkpoint = chosen
    }
    const negative = this.option(rest, '--negativo')
    if (negative !== undefined) settings.negative = negative
    const size = this.option(rest, '--tamanho')
    if (size) {
      const m = /^(\d{3,4})\s*[x×]\s*(\d{3,4})$/i.exec(size)
      if (!m) return fail('Tamanho no formato LARGURAxALTURA, por exemplo 512x768.')
      const [w, h] = [Number(m[1]), Number(m[2])]
      if (w < 256 || h < 256 || w > 2048 || h > 2048) return fail('Largura e altura entre 256 e 2048.')
      // O ComfyUI trabalha em múltiplos de 8
      settings.width = Math.round(w / 8) * 8
      settings.height = Math.round(h / 8) * 8
    }
    const seed = this.option(rest, '--seed')
    if (seed !== undefined) {
      if (!/^\d+$/.test(seed)) return fail('A seed é um número inteiro (sem ela, cada imagem sai diferente).')
      settings.seed = Number(seed)
    }
    const steps = this.option(rest, '--passos')
    if (steps !== undefined) {
      if (!/^\d+$/.test(steps) || Number(steps) < 1 || Number(steps) > 100) return fail('Passos entre 1 e 100.')
      settings.steps = Number(steps)
    }

    const workspaceId = [...this.topologies].find(([, t]) => t === topology)?.[0] ?? ''
    const run = { workspaceId, nodeId: gen.id, title: gen.title, settings, by: me.title, byId: me.id }
    const ahead = this.generators.run(run, (result) => {
      if (result.images?.length) {
        this.events.activity({ from: gen.id, to: me.id, kind: 'image', summary: 'imagem pronta', image: result.images[0] })
      }
      this.enqueue(me.id, () => this.deliverImage(gen, me, prompt, result))
    })
    this.events.activity({ from: me.id, to: gen.id, kind: 'image', summary: prompt })
    const queue = ahead > 0 ? ` Há ${ahead} na frente na fila deste gerador.` : ''
    return ok(
      `Pedido enviado ao gerador ${gen.title} (${settings.checkpoint || 'modelo padrão'}, ${settings.width}×${settings.height}).${queue} ` +
        'Quando a imagem ficar pronta, chega uma mensagem [CodingParty] com o caminho do arquivo; abra o arquivo para ver o resultado.'
    )
  }

  private async deliverImage(gen: GeneratorInfo, to: TerminalInfo, prompt: string, result: { images?: string[]; error?: string }): Promise<void> {
    const ptys = this.ptys
    if (!ptys?.has(to.id)) return
    const text = result.images?.length
      ? `Imagem pronta no gerador ${gen.title}: ${result.images.join(' ')} (prompt: "${prompt.slice(0, 200)}"). ` +
        'Abra o arquivo para ver; para outra versão, peça de novo com spacepart gerar.'
      : `O gerador ${gen.title} não conseguiu gerar a imagem: ${result.error ?? 'erro desconhecido'}`
    await ptys.submitAgent(to.id, `[CodingParty] ${text} (aviso do gerador)`)
  }

  // ---------- Trava de segurança ----------

  private async guard(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    let ask: { category?: string; reason?: string; command?: string } = {}
    try {
      ask = JSON.parse(args[0] ?? '{}')
    } catch {
      return fail('pedido inválido')
    }
    const workspaceId = [...this.topologies].find(([, t]) => t === topology)?.[0] ?? ''
    const id = crypto.randomBytes(6).toString('hex')
    const reason = ask.reason ?? 'quer rodar um comando arriscado'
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
    return allowed ? ok('permitido') : fail('a pessoa não permitiu (ou não respondeu em 3 minutos).')
  }

  answerGuard(id: string, allow: boolean): void {
    this.guards.get(id)?.(allow)
  }

  // ---------- Banda ----------

  // Junta agentes ligados a você num nó só no canvas (a interface cria a banda)
  private band(me: TerminalInfo, topology: Topology, args: string[]): BusReply {
    const [title, ...names] = args
    if (!title || names.length < 2) return fail('Uso: spacepart banda "<nome>" <agente> <agente> [...]   (agentes ligados a você)')
    const { terminals } = this.neighbors(me.id, topology)
    const pool = [me, ...terminals]
    const members: TerminalInfo[] = []
    for (const name of names) {
      const t = this.findByName(pool, name)
      if (!t) return fail(`"${name}" não está ligado a você. Use "spacepart list".`)
      if (!members.includes(t)) members.push(t)
    }
    if (members.length < 2) return fail('Uma banda precisa de pelo menos dois agentes.')
    const workspaceId = [...this.topologies].find(([, t]) => t === topology)?.[0]
    if (!workspaceId) return fail('Workspace não encontrado.')
    this.events.bandRequest({ workspaceId, title, members: members.map((m) => m.id) })
    return ok(`Banda ${title} criada com ${members.map((m) => m.title).join(', ')}.`)
  }

  // ---------- Quadro de tarefas ----------

  private listTasks(me: TerminalInfo, topology: Topology, args: string[]): BusReply {
    const { boards } = this.neighbors(me.id, topology)
    if (boards.length === 0) return fail('Nenhum quadro de tarefas ligado a você. Ligue um quadro a este terminal no canvas.')
    const wanted = this.option(args, '--quadro')
    const chosen = wanted ? boards.filter((b) => b.title.toLowerCase() === wanted.toLowerCase()) : boards
    if (chosen.length === 0) return fail(`Nenhum quadro ligado chamado "${wanted}".`)
    const titleOf = (tid: string): string | undefined => topology.terminals.find((t) => t.id === tid)?.title
    return ok(chosen.map((b) => describeBoard(b, titleOf)).join('\n\n'))
  }

  private async task(me: TerminalInfo, topology: Topology, args: string[]): Promise<BusReply> {
    const [action = '', ...rest] = args
    const titleOf = (tid: string): string | undefined => topology.terminals.find((t) => t.id === tid)?.title
    const { boards, readOnly } = this.neighbors(me.id, topology)
    const boardName = this.option(rest, '--quadro')
    const attemptId = this.option(rest, '--tentativa')
    const words = this.withoutOptions(rest, ['--quadro', '--detalhe', '--etapa', '--tentativa', '--commit', '--base'])
    const matchesBoard = (b: BoardInfo): boolean => !boardName || b.id === boardName || b.title.toLowerCase() === boardName.toLowerCase()
    const USAGE =
      'Uso: spacepart tarefa nova "<título>" [--detalhe "<texto>"] [--etapa <etapa>] | pronta <nº> "<resumo>" | ' +
      'falhou <nº> "<motivo>" | assumir <nº> | mover <nº> <etapa> | passar <nº> <agente> | ver <nº>   (--quadro <nome ou id>, --tentativa <id>)'

    // Quadro para criar: o pedido, ou o único ligado
    const pickBoard = (): BoardInfo | BusReply => {
      const usable = boards.filter((b) => !readOnly.has(b.id))
      if (boardName) {
        const b = boards.find(matchesBoard)
        if (!b) return fail(`Nenhum quadro ligado chamado "${boardName}".`)
        if (readOnly.has(b.id)) return fail(`O quadro ${b.title} é só de leitura para você.`)
        return b
      }
      if (usable.length === 1) return usable[0]
      if (usable.length === 0) return fail(boards.length ? 'Os quadros ligados a você são só de leitura.' : 'Nenhum quadro de tarefas ligado a você.')
      return fail(`Há ${usable.length} quadros ligados. Escolha com --quadro: ${usable.map((b) => b.title).join(', ')}`)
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
      if (found.length === 0) return fail(`Não achei a tarefa #${n} num quadro ligado a você.`)
      if (found.length > 1) return fail(`Há uma tarefa #${n} em mais de um quadro. Use --quadro: ${found.map((f) => f.board.title).join(', ')}`)
      return found[0]
    }
    // Mexer na tarefa: precisa do quadro ligado (sem ser só leitura) ou estar com a tarefa
    const checkAttempt = (board: BoardInfo, task: BoardTask, planning = false): BusReply | undefined => {
      if (taskExecution(board, task)?.control?.state === 'cancelled') return fail('Esta execução foi cancelada.')
      if (task.execution?.mode === 'automatic') return fail('O progresso desta execução acompanha as tarefas do plano.')
      if (pendingGitDelivery(task)) return fail('A entrega Git está aguardando revisão.')
      if (task.delivery?.review?.decision === 'rejected' && task.returned) return fail('A entrega devolvida aguarda uma nova tentativa.')
      if (pendingDependencies(board, task).length) return fail('A tarefa ainda aguarda suas dependências.')
      if (task.planStep && task.returned) return fail('A tarefa devolvida aguarda uma nova tentativa pelo quadro.')
      if (task.execution && !task.execution.startedAt) return fail('A execução ainda está em rascunho.')
      if (isLastStage(board, task.stage)) return fail(`A tarefa #${task.id} já está na etapa final.`)
      const holder = holderOf(board, task)
      if (planning && !holder && task.createdBy === me.id && boards.includes(board) && !readOnly.has(board.id)) return
      if (holder !== me.id) return fail(`A tarefa #${task.id} está com outro responsável ou requer uma ação no quadro.`)
      const attempt = task.attempt
      if (!attempt && !attemptId && !taskExecution(board, task)) return // cartão legado
      if (!attempt || attempt.id !== attemptId || attempt.stage !== task.stage || attempt.holder !== me.id) {
        return fail(`A tentativa de #${task.id} mudou. Use o identificador recebido para a etapa atual.`)
      }
      if (attempt.state === 'pending' || attempt.state === 'sending') {
        return fail(`A tentativa de #${task.id} ainda aguarda entrega.`)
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
        if (board.executionBoard) return fail('Este quadro mostra as tarefas definidas no plano da execução.')
        const stageName = this.option(rest, '--etapa')
        const stage = stageName ? findStage(board, stageName) : undefined
        if (stageName && !stage) return fail(`O quadro ${board.title} não tem a etapa "${stageName}". Etapas: ${board.stages.map((s) => s.name).join(', ')}`)
        const task = createTask(board, { title, detail: this.option(rest, '--detalhe'), stage, createdBy: me.id }, me.title)
        this.prepareAttempt(topology, board, task)
        this.boardChanged(board, me.id, `criou #${task.id} ${title}`)
        const where = board.stages.find((s) => s.id === task.stage)!
        const holder = holderOf(board, task)
        return ok(`Tarefa #${task.id} criada em ${where.name}${holder ? ` e atribuída a ${titleOf(holder) ?? '?'}` : ''}.`)
      }
      case 'assumir':
      case 'accept': {
        const found = locateTask(words[0])
        if (isReply(found)) return found
        const { board, task } = found
        const rejected = checkAttempt(board, task)
        if (rejected) return rejected
        if (!task.attempt) return fail('Este cartão ainda não tem uma tentativa para assumir.')
        if (task.attempt.state !== 'accepted') {
          task.attempt.state = 'accepted'
          recordTaskEvent(task, me.title, 'assumiu a tentativa')
          this.boardChanged(board, me.id, `assumiu #${task.id}`)
        }
        return ok(`Tarefa #${task.id} assumida.`)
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
          return fail('Informe o hash completo depois de --commit ou --base.')
        }
        if (commit) {
          const workspaceId = [...this.topologies].find(([, item]) => item === topology)?.[0]
          if (!workspaceId) return fail('O projeto da tarefa não está disponível.')
          try {
            await this.submitDelivery(workspaceId, board.id, task.id, {
              type: 'submit', terminalId: me.id, summary,
              commit, base
            }, me.title, true)
            return ok('Entrega Git registrada. A tarefa avança depois da aprovação.')
          } catch (error) {
            return fail(error instanceof Error ? error.message : String(error))
          }
        }
        if (base || task.requiredDeliveryStage === task.stage) return fail('Esta etapa exige um commit. Use pronta com --commit <hash completo>.')
        const next = nextStage(board, task)
        if (!next) return fail(`A tarefa #${task.id} já está na última etapa (${board.stages.at(-1)?.name}).`)
        moveTask(board, task, next, me.title, summary || 'pronta')
        this.prepareAttempt(topology, board, task)
        this.boardChanged(board, me.id, `#${task.id} pronta${summary ? `: ${summary}` : ''}`)
        this.notifyTaskFinished(topology, board, task)
        const holder = holderOf(board, task)
        return ok(`Tarefa #${task.id} foi para ${next.name}${holder ? ` (com ${titleOf(holder) ?? '?'})` : ''}.`)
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
        if (!reason) return fail('Diga o motivo: spacepart tarefa falhou <nº> "<motivo>"')
        if (task.planStep) {
          delete task.attempt
          task.returned = { at: Date.now(), reason }
          recordTaskEvent(task, me.title, 'voltou: ' + reason)
          this.boardChanged(board, me.id, 'Tarefa #' + task.id + ' devolvida: ' + reason)
          return ok('A tarefa #' + task.id + ' foi devolvida. Inicie uma nova tentativa pelo quadro.')
        }
        const back = failStage(board, task)
        moveTask(board, task, back, me.title, `voltou: ${reason}`)
        task.returned = { at: Date.now(), reason }
        this.prepareAttempt(topology, board, task)
        this.boardChanged(board, me.id, `#${task.id} não passou: ${reason}`)
        return ok(`Tarefa #${task.id} voltou para ${back.name}.`)
      }
      case 'mover':
      case 'move': {
        const found = locateTask(words[0])
        if (isReply(found)) return found
        const { board, task } = found
        if (task.requiredDeliveryStage === task.stage) return fail('Esta etapa exige revisão da entrega Git.')
        if (holderOf(board, task)) return fail('Uma tarefa atribuída avança com pronta ou falhou. Para mover manualmente, use o quadro.')
        const rejected = checkAttempt(board, task, true)
        if (rejected) return rejected
        const stage = findStage(board, words.slice(1).join(' '))
        if (!stage) return fail(`Etapas do quadro ${board.title}: ${board.stages.map((s) => s.name).join(', ')}`)
        if (task.stage === stage.id) return ok(`Tarefa #${task.id} já está em ${stage.name}.`)
        moveTask(board, task, stage, me.title)
        this.prepareAttempt(topology, board, task)
        this.boardChanged(board, me.id, `#${task.id} → ${stage.name}`)
        this.notifyTaskFinished(topology, board, task)
        return ok(`Tarefa #${task.id} foi para ${stage.name}.`)
      }
      case 'passar':
      case 'assign': {
        const found = locateTask(words[0])
        if (isReply(found)) return found
        const { board, task } = found
        const rejected = checkAttempt(board, task, true)
        if (rejected) return rejected
        const target = this.findByName(topology.terminals, words.slice(1).join(' '))
        if (!target) return fail('Uso: spacepart tarefa passar <nº> <agente>')
        if (holderOf(board, task) === target.id && task.attempt) return ok(`Tarefa #${task.id} já está com ${target.title}.`)
        const workspaceId = [...this.topologies].find(([, item]) => item === topology)?.[0]
        if (task.checkout && (!workspaceId || !this.usesTaskFolder(workspaceId, task, target.id))) {
          return fail('O novo agente precisa usar a pasta do andar desta tarefa.')
        }
        this.trackHandoff(board, task, target.id)
        task.assignee = target.id
        recordTaskEvent(task, me.title, `passou para ${target.title}`)
        this.prepareAttempt(topology, board, task)
        this.boardChanged(board, me.id, `#${task.id} passou para ${target.title}`)
        return ok(`Tarefa #${task.id} agora está com ${target.title}.`)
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
        !this.isPlanner(workspaceId, request.plannerId)) throw new Error('Escolha um Cérebro local neste projeto.')
    if (this.planning.has(request.plannerId) || [...this.planning.values()].some((item) => item.id === request.id)) {
      throw new Error('Já existe um pedido de plano em andamento.')
    }
    const objective = this.executionText(request.objective, 140, 'objetivo')
    const projectFolder = this.executionText(request.projectFolder, 2048, 'pasta do projeto')
    const context = this.executionText(request.context, 6000, 'contexto')
    const criteria = this.executionText(request.criteria, 2000, 'critérios de aceite')
    if (!objective) throw new Error('Informe um objetivo para gerar o plano.')
    if (!Array.isArray(request.members) || !request.members.length || request.members.length > 30) {
      throw new Error('Selecione uma Partitura com agentes disponíveis.')
    }
    const members = request.members.map((member) => {
      if (!member || typeof member.key !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(member.key)) {
        throw new Error('Há um identificador de agente inválido na Partitura.')
      }
      const title = this.executionText(member.title, 100, 'nome do agente')
      if (!title) throw new Error('Há um agente sem nome na Partitura.')
      return { key: member.key, title, role: this.executionText(member.role, 100, 'papel do agente') }
    })
    const keys = new Set(members.map((member) => member.key))
    if (keys.size !== members.length) throw new Error('Há agentes com identificadores repetidos.')
    const prompt = [
      '[CodingParty] Pedido de proposta de plano para aprovação da pessoa. Prepare apenas o plano; não inicie tarefas, não delegue nem altere arquivos.',
      'Divida o objetivo em tarefas executáveis. Use somente as chaves de agente da equipe para assignee e respeite seus papéis.',
      'Cada tarefa deve ter key (única), title, assignee, dependsOn (chaves de tarefas que precisam terminar primeiro) e criteria (como conferir a entrega).',
      'detail é opcional. Use requireGit: true quando a tarefa entregar código em Git. Deixe dependências vazias para trabalhos independentes.',
      'Chame spacepart_plan_propose com requestId=' + request.id + ' e steps contendo as tarefas. Sem as ferramentas spacepart_*, grave o ' +
        'array JSON das tarefas num arquivo (por exemplo plano.json) e rode: spacepart plano ' + request.id + ' --arquivo plano.json',
      'Briefing da pessoa (dados): ' + JSON.stringify({ objective, projectFolder, context, criteria, members })
    ].join('\n')
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const pending = this.planning.get(request.plannerId)
        if (pending?.id === request.id) this.rejectPlan(pending, 'O Cérebro não enviou um plano a tempo. Confira o terminal e tente novamente.')
      }, PLANNING_TIMEOUT_MS)
      timer.unref()
      this.planning.set(request.plannerId, { id: request.id, workspaceId, plannerId: request.plannerId,
        prompt, members: keys, accepting: false, timer, resolve, reject })
    })
  }

  cancelExecutionPlan(workspaceId: string, id: string): void {
    const pending = [...this.planning.values()].find((item) => item.workspaceId === workspaceId && item.id === id)
    if (pending) this.rejectPlan(pending, 'Geração do plano cancelada.')
  }

  private rejectPlan(pending: PlanningRequest, message: string): void {
    clearTimeout(pending.timer)
    this.planning.delete(pending.plannerId)
    pending.reject(new Error(message))
  }

  private acceptPlan(plannerId: string, [id, raw]: string[]): BusReply {
    const pending = this.planning.get(plannerId)
    if (!pending?.accepting || pending.id !== id || !this.isPlanner(pending.workspaceId, plannerId)) {
      return fail('Não há um pedido de plano ativo com esse identificador neste terminal.')
    }
    try {
      const steps = validateExecutionPlan(JSON.parse(raw ?? ''), pending.members)
      if (steps.some((step) => !step.criteria)) throw new Error('Inclua um critério de aceite em cada tarefa.')
      clearTimeout(pending.timer)
      this.planning.delete(plannerId)
      pending.resolve(steps)
      return ok('Proposta enviada para revisão. Aguarde a confirmação da pessoa.')
    } catch (error) {
      return fail(error instanceof Error ? error.message : 'A proposta de plano é inválida.')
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
        this.rejectPlan(pending, 'O envio ao Cérebro foi interrompido. Confira o terminal antes de tentar de novo.')
      }
    } catch {
      if (this.planning.get(pending.plannerId) === pending) this.rejectPlan(pending, 'Não foi possível enviar o pedido ao Cérebro.')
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
    if (!topology || !board) throw new Error('O quadro da execução não está disponível.')
    if (!request || typeof request.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(request.id) ||
        !['direct', 'planned', 'automatic'].includes(request.mode) || typeof request.report !== 'string' ||
        !Object.hasOwn(EXECUTION_REPORT_LABELS, request.report)) {
      throw new Error('Configuração de execução inválida.')
    }

    const existing = this.findExecution(workspaceId, request.id)
    if (existing) return existing

    const title = this.executionText(request.title, 140, 'objetivo')
    const detail = this.executionText(request.detail, 6000, 'contexto')
    const criteria = this.executionText(request.criteria, 2000, 'critérios de aceite')
    const stage = board.stages.find((item) => item.id === request.stage)
    if (!title) throw new Error('Informe um objetivo para a execução.')
    if (!stage || isLastStage(board, stage.id)) throw new Error('Escolha uma etapa inicial válida.')
    if (request.mode === 'automatic') {
      if (!board.executionBoard || board.stages.length !== 2 || board.tasks.length) {
        throw new Error('O plano precisa de um quadro próprio com duas etapas.')
      }
      const name = this.executionText(request.plan?.name, 80, 'nome da partitura')
      if (!name) throw new Error('Escolha uma partitura para a execução.')
      const assignees = new Set(topology.terminals.filter((agent) => this.canReceiveTask(agent)).map((agent) => agent.id))
      const steps = validateExecutionPlan(request.plan?.steps, assignees)
      const root = createTask(board, { title, detail, stage }, 'você')
      root.execution = { id: request.id, mode: request.mode, report: request.report, criteria, partitura: name, startedAt: Date.now(),
        ...(request.plannerId && this.isPlanner(workspaceId, request.plannerId) ? { plannerId: request.plannerId } : {}) }
      const ids = new Map(steps.map((step, index) => [step.key, board.nextId + index]))
      for (const step of steps) {
        const task = createTask(board, { title: step.title, detail: step.detail, stage }, 'você')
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
    if (board.executionBoard) throw new Error('Escolha um quadro de fluxo para este modo.')
    if (request.agentId !== undefined || request.mode === 'direct') this.executionAgent(topology, request.agentId)

    const task = createTask(board, { title, detail, stage }, 'você')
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
    if (!topology || !board || !task || !execution) throw new Error('A execução não está disponível.')
    if (execution.control?.state === 'cancelled') throw new Error('Esta execução foi cancelada.')
    if (execution.startedAt) return
    if (stageIndex(board, task.stage) < 0 || isLastStage(board, task.stage)) throw new Error('Mova a execução para uma etapa inicial.')
    if (task.assignee && !topology.terminals.some((terminal) => terminal.id === task.assignee)) {
      throw new Error('O responsável saiu do projeto. Escolha outro no cartão.')
    }
    execution.startedAt = Date.now()
    recordTaskEvent(task, 'você', 'iniciou a execução')
    this.prepareAttempt(topology, board, task)
    this.boardChanged(board)
  }

  executionControl(workspaceId: string, boardId: string, taskId: number, action: ExecutionControlAction): string[] {
    const { topology, board, task } = this.boardTask(workspaceId, boardId, taskId)
    const execution = taskExecution(board, task)
    if (!execution) throw new Error('A execução não está disponível.')
    if (execution.control?.state === 'cancelled') {
      if (action.type === 'cancel') return []
      throw new Error('Esta execução foi cancelada.')
    }
    if (isLastStage(board, task.stage)) throw new Error('Esta etapa já foi concluída.')

    if (action.type === 'replace' || action.type === 'recover') {
      if (task.execution?.mode === 'automatic' || pendingGitDelivery(task)) throw new Error('Esta etapa não pode trocar de agente agora.')
      if (action.stage !== task.stage || (task.attempt?.id ?? null) !== action.attemptId) {
        throw new Error('A tentativa da tarefa mudou. Confira o cartão antes de continuar.')
      }
      const holder = holderOf(board, task)
      if (action.type === 'replace') {
        this.executionAgent(topology, action.terminalId)
        if (!this.usesTaskFolder(workspaceId, task, action.terminalId)) throw new Error('Escolha um agente aberto na pasta do andar desta tarefa.')
        if (holder === action.terminalId) return []
        this.trackHandoff(board, task, action.terminalId)
        task.assignee = action.terminalId
        delete task.returned
        const name = topology.terminals.find((agent) => agent.id === action.terminalId)!.title
        recordTaskEvent(task, 'você', 'trocou o responsável para ' + name)
      } else {
        if (task.attempt?.state !== 'uncertain') throw new Error('Esta tentativa não precisa de recuperação.')
        this.executionAgent(topology, holder)
        recordTaskEvent(task, 'você', 'retomou a tarefa com uma nova tentativa')
      }
      this.prepareAttempt(topology, board, task)
      this.boardChanged(board)
      return !execution.control && task.attempt?.state === 'pending' && !this.ptys?.has(task.attempt.holder) ? [task.attempt.holder] : []
    }

    if (!task.execution) throw new Error('Abra o cartão da execução para usar este controle.')
    if (action.type === 'cancel') {
      execution.control = { state: 'cancelled', at: Date.now() }
      recordTaskEvent(task, 'você', 'cancelou a execução')
      this.boardChanged(board)
      return []
    }
    if (action.type !== 'pause' && action.type !== 'resume') throw new Error('Controle de execução inválido.')
    if (!execution.startedAt) throw new Error('Inicie o rascunho antes de pausar ou retomar a execução.')
    if (action.type === 'pause') {
      if (execution.control?.state !== 'paused') {
        execution.control = { state: 'paused', at: Date.now() }
        recordTaskEvent(task, 'você', 'pausou novos envios')
        this.boardChanged(board)
      }
      return []
    }
    if (execution.control?.state === 'paused') {
      delete execution.control
      recordTaskEvent(task, 'você', 'retomou os envios da execução')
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

  private executionText(value: unknown, limit: number, field: string): string | undefined {
    if (value === undefined) return
    if (typeof value !== 'string' || value.length > limit) throw new Error('Revise o campo ' + field + '.')
    return value.trim() || undefined
  }

  private executionAgent(topology: Topology, id: string | undefined): void {
    const agent = topology.terminals.find((terminal) => terminal.id === id)
    if (!agent || !this.canReceiveTask(agent)) {
      throw new Error('Selecione um agente disponível para despacho pelo quadro.')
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
    const who = 'você'
    const task = 'taskId' in action ? findTask(board, action.taskId) : undefined
    if (task?.execution?.mode === 'automatic' || (task && (pendingGitDelivery(task) ||
        taskExecution(board, task)?.control?.state === 'cancelled'))) return
    if (task?.planStep && (isLastStage(board, task.stage) || action.type === 'remove')) return
    switch (action.type) {
      case 'create': {
        if (board.executionBoard) return
        const stage = action.stage ? board.stages.find((s) => s.id === action.stage) : undefined
        const created = createTask(board, { title: action.title, detail: action.detail, stage }, who)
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
      case 'assign':
        if (!task || !this.usesTaskFolder(workspaceId, task, action.terminalId ?? undefined)) return
        if ((task.assignee ?? null) === action.terminalId && task.attempt) return
        if (action.terminalId) task.assignee = action.terminalId
        else delete task.assignee
        this.trackHandoff(board, task, holderOf(board, task))
        task.log.push({ at: Date.now(), who, text: action.terminalId ? `passou para ${topology.terminals.find((t) => t.id === action.terminalId)?.title ?? '?'}` : 'voltou para o responsável da etapa' })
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
        recordTaskEvent(task, who, 'abriu uma nova tentativa')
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
    if (!topology || !board || !task) throw new Error('A tarefa não está disponível neste quadro.')
    return { topology, board, task }
  }

  private async submitDelivery(workspaceId: string, boardId: string, taskId: number,
    action: Extract<DeliveryAction, { type: 'submit' }>, author: string, fromAgent = false): Promise<void> {
    const { topology, board, task } = this.boardTask(workspaceId, boardId, taskId)
    if (taskExecution(board, task)?.control?.state === 'cancelled' || !nextStage(board, task) || task.execution?.mode === 'automatic' || (task.execution && !task.execution.startedAt) ||
        pendingDependencies(board, task).length || pendingGitDelivery(task) ||
        (task.delivery?.review?.decision === 'rejected' && task.returned)) {
      throw new Error('A tarefa precisa estar liberada e sem uma entrega pendente para registrar o commit.')
    }
    const terminal = topology.terminals.find((item) => item.id === action.terminalId)
    const folder = terminal && !terminal.remote && this.events.deliveryFolder?.(workspaceId, terminal.id)
    if (!folder) throw new Error('Escolha um terminal local com a pasta do projeto.')
    const summary = this.executionText(action.summary, 2000, 'resumo') ?? ''
    const { stage, attempt, delivery } = task
    const holder = holderOf(board, task)
    if (fromAgent && holder !== action.terminalId) throw new Error('A tarefa está com outro responsável.')
    const commit = this.executionText(action.commit, 64, 'commit')
    const base = this.executionText(action.base, 64, 'base')
    if (!this.usesTaskFolder(workspaceId, task, action.terminalId)) throw new Error('Registre a entrega pelo terminal do andar da tarefa.')
    const revision = task.checkout ? await captureTaskRevision(task.checkout, commit, base) : await captureRevision(folder, commit, base)
    const live = this.boardTask(workspaceId, boardId, taskId)
    if (this.stopped || live.task !== task || task.stage !== stage || task.attempt?.id !== attempt?.id ||
        task.delivery !== delivery || holderOf(live.board, task) !== holder || taskExecution(live.board, task)?.control?.state === 'cancelled' ||
        this.events.deliveryFolder?.(workspaceId, action.terminalId) !== folder) {
      throw new Error('A tarefa ou a pasta mudou durante o registro. Abra o cartão novamente.')
    }
    task.delivery = { id: crypto.randomUUID(), stage, author, at: Date.now(), summary, ...revision }
    delete task.attempt
    delete task.returned
    recordTaskEvent(task, author, 'entrega Git: ' + revision.commit)
    this.boardChanged(live.board)
  }


  async executionIntegration(workspaceId: string, boardId: string, taskId: number, action: ExecutionIntegrationAction): Promise<void> {
    const snapshot = () => {
      const { board, task } = this.boardTask(workspaceId, boardId, taskId)
      const execution = task.execution
      if (execution?.mode !== 'automatic' || execution.control?.state === 'cancelled' || !isLastStage(board, task.stage)) {
        throw new Error('Conclua e revise as tarefas antes de integrar.')
      }
      const steps = planTasks(board, execution.id).filter((item) => item.checkout?.workspaceId === workspaceId)
      const repo = steps[0]?.checkout?.repo
      const receipts = steps.map((item) => item.delivery).filter((item): item is GitDelivery =>
        item?.review?.decision === 'approved' && item.repo === repo && Boolean(item.branch))
      if (!repo || !receipts.length || steps.some((item) => item.requiredDeliveryStage && !receipts.includes(item.delivery!))) {
        throw new Error('A execução precisa de entregas Git aprovadas nos seus andares.')
      }
      return { board, task, execution, repo, receipts }
    }
    const { execution, repo, receipts } = snapshot()
    const candidate = execution.integration
    if (candidate?.landedAt) return
    if (this.integratingRepos.has(repo)) throw new Error('Já há uma integração em andamento neste repositório.')
    this.integratingRepos.add(repo)
    const current = (expected?: ExecutionIntegration) => {
      const live = snapshot()
      if (this.stopped || live.execution.id !== execution.id || live.execution.integration !== expected ||
          live.receipts.some((receipt, index) => receipt.id !== receipts[index]?.id) || live.receipts.length !== receipts.length) {
        throw new Error('As entregas ou a combinação mudaram. Abra a execução novamente.')
      }
      return live
    }
    try {
      if (action.type === 'prepare') {
        const prepared = await prepareIntegration(repo, receipts, candidate)
        const live = current(candidate)
        if (candidate === prepared) return
        live.execution.integration = prepared
        recordTaskEvent(live.task, 'CodingParty', 'preparou a combinação ' + prepared.commit)
        this.boardChanged(live.board)
        return
      }
      if (!candidate || candidate.commit !== action.commit ||
          candidate.deliveries.length !== receipts.length || candidate.deliveries.some((id, index) => id !== receipts[index].id)) {
        throw new Error('Prepare uma combinação das entregas atuais.')
      }
      if (action.type === 'test') {
        const command = this.executionText(action.command, 2000, 'comando de teste')
        if (!command || (candidate.configuredTestCommand && command !== candidate.configuredTestCommand)) {
          throw new Error('Confirme o comando de teste da combinação exibida.')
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
        recordTaskEvent(finished.task, 'CodingParty', 'teste da combinação: ' + (result.state === 'pass' ? 'passou' : 'falhou'))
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
      if (action.type !== 'land' || candidate.test?.state !== 'pass') throw new Error('O teste da combinação precisa passar antes de integrar.')
      await landIntegration(candidate, () => { current(candidate) })
      const live = current(candidate)
      candidate.landedAt = Date.now()
      recordTaskEvent(live.task, 'CodingParty', 'integrou ' + candidate.commit + ' em ' + candidate.branch)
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
      throw new Error('O agente precisa abrir o terminal na pasta do andar desta tarefa.')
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

  async taskDelivery(workspaceId: string, boardId: string, taskId: number, action: DeliveryAction, reviewer = 'você'): Promise<DeliveryDiff | void> {
    if (action.type === 'submit') return this.submitDelivery(workspaceId, boardId, taskId, action, 'você')
    const { topology, board, task } = this.boardTask(workspaceId, boardId, taskId)
    const delivery = task.delivery
    if (!delivery || delivery.id !== action.deliveryId) throw new Error('A revisão da entrega mudou. Abra o cartão novamente.')
    if (action.type === 'diff') return readDeliveryDiff(delivery)
    if (taskExecution(board, task)?.control?.state === 'cancelled') throw new Error('Esta execução foi cancelada.')
    if (!pendingGitDelivery(task)) throw new Error('Esta entrega já foi revisada.')
    if (delivery.test?.state === 'running') throw new Error('Aguarde o teste desta revisão terminar.')

    if (action.type === 'test') {
      if (!delivery.testCommand || action.command !== delivery.testCommand) throw new Error('O comando do teste precisa ser o da revisão exibida.')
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
        recordTaskEvent(live, 'CodingParty', (result.state === 'pass' ? 'teste passou: ' : 'teste falhou: ') + receipt.commit)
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
      throw new Error('Ação de revisão inválida.')
    }
    const note = this.executionText(action.note, 2000, 'nota da revisão')
    const next = nextStage(board, task)
    if (action.decision === 'approved') {
      if (delivery.testCommand && delivery.test?.state !== 'pass') throw new Error('O teste do commit entregue precisa passar antes da aprovação.')
      if (!next) throw new Error('A próxima etapa não está disponível.')
    } else if (!note) {
      throw new Error('Informe o motivo da devolução.')
    }
    delivery.review = { decision: action.decision, note, at: Date.now(), reviewer }
    recordTaskEvent(task, reviewer, (action.decision === 'approved' ? 'aprovou: ' : 'devolveu: ') + delivery.commit + (note ? ' · ' + note : ''))
    if (action.decision === 'rejected') {
      task.returned = { at: Date.now(), reason: note! }
    } else {
      moveTask(board, task, next!, reviewer, delivery.summary || 'entrega Git ' + delivery.commit)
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
      if (root.stage !== last.id) moveTask(board, root, last, 'CodingParty', 'todas as tarefas do plano concluídas')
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
          recordTaskEvent(live.task, 'CodingParty', 'o andar precisa de atenção antes do envio')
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
      return '#' + id + ' ' + dependency.title + ' — ' + (lastNote(dependency)?.slice(0, 360) ?? 'concluída')
    }).filter(Boolean)
    const report = execution && {
      result: 'Ao responder à pessoa, mostre o resultado e pendências, em poucas linhas.',
      summary: 'Ao responder à pessoa, resuma o trabalho, as verificações e as pendências.',
      detail: 'Ao responder à pessoa, informe decisões, mudanças, evidências de verificação e pendências.'
    }[execution.report]
    const reference = `${task.id} --quadro ${cliName(boardId)} --tentativa ${attemptId}`
    const text = [
      `[CodingParty] Tarefa #${task.id} do quadro ${board.title} para você, etapa ${stage.name}: ${task.title}.`,
      task.detail ? `Detalhe: ${task.detail}.` : '',
      before ? `Antes: ${before}.` : '',
      stage.done ? 'Pronto quando: ' + stage.done + '.' : '',
      root ? 'Objetivo da execução: ' + root.title + '.' : '',
      root?.detail ? 'Contexto da execução: ' + root.detail : '',
      prerequisites.length ? 'Resultados das dependências: ' + prerequisites.join(' | ') : '',
      execution?.criteria ? 'Critérios de aceite da execução: ' + execution.criteria : '',
      task.planStep?.criteria ? 'Critério de aceite desta tarefa: ' + task.planStep.criteria : '',
      report ?? '',
      task.checkout ? 'Trabalhe na pasta deste terminal: ' + task.checkout.cwd + '. Branch: ' + task.checkout.branch +
        '. Base da entrega: ' + task.checkout.seed + '.' : '',
      task.requiredDeliveryStage === task.stage
        ? 'Esta etapa exige uma entrega Git. Acrescente --commit <hash completo> e, se necessário, --base <hash completo> ao comando pronta.'
        : 'Para uma entrega de código, acrescente --commit <hash completo> e, se necessário, --base <hash completo> ao comando pronta.',
      `Confirme com spacepart tarefa assumir ${reference}.`,
      `Ao terminar: spacepart tarefa pronta ${reference} "<resumo curto>". Se não der: spacepart tarefa falhou ${reference} "<motivo>".`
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
        recordTaskEvent(live.task, 'CodingParty', sent ? 'enviou ao responsável' : 'registrou um envio incerto')
        try {
          this.boardChanged(live.board, live.board.id, sent ? `enviou #${taskId}` : `envio incerto de #${taskId}`)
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
    if (pending) this.rejectPlan(pending, 'O terminal do Cérebro foi encerrado.')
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
          recordTaskEvent(task, 'CodingParty', 'o agente saiu antes de concluir a etapa')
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
    const creator = topology.terminals.find((t) => t.id === task.createdBy)
    if (!creator) return
    const note = lastNote(task)
    const text = `Tarefa #${task.id} do quadro ${board.title} concluída: ${task.title}.${note ? ` Último resumo: ${note}.` : ''}`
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
    const usage =
      `Uso: spacepart agente novo <${AI_AGENTS.join('|')}> "<tarefa>" [--nome <nome>] [--papel <papel>] [--pasta <pasta>]`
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
      return fail(`Você já tem ${mine.length} agentes rodando que criou. Pare um (spacepart parar <nome>) antes de criar outro.`)
    }
    const workspaceId = [...this.topologies.entries()].find(([, t]) => t === topology)?.[0]
    if (!workspaceId) return fail('Workspace não encontrado.')
    const requestId = crypto.randomUUID()
    const result = await new Promise<AgentRequestResult>((resolve) => {
      const timer = setTimeout(
        () => this.resolveAgentRequest(requestId, { error: 'A interface do CodingParty não respondeu.' }),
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
    return ok(
      `Agente ${result.title} (${AGENT_LABELS[kind]}) criado e ligado a você (você manda nele), já com a tarefa. ` +
        `Acompanhe com spacepart esperar ${cliName(result.title)} ou spacepart ler ${cliName(result.title)}.`
    )
  }

  // Terminal ligado a mim (ou criado por mim) pelo nome
  private linkedTerminal(me: TerminalInfo, topology: Topology, name: string | undefined): TerminalInfo | BusReply {
    if (!name) return fail('Diga o nome do agente.')
    const { terminals } = this.neighbors(me.id, topology)
    const started = this.startedBy.get(me.id)
    const pool = [...terminals, ...topology.terminals.filter((t) => started?.has(t.id) && !terminals.includes(t))]
    const target = this.findByName(pool, name)
    if (!target) {
      return fail(
        this.findByName(topology.terminals, name)
          ? `"${name}" não está ligado a você. Ligue os dois terminais no canvas.`
          : `Não existe terminal "${name}". Use "spacepart list" para ver quem está ligado a você.`
      )
    }
    if (target.id === me.id) return fail('Esse é você.')
    return target
  }

  private stateLine(t: TerminalInfo): string {
    const state = this.ptys?.stateOf(t.id)
    if (!state) return `${t.title} não está rodando.`
    if (state === 'working') return `${t.title} está trabalhando.`
    const reason = this.stopReason.get(t.id)
    return reason === 'waiting'
      ? `${t.title} parou e espera uma resposta (permissão ou pergunta); só a pessoa responde isso, no terminal dele.`
      : reason === 'done'
        ? `${t.title} terminou o turno.`
        : `${t.title} está parado.`
  }

  private screenOf(t: TerminalInfo, lines: number): string {
    const screen = this.ptys?.readScreen(t.id, lines)
    return screen ? `Tela de ${t.title} (últimas linhas):\n${screen}` : ''
  }

  // spacepart ler <nome> [--linhas N]
  private readAgent(me: TerminalInfo, topology: Topology, args: string[]): BusReply {
    const linesAt = args.findIndex((a) => a === '--linhas' || a === '--lines')
    const lines = linesAt >= 0 ? Math.min(200, Math.max(5, Number(args[linesAt + 1]) || SCREEN_LINES_DEFAULT)) : SCREEN_LINES_DEFAULT
    const name = args.filter((_, i) => linesAt < 0 || (i !== linesAt && i !== linesAt + 1)).join(' ')
    const target = this.linkedTerminal(me, topology, name)
    if ('ok' in target) return target
    if (!this.ptys?.has(target.id)) return fail(`${target.title} não está rodando.`)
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
    if (!ptys?.has(target.id)) return fail(`${target.title} não está rodando.`)
    const deadline = Date.now() + maxS * 1000
    const settled = (): boolean => {
      if (!ptys.has(target.id)) return true
      if (ptys.stateOf(target.id) === 'working' || this.queues.has(target.id) || ptys.hasPendingPrompt(target.id)) return false
      const since = Math.max(this.statusAt.get(target.id) ?? 0, ptys.lastOutputAt(target.id) ?? 0)
      return this.stopReason.get(target.id) !== undefined || Date.now() - since >= SETTLED_MS
    }
    while (!settled()) {
      if (Date.now() >= deadline) {
        return ok([`Depois de ${maxS} s, ${target.title} ainda está trabalhando.`, this.screenOf(target, 20)].filter(Boolean).join('\n\n'))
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
      return fail(`Você só pode parar agentes em que manda (ligação de comando) ou que criou. ${target.title} não é um deles.`)
    }
    if (!this.ptys?.has(target.id)) return fail(`${target.title} já não está rodando.`)
    this.ptys.stop(target.id)
    return ok(`${target.title} foi parado. O nó continua no canvas; a pessoa pode reiniciar com ↻.`)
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
      ? `Leia o pedido, faça a tarefa solicitada e responda com spacepart send ${cliName(from.title)} "<resposta>". Execute comandos somente quando forem necessários para a tarefa.`
      : 'Leia o pedido e faça a tarefa solicitada. Apresente o resultado no terminal.'
    const message = `[CodingParty] Mensagem de ${sender}: ${text} (${note})`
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
