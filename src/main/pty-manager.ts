import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import * as pty from 'node-pty'
import type {
  AgentKind,
  AgentUsage,
  ChatEntry,
  ClaudeModel,
  Prefs,
  PtySpawnOptions,
  PtySpawnResult,
  PtyStatusEvent,
  Role,
  RolePermissions,
  TerminalHost
} from '@shared/ipc'
import { SETUP_AGENTS } from '@shared/ipc'
import { secondBrainBriefing } from './second-brain'
import { claudeUsage, openCodeUsage } from './usage'
import { readChat } from './chat'

interface Listeners {
  data(id: string, data: string, offset: number): void
  exit(id: string, exitCode: number): void
  status(ev: PtyStatusEvent): void
}

export interface SpawnContext {
  // Ambiente de partida dos terminais (o do app, sem marcas de sessões de agentes)
  baseEnv: Record<string, string>
  // Variáveis do CodingParty acrescentadas por cima
  env: Record<string, string>
  // Pasta com o comando spacepart (vai para o PATH, inclusive dentro do WSL)
  binDir: string
  // Pasta das imagens dos geradores: liberada para o Claude Code abrir o que gerou
  imagesDir: string
  // Instruções do CodingParty para os agentes (uma linha)
  agentInstructions: string
  // Versão para terminais por SSH ou Docker, que não têm a CLI spacepart
  remoteInstructions: string
  // Escreve a configuração MCP do terminal e devolve o caminho do arquivo
  mcpConfigFor(terminalId: string): string
  // Grava as instruções do agente num arquivo e devolve o caminho
  briefingFileFor(terminalId: string, text: string): string
  // Configuração extra do OpenCode (instruções + MCP) do terminal; devolve o caminho do arquivo
  openCodeConfigFor(terminalId: string, briefingFile: string, permission?: Record<string, unknown>): string
  // Configuração do Claude Code com o gancho da trava de segurança; devolve o caminho
  claudeSettingsFor(terminalId: string): string | undefined
  // ID da conversa do Claude Code de cada terminal (para retomar a conversa certa)
  claudeSessions: { get(terminalId: string): string | undefined; set(terminalId: string, sessionId: string): void }
  // Caminho do executável (.exe/.cmd) no PATH dos terminais, ou null se não estiver instalado
  findExecutable(name: string): string | null
  findRole(id: string | undefined): Role | undefined
  getPrefs(): Prefs
  // Pasta do segundo cérebro configurada (e a nota de entrada dela), se existir
  secondBrain(): { dir: string; entry?: string } | undefined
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
  // Instruções do CodingParty que ainda não chegaram ao agente (vão com a primeira mensagem)
  pendingBriefing?: string
  // Pasta e se roda no Windows (para achar a conversa do Claude Code e medir o consumo)
  cwd: string
  local: boolean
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
  opencode: 'opencode',
  freebuff: 'freebuff',
  zcode: 'zcode'
}

// Flag para continuar a última conversa na pasta (o Claude Code usa o ID da conversa de cada
// terminal; o Codex não tem uma equivalente simples)
const RESUME_FLAGS: Partial<Record<AgentKind, string>> = {
  opencode: '--continue',
  freebuff: '--continue',
  zcode: '--continue'
}

// Como instalar cada agente (o mesmo catálogo da janela Primeiros passos)
const INSTALL_HINTS: Partial<Record<AgentKind, string>> = Object.fromEntries(
  SETUP_AGENTS.map((a) => [a.id, a.command ?? `veja como instalar em ${a.url}`])
)

const AGENT_NAMES: Record<AgentKind, string> = {
  shell: 'Shell',
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
  freebuff: 'Freebuff',
  zcode: 'ZCode'
}

// Segundo cérebro do papel, se o papel pedir e a pasta estiver configurada
function brainFor(role: Role | undefined, ctx: SpawnContext): { dir: string; entry?: string } | undefined {
  return role?.usesSecondBrain ? ctx.secondBrain() : undefined
}

// O que o papel permite, juntando "só coordena" e as permissões marcadas no papel.
// Com segundo cérebro, quem só coordena ainda edita arquivos (só para registrar nele).
function effectivePermissions(role: Role | undefined, ctx: SpawnContext): Required<RolePermissions> {
  const p = role?.permissions ?? {}
  const coordinator = Boolean(role?.coordinatorOnly)
  return {
    commands: p.commands !== false && !coordinator,
    edit: p.edit !== false && (!coordinator || Boolean(brainFor(role, ctx))),
    web: p.web !== false,
    admin: p.admin !== false && !coordinator
  }
}

function restrictionsText(perms: Required<RolePermissions>): string {
  const blocked = [
    !perms.commands && 'rodar comandos no terminal',
    !perms.edit && 'criar ou editar arquivos',
    !perms.web && 'acessar a internet',
    perms.commands && !perms.admin && 'rodar nada como administrador do Windows (nada de RunAs, sudo ou janelas de elevação)'
  ].filter(Boolean)
  return blocked.length ? `Restrições do seu papel: você não pode ${blocked.join(', ')}. Peça a outro agente quando precisar.` : ''
}

function agentBriefing(base: string, role: Role | undefined, ctx: SpawnContext): string {
  if (!role) return base
  const brain = brainFor(role, ctx)
  const parts = [base, `Seu papel nesta equipe: ${role.name}. ${role.instructions}`]
  const restrictions = restrictionsText(effectivePermissions(role, ctx))
  if (restrictions) parts.push(restrictions)
  if (brain) parts.push(secondBrainBriefing(brain.dir, brain.entry, Boolean(role.coordinatorOnly)))
  return parts.join(' ')
}

// Regras de "rodar como administrador" (o * vale em qualquer posição; no Bash, a comparação
// diferencia maiúsculas, então vão as duas formas)
const ADMIN_PATTERNS = ['*RunAs*', '*runas*', '*-Verb RunAs*', 'sudo *']

// Ferramentas do Claude Code bloqueadas pelo papel. No Windows o Claude Code também tem a
// ferramenta PowerShell, que precisa do mesmo bloqueio que o Bash.
function blockedTools(role: Role | undefined, ctx: SpawnContext): string[] {
  const perms = effectivePermissions(role, ctx)
  const blocked: string[] = []
  if (!perms.commands) blocked.push('Bash', 'PowerShell')
  else if (!perms.admin) blocked.push(...ADMIN_PATTERNS.flatMap((p) => [`Bash(${p})`, `PowerShell(${p})`]))
  if (!perms.edit) blocked.push('Edit', 'Write', 'MultiEdit', 'NotebookEdit')
  else if (role?.coordinatorOnly) blocked.push('NotebookEdit')
  if (!perms.web) blocked.push('WebFetch', 'WebSearch')
  return blocked
}

// As mesmas regras no formato de permissões do OpenCode
// Trava de segurança no OpenCode: ele mesmo pergunta no terminal antes de rodar comandos de
// administrador, de registro ou que apagam fora da pasta (pelo jeito do comando; o OpenCode
// não sabe qual é a pasta do projeto, então pergunta para caminhos absolutos)
const GUARD_PATTERNS = [
  ...ADMIN_PATTERNS,
  'reg add*',
  'reg delete*',
  'reg import*',
  '*-ItemProperty*',
  '*HKLM:*',
  '*HKCU:*',
  '*HKEY_*',
  '*regedit*',
  'Remove-Item *:\\*',
  'rm -rf /*',
  'rm -rf ~*',
  '*Remove-Item*$env:*',
  'del *:\\*',
  'rd /s *',
  'rmdir /s *'
]

function openCodePermission(role: Role | undefined, ctx: SpawnContext): Record<string, unknown> | undefined {
  const perms = effectivePermissions(role, ctx)
  const permission: Record<string, unknown> = {}
  // Primeiro o que pergunta; o que o papel bloqueia vem depois e vale mais
  const bash: Record<string, string> = ctx.getPrefs().securityGuard ? Object.fromEntries(GUARD_PATTERNS.map((p) => [p, 'ask'])) : {}
  if (!perms.admin) for (const p of ADMIN_PATTERNS) bash[p] = 'deny'
  if (!perms.commands) permission.bash = 'deny'
  else if (Object.keys(bash).length) permission.bash = bash
  if (!perms.edit) permission.edit = 'deny'
  if (!perms.web) permission.webfetch = 'deny'
  return Object.keys(permission).length ? permission : undefined
}

// O Claude Code guarda cada conversa em ~/.claude/projects/<pasta com tudo que não é letra
// ou número trocado por "-">/<id>.jsonl. Sem o arquivo, "--resume" falharia e o agente não abriria.
function claudeTranscript(cwd: string, sessionId: string): string {
  const dir = join(os.homedir(), '.claude', 'projects', (cwd || os.homedir()).replace(/[^a-zA-Z0-9]/g, '-'))
  return join(dir, `${sessionId}.jsonl`)
}

function claudeConversationExists(cwd: string, sessionId: string): boolean {
  return existsSync(claudeTranscript(cwd, sessionId))
}

interface LocalAgent {
  command: string | null
  // false quando o agente não está instalado (aí não há a quem mandar o briefing)
  running: boolean
  resumed: boolean
  // O agente já abre com as instruções (não precisam ir com a primeira mensagem)
  briefed: boolean
  env?: Record<string, string>
}

// Comando que cada tipo de agente executa dentro do PowerShell local.
// Rodar dentro do shell (em vez de direto) mantém o terminal aberto quando o agente sai.
function localAgentCommand(
  id: string,
  kind: AgentKind,
  cwd: string | undefined,
  role: Role | undefined,
  resume: boolean,
  model: ClaudeModel | undefined,
  ctx: SpawnContext
): LocalAgent {
  const bin = AGENT_BINARIES[kind]
  if (!bin) return { command: null, running: false, resumed: false, briefed: false }

  // Chama o .exe/.cmd direto: o atalho .ps1 do npm é bloqueado pela política padrão do PowerShell
  const exe = ctx.findExecutable(bin)
  if (!exe) {
    const lines = [
      `${AGENT_NAMES[kind]} não foi encontrado neste computador.`,
      ...(INSTALL_HINTS[kind] ? [`Para instalar, rode neste terminal:  ${INSTALL_HINTS[kind]}`] : []),
      'Depois clique em ↻ no cabeçalho para reiniciar este terminal.'
    ]
    const command = lines.map((l) => `Write-Host ${psQuote(l)} -ForegroundColor Yellow`).join('; ')
    return { command, running: false, resumed: false, briefed: false }
  }

  const parts = [`& ${psQuote(exe)}`]
  let resumed = false
  if (kind === 'claude') {
    // Cada terminal tem a própria conversa, identificada por um ID que o app guarda. Assim dois
    // agentes na mesma pasta retomam cada um a sua (o --continue pegaria a mais recente da pasta).
    const previous = ctx.claudeSessions.get(id)
    if (resume && previous && claudeConversationExists(cwd ?? '', previous)) {
      parts.push('--resume', psQuote(previous))
      resumed = true
    } else {
      const sessionId = randomUUID()
      ctx.claudeSessions.set(id, sessionId)
      parts.push('--session-id', psQuote(sessionId))
    }
  } else if (resume && RESUME_FLAGS[kind]) {
    parts.push(RESUME_FLAGS[kind]!)
    resumed = true
  }
  if (kind === 'claude') {
    if (model) parts.push('--model', psQuote(model))
    // Instruções por arquivo: nada de aspas ou quebras de linha passando pela linha de comando
    parts.push('--append-system-prompt-file', psQuote(ctx.briefingFileFor(id, agentBriefing(ctx.agentInstructions, role, ctx))))
    // Pasta do segundo cérebro liberada mesmo trabalhando em outro projeto
    const brain = brainFor(role, ctx)
    if (brain) parts.push('--add-dir', psQuote(brain.dir))
    // Imagens dos geradores: o agente abre o que pediu para conferir o resultado
    parts.push('--add-dir', psQuote(ctx.imagesDir))
    // O que o papel bloqueia (só coordena, sem comandos, sem editar, sem internet, sem administrador)
    const blocked = blockedTools(role, ctx)
    if (blocked.length) parts.push('--disallowedTools', ...blocked.map(psQuote))
    if (ctx.getPrefs().autoAllowSpacepartTools) {
      parts.push('--allowedTools', psQuote('mcp__spacepart'), psQuote('Bash(spacepart:*)'))
    }
    // Trava de segurança (um gancho confere cada comando) e a barra de status que lê os limites do plano
    const settings = ctx.claudeSettingsFor(id)
    if (settings) parts.push('--settings', psQuote(settings))
    parts.push('--mcp-config', psQuote(ctx.mcpConfigFor(id)))
    return { command: parts.join(' '), running: true, resumed, briefed: true }
  }
  // O OpenCode lê uma configuração extra (OPENCODE_CONFIG), somada à da pessoa: instruções e o
  // servidor MCP do CodingParty chegam já na abertura, mesmo que a pessoa digite direto no terminal.
  // Se a pessoa já usa OPENCODE_CONFIG, não mexe: as instruções vão com a primeira mensagem.
  if (kind === 'opencode' && !Object.keys(ctx.baseEnv).some((k) => k.toUpperCase() === 'OPENCODE_CONFIG')) {
    const briefing = ctx.briefingFileFor(id, agentBriefing(ctx.agentInstructions, role, ctx))
    const env = { OPENCODE_CONFIG: ctx.openCodeConfigFor(id, briefing, openCodePermission(role, ctx)) }
    return { command: parts.join(' '), running: true, resumed, briefed: true, env }
  }
  return { command: parts.join(' '), running: true, resumed, briefed: false }
}

interface Launch {
  file: string
  args: string[]
  env?: Record<string, string>
  // Agente iniciado de fato e se continuou uma conversa (decide se vai o briefing digitado)
  agentRunning: boolean
  resumed: boolean
  // Instruções já entregues na abertura
  briefed?: boolean
}

const MISSING_REMOTE_TOOL: Record<string, string[]> = {
  ssh: [
    'O comando ssh não foi encontrado neste computador.',
    'Instale o Cliente OpenSSH em Configurações > Aplicativos > Recursos opcionais e reinicie este terminal (↻).'
  ],
  docker: [
    'O Docker não foi encontrado neste computador.',
    'Instale o Docker Desktop, deixe o container rodando e reinicie este terminal (↻).'
  ],
  wsl: [
    'O WSL não foi encontrado neste computador.',
    'Para instalar, rode num PowerShell como administrador:  wsl --install'
  ]
}

// Prepara um comando do Windows (ssh, docker, wsl) para o node-pty. Um .cmd/.bat precisa
// passar pelo cmd.exe. Sem o programa instalado, abre um PowerShell explicando o que falta
// (em vez de o terminal ficar em branco).
function resolveExecutable(name: string, args: string[], ctx: SpawnContext): Launch {
  const path = ctx.findExecutable(name)
  if (!path) {
    const message = (MISSING_REMOTE_TOOL[name] ?? [`${name} não foi encontrado neste computador.`])
      .map((l) => `Write-Host ${psQuote(l)} -ForegroundColor Yellow`)
      .join('; ')
    return {
      file: resolveShell(),
      args: ['-NoLogo', '-NoExit', '-Command', `${UTF8_INIT}; ${message}`],
      agentRunning: false,
      resumed: false
    }
  }
  const base = { agentRunning: true, resumed: false }
  return /\.(cmd|bat)$/i.test(path)
    ? { ...base, file: 'cmd.exe', args: ['/d', '/c', path, ...args] }
    : { ...base, file: path, args }
}

// Como iniciar o terminal em cada lugar. Remotos rodam o agente e, quando ele sai,
// continuam num shell de login do outro lado.
function launchFor(
  id: string,
  kind: AgentKind,
  cwd: string | undefined,
  host: TerminalHost,
  role: Role | undefined,
  resume: boolean,
  model: ClaudeModel | undefined,
  ctx: SpawnContext
): Launch {
  const agent = AGENT_BINARIES[kind]
  switch (host.type) {
    case 'local': {
      const local = localAgentCommand(id, kind, cwd, role, resume, model, ctx)
      return {
        file: resolveShell(),
        args: ['-NoLogo', '-NoExit', '-Command', local.command ? `${UTF8_INIT}; ${local.command}` : UTF8_INIT],
        env: local.env,
        agentRunning: local.running,
        resumed: local.resumed,
        briefed: local.briefed
      }
    }
    case 'wsl': {
      // As variáveis do CodingParty atravessam para o Linux pelo WSLENV (/p converte caminhos).
      // A CLI chama o CodingParty.exe do Windows pela interoperabilidade do WSL.
      const script = `export PATH="$SPACEPART_BIN:$PATH"; ${agent ? `${agent}; ` : ''}exec bash -l`
      const args = [...(host.distro ? ['-d', host.distro] : []), '--cd', cwd || '~', '--', 'bash', '-lc', script]
      const shared = 'SPACEPART_BIN/p:SPACEPART_EXE/p:SPACEPART_CLI:SPACEPART_BUS:SPACEPART_TOKEN:SPACEPART_TERMINAL_ID:SPACEPART_AGENT_KIND'
      const wslenv = process.env.WSLENV ? `${process.env.WSLENV}:${shared}` : shared
      return { ...resolveExecutable('wsl', args, ctx), env: { WSLENV: wslenv, SPACEPART_BIN: ctx.binDir } }
    }
    case 'ssh': {
      const remote = `${cwd ? `cd ${shQuote(cwd)} && ` : ''}${agent ? `${agent}; ` : ''}exec $SHELL -l`
      return resolveExecutable('ssh', ['-t', host.target, remote], ctx)
    }
    case 'docker': {
      const script = `${agent ? `${agent}; ` : ''}command -v bash >/dev/null && exec bash -l || exec sh -l`
      return resolveExecutable('docker', ['exec', '-it', ...(cwd ? ['-w', cwd] : []), host.container, 'sh', '-lc', script], ctx)
    }
  }
}

export class PtyManager {
  private sessions = new Map<string, Session>()

  constructor(
    private ctx: SpawnContext,
    private on: Listeners
  ) {}

  spawn({ id, workspaceId, kind, cwd, roleId, host, resume, model, cols, rows }: PtySpawnOptions): PtySpawnResult {
    // Processo já rodando (troca de workspace, ou StrictMode montando duas vezes):
    // devolve o histórico para o terminal ser redesenhado.
    const existing = this.sessions.get(id)
    if (existing) {
      this.resize(id, cols, rows)
      return { replay: existing.buffer, offset: existing.offset }
    }

    const where: TerminalHost = host ?? { type: 'local' }
    const role = this.ctx.findRole(roleId)
    // Retomar só vale para agentes locais (do outro lado não dá para saber se há conversa)
    const wantsResume = Boolean(resume) && where.type === 'local' && this.ctx.getPrefs().resumeConversations
    const launch = launchFor(id, kind, cwd, where, role, wantsResume, model, this.ctx)

    const proc = pty.spawn(launch.file, launch.args, {
      name: 'xterm-256color',
      cols,
      rows,
      // Remotos usam a pasta do outro lado (passada no comando); localmente, a pasta do nó
      cwd: where.type === 'local' && cwd ? cwd : os.homedir(),
      env: {
        ...this.ctx.baseEnv,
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
      workStartedAt: now,
      cwd: cwd ?? '',
      local: where.type === 'local'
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

    // Sem instruções na abertura (Codex, Freebuff e qualquer agente remoto), o briefing vai junto
    // com a primeira mensagem que o agente receber pelo CodingParty. Nada é digitado às cegas:
    // o agente pode estar numa tela de login ou de boas-vindas, onde um Enter faria outra coisa.
    // Não há briefing se o agente não abriu nem se a conversa foi retomada (ele já recebeu).
    const needsBriefing = kind !== 'shell' && launch.agentRunning && !launch.resumed && !launch.briefed
    if (needsBriefing) {
      const base = where.type === 'ssh' || where.type === 'docker' ? this.ctx.remoteInstructions : this.ctx.agentInstructions
      s.pendingBriefing = agentBriefing(base, role, this.ctx)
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

  // Conversa do Claude Code deste terminal (visão de conversa); vazio para outros tipos
  // (também depois que o Claude Code saiu: a pasta vem do nó)
  chatOf(id: string, cwd: string): ChatEntry[] {
    const sessionId = this.ctx.claudeSessions.get(id)
    if (!sessionId) return []
    return readChat(claudeTranscript(this.sessions.get(id)?.cwd ?? cwd, sessionId))
  }

  // Consumo de contexto de cada agente rodando (Claude Code e OpenCode; os outros não mostram)
  usageReport(): AgentUsage[] {
    const report: AgentUsage[] = []
    for (const [id, s] of this.sessions) {
      let measure: Omit<AgentUsage, 'id' | 'kind'> | undefined
      if (s.kind === 'claude' && s.local) {
        const sessionId = this.ctx.claudeSessions.get(id)
        if (sessionId) measure = claudeUsage(claudeTranscript(s.cwd, sessionId))
      } else if (s.kind === 'opencode') {
        measure = openCodeUsage(s.buffer)
      }
      if (measure) report.push({ id, kind: s.kind, ...measure })
    }
    return report
  }

  has(id: string): boolean {
    return this.sessions.has(id)
  }

  isWorking(id: string): boolean {
    return this.sessions.get(id)?.state === 'working'
  }

  // Quantos processos cada workspace tem rodando
  runningByWorkspace(): Record<string, number> {
    const counts: Record<string, number> = {}
    for (const s of this.sessions.values()) counts[s.workspaceId] = (counts[s.workspaceId] ?? 0) + 1
    return counts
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
    // Primeira mensagem pelo CodingParty: leva junto as instruções (ver spawn)
    if (s.pendingBriefing) {
      text = `${s.pendingBriefing}\n\n---\n\n${text}`
      s.pendingBriefing = undefined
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

  // Devolve os terminais encerrados
  killWorkspace(workspaceId: string): string[] {
    const ids = [...this.sessions].filter(([, s]) => s.workspaceId === workspaceId).map(([id]) => id)
    for (const id of ids) this.kill(id)
    return ids
  }

  killAll(): void {
    for (const id of [...this.sessions.keys()]) this.kill(id)
  }
}
