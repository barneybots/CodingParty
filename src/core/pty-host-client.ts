import { fork, type ChildProcess } from 'node:child_process'
import os from 'node:os'

// O lado do app: conversa com o processo dos terminais (pty-host.ts) e mostra cada terminal como
// um objeto comum. O processo abre junto com o app e, se cair, abre de novo no próximo terminal.

export interface ProcessOptions {
  name: string
  cols: number
  rows: number
  cwd: string
  env: Record<string, string>
}

export interface Disposable {
  dispose(): void
}

export interface TerminalProcess {
  // Termina quando o programa abriu; falha se ele não abriu
  started?: Promise<void>
  onData(cb: (data: string) => void): Disposable
  // lost: o processo dos terminais caiu (o programa não saiu por conta própria)
  onExit(cb: (event: { exitCode: number; lost?: boolean }) => void): Disposable
  write(data: string): void
  resize(cols: number, rows: number): void
  pause(): void
  resume(): void
  kill(): void
}

export type StartProcess = (file: string, args: string[], options: ProcessOptions) => TerminalProcess

export type HostRequest =
  | { type: 'spawn'; n: number; file: string; args: string[]; options: ProcessOptions }
  | { type: 'write'; n: number; data: string }
  | { type: 'resize'; n: number; cols: number; rows: number }
  | { type: 'pause' | 'resume' | 'kill'; n: number }

export type HostEvent =
  | { type: 'started'; n: number }
  | { type: 'failed'; n: number; error: string }
  | { type: 'data'; items: [n: number, data: string][] }
  | { type: 'exit'; n: number; exitCode: number }

class Hosted implements TerminalProcess {
  readonly started: Promise<void>
  settle!: { resolve(): void; reject(err: Error): void }
  private dataListeners = new Set<(data: string) => void>()
  private exitListeners = new Set<(event: { exitCode: number; lost?: boolean }) => void>()

  constructor(
    private n: number,
    private post: (request: HostRequest) => void
  ) {
    this.started = new Promise((resolve, reject) => (this.settle = { resolve, reject }))
    // Quem encerra um terminal antes de ele abrir não espera mais a resposta
    this.started.catch(() => undefined)
  }

  onData(cb: (data: string) => void): Disposable {
    this.dataListeners.add(cb)
    return { dispose: () => this.dataListeners.delete(cb) }
  }

  onExit(cb: (event: { exitCode: number; lost?: boolean }) => void): Disposable {
    this.exitListeners.add(cb)
    return { dispose: () => this.exitListeners.delete(cb) }
  }

  emitData(data: string): void {
    for (const cb of [...this.dataListeners]) cb(data)
  }

  emitExit(event: { exitCode: number; lost?: boolean }): void {
    for (const cb of [...this.exitListeners]) cb(event)
  }

  write(data: string): void {
    this.post({ type: 'write', n: this.n, data })
  }

  resize(cols: number, rows: number): void {
    this.post({ type: 'resize', n: this.n, cols, rows })
  }

  pause(): void {
    this.post({ type: 'pause', n: this.n })
  }

  resume(): void {
    this.post({ type: 'resume', n: this.n })
  }

  kill(): void {
    this.post({ type: 'kill', n: this.n })
  }
}

export class PtyHostClient {
  private child?: ChildProcess
  private processes = new Map<number, Hosted>()
  private next = 1
  private stopped = false

  // file: o pty-host.js compilado
  constructor(private file: string) {}

  // Deixa o processo pronto antes do primeiro terminal
  start(): void {
    this.connect()
  }

  readonly spawn: StartProcess = (file, args, options) => {
    const child = this.connect()
    const n = this.next++
    const hosted = new Hosted(n, (request) => this.post(child, request))
    this.processes.set(n, hosted)
    this.post(child, { type: 'spawn', n, file, args, options })
    return hosted
  }

  // Fechar o app: o processo dos terminais percebe, encerra os programas e sai sozinho
  stop(): void {
    this.stopped = true
    if (this.child?.connected) this.child.disconnect()
  }

  private post(child: ChildProcess, request: HostRequest): void {
    // Sem o callback, um envio logo depois de uma queda viraria um erro solto no app
    if (child.connected) child.send(request, () => undefined)
  }

  private connect(): ChildProcess {
    if (this.child) return this.child
    if (this.stopped) throw new Error('O app está fechando.')
    const child = fork(this.file, [], {
      // Fora da pasta do app e dos projetos, para não segurar nenhuma delas
      cwd: os.homedir(),
      // O CodingParty.exe roda como Node puro. Os terminais não recebem isto: o ambiente deles vai em cada pedido
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      execArgv: [],
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      windowsHide: true
    })
    this.child = child
    child.stderr?.on('data', (text: Buffer) => console.error('[terminais]', text.toString().trimEnd()))
    child.on('message', (event) => this.receive(event as HostEvent))
    let gone = false
    const lost = (reason: unknown): void => {
      if (gone) return
      gone = true
      this.child = undefined
      const processes = [...this.processes.values()]
      this.processes.clear()
      if (this.stopped) return
      console.error('O processo dos terminais caiu:', reason)
      for (const hosted of processes) {
        hosted.emitExit({ exitCode: -1, lost: true })
        hosted.settle.reject(new Error('O processo dos terminais caiu.'))
      }
    }
    child.on('exit', (code, signal) => lost(signal ?? code))
    child.on('error', lost)
    return child
  }

  private receive(event: HostEvent): void {
    if (event.type === 'data') {
      for (const [n, data] of event.items) this.processes.get(n)?.emitData(data)
      return
    }
    const hosted = this.processes.get(event.n)
    if (!hosted) return
    if (event.type === 'started') return hosted.settle.resolve()
    this.processes.delete(event.n)
    if (event.type === 'failed') hosted.settle.reject(new Error(event.error))
    else hosted.emitExit({ exitCode: event.exitCode })
  }
}
