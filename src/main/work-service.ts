import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentKind, Prefs, TerminalNodeData, WorkspaceFile, WorkspaceMeta } from '@shared/ipc'
import type { WorkApi, WorkEvent } from '@shared/work'
import { t } from '@shared/i18n'
import type { ProjectEngine } from '../core/engine'
import { claudeLine, ConversationReader, Script } from '../core/conversation'
import { isAsking } from '../core/screen-question'
import { AgentLink } from './agent-link'
import { Changes } from './changes'
import type { AgentBus } from './bus'
import { claudeTranscript, type PtyManager, type SpawnContext } from './pty-manager'
import { SendQueue } from './queue'
import { Snapshots } from './snapshots'
import { pastTalks, Talks } from './talks'
import { readLimits } from './usage-report'
import { Connections, fileStamp, findFiles, listModels, readTextFile, RunCommands, writeTextFile } from './workshop'

// O que a tela pede ao motor sobre as conversas (ver shared/work.ts), num lugar só.

const LIMIT = /\b(hit|reached) (your|the) [^\n]{0,30}limit\b|\blimit reached\b|\b(usage|session|weekly) limit (reached|exceeded)\b|\bout of (extra )?usage\b/i
// A foto costuma levar bem menos; numa pasta grande, o pedido não fica esperando
const SNAPSHOT_WAIT_MS = 4000
const STOP_LOOK_MS = 400
const RESUME_LOOK_MS = 20_000

export interface WorkDeps {
  dir: string
  bus: AgentBus
  engine: ProjectEngine
  ptys(): PtyManager
  context(): SpawnContext
  prefs(): Prefs
  list(): WorkspaceMeta[]
  read(workspaceId: string): WorkspaceFile | null
  emit(event: WorkEvent): void
  openWindow(workspaceId: string, id: string): void
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export class WorkService {
  readonly link: AgentLink
  readonly queue: SendQueue
  private snapshots: Snapshots
  private changes: Changes
  private talks: Talks
  private runs: RunCommands
  readonly connections: Connections
  private past = new ConversationReader()
  private resumes: Record<string, { at: number; workspaceId: string }> = {}
  private resumeFile: string
  private timer: ReturnType<typeof setInterval>
  // Quando cada um parou
  private stopped = new Map<string, number>()
  private lastFork = { at: 0, map: new Map<string, string>() }

  constructor(private deps: WorkDeps) {
    const at = (name: string): string => join(deps.dir, name)
    this.link = new AgentLink({
      tokenFor: (id) => deps.bus.tokenFor(id),
      live: (id, text) => deps.emit({ type: 'live', id, text }),
      asksChanged: (asks) => deps.emit({ type: 'asks', asks }),
      waiting: (id, waiting) => (waiting ? deps.ptys().applySignal(id, 'waiting') : deps.ptys().answered(id))
    })
    this.queue = new SendQueue(at('fila.json'), {
      free: (id) => Date.now() - (this.stopped.get(id) ?? 0) > STOP_LOOK_MS * 2 && deps.ptys().canDispatchTask(id) && !this.link.asks().some((ask) => ask.agentId === id),
      submit: (id, text) => this.submit(id, text),
      changed: (id, items) => deps.emit({ type: 'queue', id, items })
    })
    this.snapshots = new Snapshots(at('fotos'))
    this.changes = new Changes(this.snapshots)
    this.runs = new RunCommands(at('executar.json'))
    this.connections = new Connections(at('conexoes.json'))
    this.talks = new Talks({
      list: deps.list, read: deps.read,
      source: (id, data) => {
        const ref = deps.ptys().sourceOf(id, data.kind, data.cwd)
        return data.kind === 'opencode' ? { kind: data.kind, ref } : { kind: data.kind, file: ref }
      }
    })
    this.resumeFile = at('retomar.json')
    try {
      if (existsSync(this.resumeFile)) this.resumes = JSON.parse(readFileSync(this.resumeFile, 'utf8'))
    } catch {
      // ilegível: ninguém retoma sozinho
    }
    this.timer = setInterval(() => void this.resumeDue(), RESUME_LOOK_MS)
  }

  stop(): void {
    clearInterval(this.timer)
    this.queue.stop()
    this.link.stop()
  }

  forkOf = (id: string): string | undefined => {
    // Lido do projeto; quem abre um agente pergunta várias vezes seguidas
    if (Date.now() - this.lastFork.at > 500) {
      const map = new Map<string, string>()
      for (const { id: workspaceId } of this.deps.list()) for (const node of this.deps.read(workspaceId)?.nodes ?? []) {
        const { forkOf } = node.data as TerminalNodeData
        if (node.type === 'terminal' && forkOf) map.set(node.id, forkOf)
      }
      this.lastFork = { at: Date.now(), map }
    }
    return this.lastFork.map.get(id)
  }

  // ---------- Pedidos ----------

  async snapshot(id: string, folder: string | undefined, text: string): Promise<void> {
    if (!folder || this.deps.prefs().snapshots === false) return
    const shot = this.snapshots.take(id, folder, text).then((taken) => taken && this.deps.emit({ type: 'snapshot', id }))
    await Promise.race([shot, sleep(SNAPSHOT_WAIT_MS)])
  }

  // Um pedido da pessoa: guarda os arquivos como estão e entrega
  async submit(id: string, text: string): Promise<void> {
    const info = this.deps.ptys().infoOf(id)
    if (info && info.kind !== 'shell') await this.snapshot(id, info.cwd, text)
    await this.deps.ptys().submit(id, text)
  }

  // ---------- O que os agentes fazem ----------

  onStatus(id: string, state: 'working' | 'idle', reason?: string): void {
    if (state === 'working') {
      this.queue.started(id)
      // Outra ação dele pode ter andado com a pergunta ainda aberta: confere na tela
      setTimeout(() => {
        const screen = this.deps.ptys().readScreen(id, 40) ?? ''
        if (this.deps.ptys().isWorking(id) && !isAsking(screen, false)) this.link.settled(id, false)
      }, 900)
      return
    }
    if (reason === 'waiting') return
    this.link.settled(id, true)
    const kind = this.deps.ptys().infoOf(id)?.kind
    if (!kind || kind === 'shell') return
    // O fim do texto dele pode chegar um pouco depois do aviso
    this.stopped.set(id, Date.now())
    setTimeout(() => {
      if (!this.deps.ptys().has(id) || this.deps.ptys().isWorking(id) || !LIMIT.test(this.deps.ptys().readScreen(id, 25) ?? '')) return
      this.queue.hold(id)
      this.deps.emit({ type: 'limit', id, at: this.limitEnd(kind) })
    }, STOP_LOOK_MS)
  }

  onExit(id: string): void {
    this.link.settled(id, true)
  }

  // Quando o limite que acabou volta (0: não sei)
  private limitEnd(kind: AgentKind): number {
    const windows = readLimits().find((one) => one.kind === kind)?.windows ?? []
    return Math.max(0, ...windows.filter((one) => one.usedPercent >= 95 && (one.resetsAt ?? 0) > Date.now()).map((one) => one.resetsAt!))
  }

  private async resumeDue(): Promise<void> {
    for (const [id, { at, workspaceId }] of Object.entries(this.resumes)) {
      if (Date.now() < at + 60_000) continue
      const ptys = this.deps.ptys()
      if (ptys.has(id) && !ptys.canDispatchTask(id)) continue
      this.setResume(id, workspaceId)
      try {
        if (ptys.has(id)) await this.submit(id, t('con.limit.goOn'))
        else await this.deps.engine.reopen(id, workspaceId, t('con.limit.goOn'))
      } catch (err) {
        console.error('Não retomou depois do limite:', err)
      }
    }
  }

  private setResume(id: string, workspaceId: string, at?: number): void {
    if (at) this.resumes[id] = { at, workspaceId }
    else delete this.resumes[id]
    writeFileSync(this.resumeFile, JSON.stringify(this.resumes), 'utf8')
  }

  // Corta a conversa do Claude Code antes de um pedido, numa cópia: a original continua guardada
  private cutTalk(id: string, folder: string, text: string, at: number): boolean {
    const sessions = this.deps.context().claudeSessions
    const old = sessions.get(id)
    const file = old && claudeTranscript(folder, old)
    if (!file || !existsSync(file)) return false
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean)
    let best: { index: number; gap: number } | undefined
    lines.forEach((line, index) => {
      if (!line.includes('"type":"user"')) return
      const script = new Script()
      claudeLine(script, JSON.parse(line))
      const [entry] = script.entries
      if (entry?.role !== 'user' || entry.text !== text) return
      const gap = Math.abs(entry.at - at)
      if (!best || gap < best.gap) best = { index, gap }
    })
    if (!best) return false
    const next = randomUUID()
    const kept = lines.slice(0, best.index)
    // Só avisos internos antes do primeiro pedido: começa uma conversa vazia
    if (kept.some((line) => /"type":"(user|assistant)"/.test(line))) {
      writeFileSync(claudeTranscript(folder, next), kept.map((line) => line.replaceAll(`"sessionId":"${old}"`, `"sessionId":"${next}"`)).join('\n') + '\n', 'utf8')
    }
    sessions.set(id, next)
    return true
  }

  private store(kind: AgentKind): SpawnContext['claudeSessions'] | undefined {
    const { claudeSessions, openCodeSessions, codexSessions } = this.deps.context()
    return kind === 'claude' ? claudeSessions : kind === 'opencode' ? openCodeSessions : kind === 'codex' ? codexSessions : undefined
  }

  private kindOf(id: string): { kind: AgentKind; cwd: string } | undefined {
    const running = this.deps.ptys().infoOf(id)
    if (running) return running
    for (const { id: workspaceId } of this.deps.list()) {
      const node = this.deps.read(workspaceId)?.nodes.find((one) => one.id === id && one.type === 'terminal')
      if (node) return node.data as TerminalNodeData
    }
    return undefined
  }

  readonly api: { [K in keyof WorkApi]: (...args: Parameters<WorkApi[K]>) => ReturnType<WorkApi[K]> | Awaited<ReturnType<WorkApi[K]>> } = {
    talks: () => this.talks.list(),
    createTalk: async (workspaceId, data, prompt) => {
      const id = await this.deps.engine.addTalk(workspaceId, data, prompt)
      this.deps.emit({ type: 'talks' })
      return id
    },
    patchTalk: async (workspaceId, id, patch) => {
      this.lastFork.at = 0
      await this.deps.engine.patchTalk(workspaceId, id, patch)
      this.deps.emit({ type: 'talks' })
    },
    removeTalk: async (workspaceId, id) => {
      await this.deps.engine.removeTalk(workspaceId, id)
      this.deps.emit({ type: 'talks' })
    },
    adopt: (id, kind, ref) => this.store(kind)?.set(id, ref),
    refOf: (id) => {
      const me = this.kindOf(id)
      if (!me) return undefined
      return me.kind === 'codex' ? this.deps.ptys().sourceOf(id, me.kind, me.cwd) : this.store(me.kind)?.get(id)
    },
    pastTalks: (folder) => {
      const taken = new Set<string>()
      for (const { talks } of this.talks.list()) for (const { id, data } of talks) {
        const ref = this.store(data.kind)?.get(id)
        if (ref) taken.add(ref)
      }
      return pastTalks(folder, taken)
    },
    readPast: (kind, ref) => {
      const past = kind === 'claude' ? pastTalks(undefined, new Set()).find((one) => one.ref === ref) : undefined
      return this.past.read(kind, past ? claudeTranscript(past.folder, ref) : ref)?.entries ?? []
    },
    searchTalks: (text) => this.talks.search(text),

    queues: () => this.queue.all(),
    queueAdd: (id, item) => this.queue.add(id, item),
    queueSet: (id, items) => this.queue.set(id, items),
    sendNow: (id, text) => this.submit(id, text),

    states: () => this.deps.ptys().list().map(({ id, state }) => ({ id, state, reason: this.deps.bus.reasonOf(id) })),
    asks: () => this.link.asks(),
    answerAsk: (id, answer) => this.link.answer(id, answer),
    live: () => this.link.texts(),
    pressKeys: (id, keys) => this.deps.ptys().userWrite(id, keys),
    setResume: (id, workspaceId, at) => this.setResume(id, workspaceId, at),
    resumes: () => Object.fromEntries(Object.entries(this.resumes).map(([id, { at }]) => [id, at])),

    snapshots: (id) => this.snapshots.list(id),
    previewRewind: (id, snapshot) => this.snapshots.preview(snapshot, (root) => this.deps.ptys().list()
      .filter((other) => other.id !== id && other.kind !== 'shell' && inside(root, this.deps.ptys().infoOf(other.id)?.cwd))
      .map((other) => this.deps.bus.titleOf(other.id) ?? '?')),
    rewindFiles: async (id, snapshot) => {
      const before = await this.snapshots.restore(snapshot, id)
      this.deps.emit({ type: 'snapshot', id })
      return before
    },
    rewindTalk: (id, folder, text, at) => this.cutTalk(id, folder, text, at),

    repo: (folder, scope) => this.changes.state(folder, scope),
    fileDiff: (folder, scope, path) => this.changes.diff(folder, scope, path),
    discard: (folder, paths) => this.changes.discard(folder, paths),
    discardHunk: (folder, patch) => this.changes.discardHunk(folder, patch),
    risky: (folder, paths) => this.changes.risky(folder, paths),
    commit: (folder, message, paths) => this.changes.commit(folder, message, paths),
    push: (folder) => this.changes.push(folder),
    newBranch: (folder, name) => this.changes.newBranch(folder, name),
    pull: (folder) => this.changes.pull(folder),
    openPull: (folder, title, body) => this.changes.openPull(folder, title, body),

    readFile: (path) => readTextFile(path),
    writeFile: (path, text, stamp) => writeTextFile(path, text, stamp),
    fileStamp: (path) => fileStamp(path),
    findFiles: (root, text) => findFiles(root, text),
    models: (kind) => listModels(kind, this.deps.context().findExecutable(kind)),
    runOptions: (folder) => this.runs.options(folder),
    confirmRun: (folder, command) => this.runs.confirm(folder, command),
    connections: (folder) => this.connections.list(folder),
    setConnection: (folder, connection, on) => this.connections.set(folder, connection.kind, connection.name, on),
    openWindow: (workspaceId, id) => this.deps.openWindow(workspaceId, id)
  }
}

const flat = (path: string): string => path.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase()
const inside = (root: string, folder?: string): boolean => Boolean(folder) && `${flat(folder!)}/`.startsWith(`${flat(root)}/`)
