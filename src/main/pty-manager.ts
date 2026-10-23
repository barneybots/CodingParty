import { spawnSync } from 'node:child_process'
import os from 'node:os'
import * as pty from 'node-pty'
import type { AgentKind, PtySpawnOptions, PtySpawnResult, PtyStatusEvent, Role } from '@shared/ipc'

interface Listeners {
  data(id: string, data: string, offset: number): void
  exit(id: string, exitCode: number): void
  status(ev: PtyStatusEvent): void
}

export interface SpawnContext {
  env: Record<string, string>
  // Instruções do SpacePart para os agentes (uma linha)
  agentInstructions: string
  // Escreve a configuração MCP do terminal e devolve o caminho do arquivo
  mcpConfigFor(terminalId: string): string
  findRole(id: string | undefined): Role | undefined
}

interface Session {
  proc: pty.IPty
  kind: AgentKind
  workspaceId: string
  disposables: pty.IDisposable[]
  startedAt: number
  // Histórico recente da saída, para redesenhar o terminal ao voltar para ele
  buffer: string
  // Total de caracteres já emitidos (posição no fluxo de saída)
  offset: number
  lastInputAt: number
  lastOutputAt: number
  state: 'working' | 'idle'
  workStartedAt: number
  idleTimer?: ReturnType<typeof setTimeout>
}

const BUFFER_LIMIT = 256 * 1024
// Saída logo depois de uma tecla é eco, não trabalho do agente
const ECHO_WINDOW_MS = 600
// Silêncio que conta como "parou"
const IDLE_AFTER_MS = 3000
// Só avisa se trabalhou pelo menos isso e não está na partida do processo
const MIN_WORK_MS = 2000
const STARTUP_GRACE_MS = 8000
// Intervalo entre colar o texto e apertar Enter: sem ele, alguns agentes tratam
// texto + Enter como uma colagem e não enviam.
const ENTER_DELAY_MS = 150

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

let cachedShell: string | undefined

function resolveShell(): string {
  if (cachedShell) return cachedShell
  const hasPwsh = spawnSync('where', ['pwsh.exe'], { windowsHide: true }).status === 0
  cachedShell = hasPwsh ? 'pwsh.exe' : 'powershell.exe'
  return cachedShell
}

// Aspas simples do PowerShell: só precisa dobrar as aspas internas.
const psQuote = (s: string): string => `'${s.replace(/'/g, "''")}'`

// Texto que vira argumento de linha de comando: uma linha só e sem aspas duplas, porque o
// PowerShell 5.1 e os atalhos .cmd (claude instalado via npm) quebram esses argumentos.
const asArgument = (s: string): string => s.replace(/\s*\r?\n\s*/g, ' ').replace(/"/g, '”').trim()

function agentBriefing(ctx: SpawnContext, role: Role | undefined): string {
  const parts = [ctx.agentInstructions]
  if (role) parts.push(`Seu papel nesta equipe: ${role.name}. ${role.instructions}`)
  return parts.join(' ')
}

// Comando que cada tipo de agente executa dentro do shell.
// Rodar dentro do shell (em vez de direto) mantém o terminal aberto quando o agente sai.
function agentCommand(id: string, kind: AgentKind, role: Role | undefined, ctx: SpawnContext): string | null {
  switch (kind) {
    case 'shell':
      return null
    case 'claude':
      return (
        `claude --append-system-prompt ${psQuote(asArgument(agentBriefing(ctx, role)))}` +
        ` --mcp-config ${psQuote(ctx.mcpConfigFor(id))}`
      )
    case 'codex':
      return 'codex'
    case 'opencode':
      return 'opencode'
  }
}

export class PtyManager {
  private sessions = new Map<string, Session>()

  constructor(
    private ctx: SpawnContext,
    private on: Listeners
  ) {}

  spawn({ id, workspaceId, kind, cwd, roleId, cols, rows }: PtySpawnOptions): PtySpawnResult {
    // Processo já rodando (troca de workspace, ou StrictMode montando duas vezes):
    // devolve o histórico para o terminal ser redesenhado.
    const existing = this.sessions.get(id)
    if (existing) {
      this.resize(id, cols, rows)
      return { replay: existing.buffer, offset: existing.offset }
    }

    const role = this.ctx.findRole(roleId)
    const args = ['-NoLogo']
    const command = agentCommand(id, kind, role, this.ctx)
    if (command) args.push('-NoExit', '-Command', command)

    const proc = pty.spawn(resolveShell(), args, {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: cwd || os.homedir(),
      env: {
        ...(process.env as Record<string, string>),
        ...this.ctx.env,
        SPACEPART_TERMINAL_ID: id,
        SPACEPART_AGENT_KIND: kind
      }
    })

    const now = Date.now()
    const s: Session = {
      proc,
      kind,
      workspaceId,
      disposables: [],
      startedAt: now,
      buffer: '',
      offset: 0,
      lastInputAt: 0,
      lastOutputAt: now,
      state: 'idle',
      workStartedAt: now
    }
    s.disposables.push(
      proc.onData((data) => this.handleOutput(id, s, data)),
      proc.onExit(({ exitCode }) => {
        clearTimeout(s.idleTimer)
        this.sessions.delete(id)
        this.on.exit(id, exitCode)
      })
    )
    this.sessions.set(id, s)

    // Codex e OpenCode não têm flag de instruções: o briefing vai como primeira mensagem
    if (kind === 'codex' || kind === 'opencode') {
      this.briefWhenReady(id, s, agentBriefing(this.ctx, role))
    }
    return { replay: '', offset: 0 }
  }

  private handleOutput(id: string, s: Session, data: string): void {
    const now = Date.now()
    s.lastOutputAt = now
    s.offset += data.length
    s.buffer += data
    if (s.buffer.length > BUFFER_LIMIT) s.buffer = s.buffer.slice(s.buffer.length - BUFFER_LIMIT)
    this.on.data(id, data, s.offset)

    const isEcho = now - s.lastInputAt < ECHO_WINDOW_MS
    if (!isEcho && s.state === 'idle') {
      s.state = 'working'
      s.workStartedAt = now
      this.on.status({ id, state: 'working', notify: false })
    }
    clearTimeout(s.idleTimer)
    s.idleTimer = setTimeout(() => {
      if (s.state !== 'working') return
      s.state = 'idle'
      const worked = s.lastOutputAt - s.workStartedAt >= MIN_WORK_MS
      const pastStartup = Date.now() - s.startedAt > STARTUP_GRACE_MS
      this.on.status({ id, state: 'idle', notify: worked && pastStartup })
    }, IDLE_AFTER_MS)
  }

  // Espera a interface do agente ficar pronta (saída parada) e envia o briefing.
  private async briefWhenReady(id: string, s: Session, briefing: string): Promise<void> {
    const deadline = Date.now() + 20_000
    while (Date.now() < deadline) {
      await sleep(500)
      if (this.sessions.get(id) !== s) return
      if (s.offset > 0 && Date.now() - s.lastOutputAt > 1500) break
    }
    await this.submit(id, `${briefing} Por enquanto, responda apenas: Pronto. Depois aguarde instruções.`)
  }

  has(id: string): boolean {
    return this.sessions.has(id)
  }

  write(id: string, data: string): void {
    const s = this.sessions.get(id)
    if (!s) return
    s.lastInputAt = Date.now()
    s.proc.write(data)
  }

  // Envia um texto como se a pessoa tivesse digitado e apertado Enter.
  async submit(id: string, text: string): Promise<void> {
    const s = this.sessions.get(id)
    if (!s) return
    if (s.kind === 'shell') {
      // Num shell, cada linha vira um comando
      for (const line of text.split(/\r?\n/)) {
        this.write(id, line)
        await sleep(ENTER_DELAY_MS)
        this.write(id, '\r')
      }
      return
    }
    // Texto com várias linhas vai como colagem (bracketed paste) para não enviar no meio
    const payload = text.includes('\n') ? `\x1b[200~${text.replace(/\r?\n/g, '\r')}\x1b[201~` : text
    this.write(id, payload)
    await sleep(ENTER_DELAY_MS)
    this.write(id, '\r')
  }

  resize(id: string, cols: number, rows: number): void {
    if (cols < 1 || rows < 1) return
    const s = this.sessions.get(id)
    if (!s) return
    // O redesenho que o programa faz após o redimensionamento não é trabalho do agente
    s.lastInputAt = Date.now()
    try {
      s.proc.resize(cols, rows)
    } catch {
      // o processo pode ter acabado de sair
    }
  }

  // Encerra sem avisar o renderer: quem pediu o kill já sabe.
  kill(id: string): void {
    const s = this.sessions.get(id)
    if (!s) return
    clearTimeout(s.idleTimer)
    for (const d of s.disposables) d.dispose()
    this.sessions.delete(id)
    try {
      s.proc.kill()
    } catch {
      // já tinha saído
    }
  }

  killWorkspace(workspaceId: string): void {
    for (const [id, s] of this.sessions) if (s.workspaceId === workspaceId) this.kill(id)
  }

  killAll(): void {
    for (const id of [...this.sessions.keys()]) this.kill(id)
  }
}
