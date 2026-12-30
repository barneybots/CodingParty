import childProcess from 'node:child_process'
import * as pty from 'node-pty'
import { OutputBatch } from './output-batch'
import type { HostEvent, HostRequest } from './pty-host-client'

// Processo separado que abre os terminais de verdade (ver pty-host-client.ts). Se a parte do
// Windows que cuida deles cair, cai só este processo: o app continua aberto e pode religar tudo.

const BATCH_MS = 8
// Ao fechar o app, tempo para o Windows encerrar os programas de cada terminal
const CLOSE_MIN_MS = 1000
const CLOSE_MAX_MS = 4000

// Ao encerrar um terminal, o node-pty abre um ajudante que lista os programas dele. Se o programa já
// saiu, o ajudante termina com um erro que não quer dizer nada: não vai para o registro do app
const fork = childProcess.fork
childProcess.fork = ((file: string, args: string[] = [], options: childProcess.ForkOptions = {}) =>
  fork(file, args, { ...options, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })) as typeof fork

const terminals = new Map<number, pty.IPty>()

const send = (event: HostEvent): void => {
  if (process.connected) process.send!(event)
}

const batch = new OutputBatch<number>(BATCH_MS, (items) => send({ type: 'data', items: items.map(({ key, data }) => [key, data]) }))

function handle(request: HostRequest): void {
  if (request.type === 'spawn') {
    const { n, file, args, options } = request
    try {
      const proc = pty.spawn(file, args, options)
      terminals.set(n, proc)
      proc.onData((data) => batch.push(n, data))
      proc.onExit(({ exitCode }) => {
        terminals.delete(n)
        batch.flush()
        send({ type: 'exit', n, exitCode })
      })
      send({ type: 'started', n })
    } catch (err) {
      send({ type: 'failed', n, error: err instanceof Error ? err.message : String(err) })
    }
    return
  }
  const proc = terminals.get(request.n)
  if (!proc) return
  try {
    if (request.type === 'write') proc.write(request.data)
    else if (request.type === 'resize') proc.resize(request.cols, request.rows)
    else if (request.type === 'pause') proc.pause()
    else if (request.type === 'resume') proc.resume()
    else proc.kill()
  } catch {
    // o programa pode ter acabado de sair
  }
}

process.on('message', handle)

// Um erro num terminal não derruba os outros
process.on('uncaughtException', (err) => console.error('Erro num terminal:', err))

// O app fechou (ou caiu): nenhum agente fica rodando sozinho
process.on('disconnect', () => {
  for (const proc of terminals.values()) {
    try {
      proc.kill()
    } catch {
      // já tinha saído
    }
  }
  const since = Date.now()
  setInterval(() => {
    const passed = Date.now() - since
    if (passed >= CLOSE_MAX_MS || (passed >= CLOSE_MIN_MS && !terminals.size)) process.exit(0)
  }, 100)
})
