import { spawnSync } from 'node:child_process'
import os from 'node:os'
import * as pty from 'node-pty'
import type { AgentKind, PtySpawnOptions, PtySpawnResult, PtyStatusEvent, Role, TerminalHost } from '@shared/ipc'

interface Listeners {
  data(id: string, data: string, offset: number): void
  exit(id: string, exitCode: number): void
  status(ev: PtyStatusEvent): void
}

export interface SpawnContext {
  env: Record<string, string>
  // Pasta com o comando spacepart (vai para o PATH, inclusive dentro do WSL)
  binDir: string
  // Instruções do SpacePart para os agentes (uma linha)
  agentInstructions: string
  // Versão para terminais por SSH ou Docker, que não têm a CLI spacepart
  remoteInstructions: string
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

// Terminais PowerShell do app falam UTF-8 com programas externos. Sem isso, o Windows
// PowerShell 5.1 lê a saída deles na página de código antiga do console e estraga acentos.
const UTF8_INIT =
  '$OutputEncoding = [Console]::InputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()'

// Aspas simples do sh (Linux): fecha, escapa a aspa e reabre.
const shQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`

const AGENT_BINARIES: Record<AgentKind, string | null> = {
  shell: null,
  claude: 'claude',
  codex: 'codex',
  opencode: 'opencode'
}

function agentBriefing(base: string, role: Role | undefined): string {
  return role ? `${base} Seu papel nesta equipe: ${role.name}. ${role.instructions}` : base
}

// Comando que cada tipo de agente executa dentro do PowerShell local.
// Rodar dentro do shell (em vez de direto) mantém o terminal aberto quando o agente sai.
function localAgentCommand(id: string, kind: AgentKind, role: Role | undefined, ctx: SpawnContext): string | null {
  if (kind === 'claude') {
    return (
      `claude --append-system-prompt ${psQuote(asArgument(agentBriefing(ctx.agentInstructions, role)))}` +
      ` --mcp-config ${psQuote(ctx.mcpConfigFor(id))}`
    )
  }
  return AGENT_BINARIES[kind]
}

interface Launch {
  file: string
  args: string[]
  env?: Record<string, string>
}

// Acha o executável no PATH. Um .cmd/.bat precisa passar pelo cmd.exe.
function resolveExecutable(name: string, args: string[]): Launch {
  const found = spawnSync('where', [name], { windowsHide: true, encoding: 'utf8' })
  const path = found.status === 0 ? found.stdout.split(/\r?\n/)[0].trim() : `${name}.exe`
  return /\.(cmd|bat)$/i.test(path) ? { file: 'cmd.exe', args: ['/d', '/c', path, ...args] } : { file: path, args }
}

// Como iniciar o terminal em cada lugar. Remotos rodam o agente e, quando ele sai,
// continuam num shell de login do outro lado.
function launchFor(id: string, kind: AgentKind, cwd: string | undefined, host: TerminalHost, role: Role | undefined, ctx: SpawnContext): Launch {
  const agent = AGENT_BINARIES[kind]
  switch (host.type) {
    case 'local': {
      const command = localAgentCommand(id, kind, role, ctx)
      return {
        file: resolveShell(),
        args: ['-NoLogo', '-NoExit', '-Command', command ? `${UTF8_INIT}; ${command}` : UTF8_INIT]
      }
    }
    case 'wsl': {
      // As variáveis do SpacePart atravessam para o Linux pelo WSLENV (/p converte caminhos).
      // A CLI chama o SpacePart.exe do Windows pela interoperabilidade do WSL.
      const script = `export PATH="$SPACEPART_BIN:$PATH"; ${agent ? `${agent}; ` : ''}exec bash -l`
      const args = [...(host.distro ? ['-d', host.distro] : []), '--cd', cwd || '~', '--', 'bash', '-lc', script]
      const shared = 'SPACEPART_BIN/p:SPACEPART_EXE/p:SPACEPART_CLI:SPACEPART_BUS:SPACEPART_TOKEN:SPACEPART_TERMINAL_ID:SPACEPART_AGENT_KIND'
      const wslenv = process.env.WSLENV ? `${process.env.WSLENV}:${shared}` : shared
      return { ...resolveExecutable('wsl', args), env: { WSLENV: wslenv, SPACEPART_BIN: ctx.binDir } }
    }
    case 'ssh': {
      const remote = `${cwd ? `cd ${shQuote(cwd)} && ` : ''}${agent ? `${agent}; ` : ''}exec $SHELL -l`
      return resolveExecutable('ssh', ['-t', host.target, remote])
    }
    case 'docker': {
      const script = `${agent ? `${agent}; ` : ''}command -v bash >/dev/null && exec bash -l || exec sh -l`
      return resolveExecutable('docker', ['exec', '-it', ...(cwd ? ['-w', cwd] : []), host.container, 'sh', '-lc', script])
    }
  }
}

export class PtyManager {
  private sessions = new Map<string, Session>()

  constructor(
    private ctx: SpawnContext,
    private on: Listeners
  ) {}

  spawn({ id, workspaceId, kind, cwd, roleId, host, cols, rows }: PtySpawnOptions): PtySpawnResult {
    // Processo já rodando (troca de workspace, ou StrictMode montando duas vezes):
    // devolve o histórico para o terminal ser redesenhado.
    const existing = this.sessions.get(id)
    if (existing) {
      this.resize(id, cols, rows)
      return { replay: existing.buffer, offset: existing.offset }
    }

    const where: TerminalHost = host ?? { type: 'local' }
    const role = this.ctx.findRole(roleId)
    const launch = launchFor(id, kind, cwd, where, role, this.ctx)

    const proc = pty.spawn(launch.file, launch.args, {
      name: 'xterm-256color',
      cols,
      rows,
      // Remotos usam a pasta do outro lado (passada no comando); localmente, a pasta do nó
      cwd: where.type === 'local' && cwd ? cwd : os.homedir(),
      env: {
        ...(process.env as Record<string, string>),
        ...this.ctx.env,
        ...launch.env,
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

    // Sem flag de instruções (Codex, OpenCode e qualquer agente remoto), o briefing vai
    // como primeira mensagem quando o agente fica pronto.
    const typedBriefing = kind !== 'shell' && (kind !== 'claude' || where.type !== 'local')
    if (typedBriefing) {
      const base = where.type === 'ssh' || where.type === 'docker' ? this.ctx.remoteInstructions : this.ctx.agentInstructions
      this.briefWhenReady(id, s, agentBriefing(base, role))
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
