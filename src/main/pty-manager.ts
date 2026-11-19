import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, watch } from 'node:fs'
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
import { BYPASS_FLAGS, SETUP_AGENTS } from '@shared/ipc'
import { Terminal } from '@xterm/headless'
import { codexNotifyOverride, parseSignal, type AgentSignal } from './agent-signals'
import { secondBrainBriefing } from './second-brain'
import { claudeUsage, openCodeUsage } from './usage'
import { readChat } from './chat'

interface Listeners {
  stopped?(id: string): void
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
  // Estado exato dos agentes (ver agent-signals.ts): pasta observada e o .cmd que grava nela
  signalsDir: string
  signalCmd: string
  // Instruções do CodingParty para os agentes (uma linha)
  agentInstructions: string
  // Versão para terminais por SSH ou Docker, que não têm a CLI spacepart
  remoteInstructions: string
  // Escreve a configuração MCP do terminal e devolve o caminho do arquivo
  mcpConfigFor(terminalId: string): string
  codexLaunchFor(id: string, executable: string, cwd: string, instructions: string, prompt: string | undefined,
    bypass: boolean, notify: string | undefined): { file: string; args: string[]; env: Record<string, string> } | undefined
  tokenFor(terminalId: string): string
  // Grava as instruções do agente num arquivo e devolve o caminho
  briefingFileFor(terminalId: string, text: string): string
  // Configuração extra do OpenCode (instruções + MCP) do terminal; devolve o caminho do arquivo
  openCodeConfigFor(terminalId: string, briefingFile: string, permission?: Record<string, unknown>): string
  // Configuração do Claude Code com o gancho da trava de segurança; devolve o caminho
  claudeSettingsFor(terminalId: string): string | undefined
  // ID da conversa do Claude Code de cada terminal (para retomar a conversa certa)
  claudeSessions: { get(terminalId: string): string | undefined; set(terminalId: string, sessionId: string): void }
  // ID da conversa do OpenCode de cada terminal (gravado pelo plugin do CodingParty)
  openCodeSessions: { get(terminalId: string): string | undefined; set(terminalId: string, sessionId: string): void }
  // Caminho do executável (.exe/.cmd) no PATH dos terminais, ou null se não estiver instalado
  findExecutable(name: string): string | null
  findRole(id: string | undefined): Role | undefined
  getPrefs(): Prefs
  // Pasta do segundo cérebro configurada (e a nota de entrada dela), se existir
  secondBrain(): { dir: string; entry?: string } | undefined
}

interface Session {
  agentRunning: boolean
  waiting: boolean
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
  // O que a pessoa digitou e ainda não enviou (contagem aproximada de caracteres) e quando
  // ela apertou a última tecla: mensagens de outros agentes esperam o rascunho ser enviado.
  draft: number
  lastKeyAt: number
  lastOutputAt: number
  // O agente avisa o próprio estado (ganchos do Claude Code, plugin do OpenCode): a tela deixa de
  // decidir quando ele começa a trabalhar, e o silêncio só vale como reserva (Esc interrompe sem aviso)
  hooked: boolean
  lastSignal?: string
  // Cópia da tela, para outros agentes lerem (spacepart ler / esperar)
  screen: Terminal
  state: 'working' | 'idle'
  workStartedAt: number
  idleTimer?: ReturnType<typeof setTimeout>
  // Instruções do CodingParty que ainda não chegaram ao agente (vão com a primeira mensagem)
  pendingBriefing?: string
  // Primeira tarefa, digitada quando o agente ficar pronto (a primeira parada depois de abrir)
  pendingPrompt?: string
  promptWrites?: Promise<boolean>
  promptTimer?: ReturnType<typeof setTimeout>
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
// Com o estado vindo do próprio agente, silêncio só conta como parada depois disto
const HOOKED_IDLE_AFTER_MS = 20000
// Linhas guardadas na cópia da tela
const SCREEN_SCROLLBACK = 400
// Intervalo entre colar o texto e apertar Enter: sem ele, alguns agentes tratam
// texto + Enter como uma colagem e não enviam.
const ENTER_DELAY_MS = 150
// Mensagem automática não entra enquanto a pessoa digita: espera uma pausa nas teclas e,
// havendo rascunho, que ele seja enviado ou apagado. A contagem do rascunho é aproximada
// (Ctrl+W ou Esc Esc apagam sem o app saber), então depois de um tempo parado entrega mesmo.
const TYPING_PAUSE_MS = 1500
const DRAFT_GIVE_UP_MS = 5 * 60 * 1000
const DRAFT_POLL_MS = 400

// Atualiza a contagem do rascunho com o que a pessoa digitou (um pedaço do onData do xterm).
export function trackDraft(draft: number, data: string): number {
  // Colagem: conta como texto
  if (data.startsWith('\x1b[200~')) return draft + Math.max(1, data.length - 12)
  // Alt+Enter quebra linha sem enviar
  if (data === '\x1b\r') return draft + 1
  // Setas, Alt+tecla, foco e mouse: não mudam o texto
  if (data.startsWith('\x1b')) return draft
  for (const ch of data) {
    if (ch === '\r' || ch === '\n' || ch === '\x03' || ch === '\x15') draft = 0
    else if (ch === '\x7f' || ch === '\b') draft = Math.max(0, draft - 1)
    else if (ch >= ' ') draft++
  }
  return draft
}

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
  zcode: 'zcode',
  kilo: 'kilo',
  qwen: 'qwen',
  kimi: 'kimi',
  pi: 'pi',
  grok: 'grok',
  agy: 'agy'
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
  zcode: 'ZCode',
  kilo: 'Kilo',
  qwen: 'Qwen Code',
  kimi: 'Kimi Code',
  pi: 'Pi',
  grok: 'Grok Build',
  agy: 'Antigravity'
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

// Sem as ferramentas MCP spacepart_* (todos menos Claude Code, OpenCode e Codex no Windows), o agente
// conversa e delega pelo comando spacepart. "Só coordena" então libera esse comando e nenhum outro.
const MCP_EQUIVALENTS =
  'Você não tem as ferramentas spacepart_*: onde o seu papel falar delas, use o comando equivalente no terminal ' +
  '(spacepart_list → spacepart list, spacepart_send → spacepart send NOME \'mensagem\', spacepart_task_create → ' +
  'spacepart tarefa nova "título" --detalhe "...", spacepart_plan_propose → grave o array JSON das tarefas num arquivo e rode ' +
  'spacepart plano ID --arquivo plano.json).'

function cliOnlyRestrictions(perms: Required<RolePermissions>): string {
  const extra = [!perms.edit && 'não crie nem edite arquivos', !perms.web && 'não acesse a internet'].filter(Boolean)
  return (
    'Restrições do seu papel: no terminal, rode só o comando spacepart (é como você conversa, delega e cria tarefas), ' +
    `nenhum outro comando${extra.length ? `; ${extra.join('; ')}` : ''}. Peça a outro agente quando precisar.`
  )
}

function agentBriefing(base: string, role: Role | undefined, ctx: SpawnContext, mcp = true): string {
  if (!role) return base
  const brain = brainFor(role, ctx)
  const parts = [base, `Seu papel nesta equipe: ${role.name}. ${role.instructions}`]
  const perms = effectivePermissions(role, ctx)
  // Sem MCP, bloquear comandos tiraria o único jeito de coordenar: fica só o spacepart
  const restrictions = !mcp && !perms.commands ? cliOnlyRestrictions(perms) : restrictionsText(perms)
  if (restrictions) parts.push(restrictions)
  if (!mcp && /spacepart_/.test(role.instructions)) parts.push(MCP_EQUIVALENTS)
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

// O que mais vai na abertura de um agente
interface LaunchExtra {
  // Primeira tarefa (agente criado por outro agente ou pela interface)
  prompt?: string
  // Outro agente do mesmo tipo na mesma pasta: o --continue pegaria a conversa dele
  sharesFolder?: boolean
  // Modo bypass: sem pedir aprovação (BYPASS_FLAGS)
  bypass?: boolean
}

// Tarefa que dá para passar na linha de comando do PowerShell. Aspas duplas somem no caminho até
// o programa (PowerShell 5.1) e quebras de linha cortam o comando: nesses casos ela é digitada.
const promptFitsCommandLine = (text: string): boolean => text.length <= 4000 && !/["\r\n`]/.test(text)

interface LocalAgent {
  // A tarefa foi na linha de comando (não precisa ser digitada)
  prompted?: boolean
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
  ctx: SpawnContext,
  extra: LaunchExtra = {}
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
  } else if (kind === 'opencode') {
    // A conversa deste terminal, que o plugin do CodingParty anotou; sem ela, a última da pasta
    // (só se nenhum outro OpenCode usa a mesma pasta)
    const previous = ctx.openCodeSessions.get(id)
    if (resume && previous) {
      parts.push('--session', psQuote(previous))
      resumed = true
    } else if (resume && !extra.sharesFolder) {
      parts.push('--continue')
      resumed = true
    }
  } else if (resume && RESUME_FLAGS[kind]) {
    parts.push(RESUME_FLAGS[kind]!)
    resumed = true
  }
  // Primeira tarefa: o Claude Code e o OpenCode recebem pela linha de comando e enviam sozinhos
  // quando terminam de carregar (os outros recebem digitada, quando ficam prontos)
  let prompted = false
  if (extra.prompt && !resumed && promptFitsCommandLine(extra.prompt)) {
    if (kind === 'opencode') {
      parts.push('--prompt', psQuote(extra.prompt))
      prompted = true
    } else if (kind === 'claude') {
      prompted = true
    }
  }
  // Modo bypass: o agente não pede aprovação (o Kilo só respeita o --auto sem o daemon dele)
  let bypassEnv: Record<string, string> | undefined
  if (extra.bypass && BYPASS_FLAGS[kind]) {
    parts.push(...BYPASS_FLAGS[kind]!)
    if (kind === 'kilo') bypassEnv = { KILO_NO_DAEMON: '1' }
  }
  // Interface mínima do OpenCode (opção nas Configurações)
  if (kind === 'opencode' && ctx.getPrefs().openCodeMini) parts.push('--mini')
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
    // A tarefa vai por último: o Claude Code toma o argumento solto como primeira mensagem
    if (prompted && extra.prompt) parts.push('--', psQuote(extra.prompt))
    return { command: parts.join(' '), running: true, resumed, briefed: true, prompted }
  }
  // O OpenCode lê uma configuração extra (OPENCODE_CONFIG), somada à da pessoa: instruções e o
  // servidor MCP do CodingParty chegam já na abertura, mesmo que a pessoa digite direto no terminal.
  // Se a pessoa já usa OPENCODE_CONFIG, não mexe: as instruções vão com a primeira mensagem.
  if (kind === 'opencode' && !Object.keys(ctx.baseEnv).some((k) => k.toUpperCase() === 'OPENCODE_CONFIG')) {
    const briefing = ctx.briefingFileFor(id, agentBriefing(ctx.agentInstructions, role, ctx))
    const env = { OPENCODE_CONFIG: ctx.openCodeConfigFor(id, briefing, openCodePermission(role, ctx)) }
    return { command: parts.join(' '), running: true, resumed, briefed: true, env, prompted }
  }
  // Sem a configuração extra, o --prompt mandaria a tarefa sem as instruções: vai digitada
  if (kind === 'opencode' && prompted) {
    parts.splice(parts.indexOf('--prompt'), 2)
    prompted = false
  }
  return { command: parts.join(' '), running: true, resumed, briefed: false, prompted, env: bypassEnv }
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
  // A primeira tarefa foi na linha de comando
  prompted?: boolean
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
  ctx: SpawnContext,
  extra: LaunchExtra = {}
): Launch {
  const agent = AGENT_BINARIES[kind]
  switch (host.type) {
    case 'local': {
      if (kind === 'codex') {
        const executable = ctx.findExecutable('codex')
        const codex = executable && ctx.codexLaunchFor(id, executable, cwd || os.homedir(),
          agentBriefing(ctx.agentInstructions, role, ctx), extra.prompt, extra.bypass === true, codexNotifyOverride(ctx.signalCmd))
        if (codex) return { ...codex, agentRunning: true, resumed: false, briefed: true, prompted: Boolean(extra.prompt) }
      }
      const local = localAgentCommand(id, kind, cwd, role, resume, model, ctx, extra)
      return {
        prompted: local.prompted,
        file: resolveShell(),
        args: ['-NoLogo', ...(local.running ? [] : ['-NoExit']), '-Command', local.command ? `${UTF8_INIT}; ${local.command}` : UTF8_INIT],
        env: local.env,
        agentRunning: local.running,
        resumed: local.resumed,
        briefed: local.briefed
      }
    }
    case 'wsl': {
      // As variáveis do CodingParty atravessam para o Linux pelo WSLENV (/p converte caminhos).
      // A CLI chama o CodingParty.exe do Windows pela interoperabilidade do WSL.
      const script = `export PATH="$SPACEPART_BIN:$PATH"; exec ${agent ?? 'bash -l'}`
      const args = [...(host.distro ? ['-d', host.distro] : []), '--cd', cwd || '~', '--', 'bash', '-lc', script]
      const shared = 'SPACEPART_BIN/p:SPACEPART_EXE/p:SPACEPART_CLI:SPACEPART_BUS:SPACEPART_TOKEN:SPACEPART_TERMINAL_ID:SPACEPART_AGENT_KIND'
      const wslenv = process.env.WSLENV ? `${process.env.WSLENV}:${shared}` : shared
      return { ...resolveExecutable('wsl', args, ctx), env: { WSLENV: wslenv, SPACEPART_BIN: ctx.binDir } }
    }
    case 'ssh': {
      const remote = `${cwd ? `cd ${shQuote(cwd)} && ` : ''}exec ${agent ?? '$SHELL -l'}`
      return resolveExecutable('ssh', ['-t', host.target, remote], ctx)
    }
    case 'docker': {
      const script = agent ? `exec ${agent}` : 'command -v bash >/dev/null && exec bash -l || exec sh -l'
      return resolveExecutable('docker', ['exec', '-it', ...(cwd ? ['-w', cwd] : []), host.container, 'sh', '-lc', script], ctx)
    }
  }
}

export class PtyManager {
  private sessions = new Map<string, Session>()
  private stopping = false

  constructor(
    private ctx: SpawnContext,
    private on: Listeners
  ) {}

  spawn({ id, workspaceId, kind, cwd, roleId, host, resume, model, cols, rows, prompt, sharesFolder, bypass }: PtySpawnOptions): PtySpawnResult {
    if (this.stopping) throw new Error('O CodingParty está encerrando.')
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
    const launch = launchFor(id, kind, cwd, where, role, wantsResume, model, this.ctx, { prompt, sharesFolder, bypass })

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
        SPACEPART_TOKEN: this.ctx.tokenFor(id),
        SPACEPART_TERMINAL_ID: id,
        SPACEPART_AGENT_KIND: kind
      }
    })

    const now = Date.now()
    const s: Session = {
      agentRunning: kind !== 'shell' && launch.agentRunning,
      waiting: false,
      proc,
      kind,
      workspaceId,
      disposables: [],
      startedAt: now,
      buffer: '',
      offset: 0,
      lastInputAt: 0,
      draft: 0,
      lastKeyAt: 0,
      lastOutputAt: now,
      hooked: false,
      screen: new Terminal({ cols, rows, scrollback: SCREEN_SCROLLBACK, allowProposedApi: true }),
      state: 'idle',
      workStartedAt: now,
      cwd: cwd ?? '',
      local: where.type === 'local'
    }
    s.disposables.push(
      proc.onData((data) => this.handleOutput(id, s, data)),
      proc.onExit(({ exitCode }) => {
        clearTimeout(s.idleTimer)
        s.screen.dispose()
        this.sessions.delete(id)
        this.on.stopped?.(id)
        this.on.exit(id, exitCode)
      })
    )
    this.sessions.set(id, s)

    // Sem instruções na abertura (Codex, Freebuff e qualquer agente remoto), o briefing vai junto
    // com a primeira mensagem que o agente receber pelo CodingParty. Nada é digitado às cegas:
    // o agente pode estar numa tela de login ou de boas-vindas, onde um Enter faria outra coisa.
    // Não há briefing se o agente não abriu nem se a conversa foi retomada (ele já recebeu).
    const needsBriefing = kind !== 'shell' && launch.agentRunning && !launch.resumed && !launch.briefed
    // Tarefa inicial que não coube na linha de comando: digitada quando o agente ficar pronto
    if (prompt && kind !== 'shell' && launch.agentRunning && !launch.prompted) s.pendingPrompt = prompt
    if (needsBriefing) {
      const base = where.type === 'ssh' || where.type === 'docker' ? this.ctx.remoteInstructions : this.ctx.agentInstructions
      // Briefing digitado: o agente não tem MCP. Local, coordena pelo comando spacepart; remoto (SSH, Docker)
      // não tem nem a CLI, então fica o texto de sempre
      const remote = where.type === 'ssh' || where.type === 'docker'
      s.pendingBriefing = agentBriefing(base, role, this.ctx, remote)
    }
    return { replay: '', offset: 0 }
  }

  private handleOutput(id: string, s: Session, data: string): void {
    const now = Date.now()
    s.lastOutputAt = now
    s.offset += data.length
    s.buffer += data
    if (s.buffer.length > BUFFER_LIMIT) s.buffer = s.buffer.slice(s.buffer.length - BUFFER_LIMIT)
    s.screen.write(data)
    this.on.data(id, data, s.offset)

    // Com o estado vindo do agente, a tela não decide quando ele começa (redesenhos e o
    // cursor piscando não são trabalho); o silêncio longo só cobre uma interrupção com Esc
    const isEcho = now - s.lastInputAt < ECHO_WINDOW_MS
    if (!s.hooked && !isEcho && s.state === 'idle') {
      s.state = 'working'
      s.workStartedAt = now
      this.on.status({ id, state: 'working', notify: false })
    }
    clearTimeout(s.idleTimer)
    s.idleTimer = setTimeout(
      () => {
        if (s.state !== 'working') return
        s.state = 'idle'
        const worked = s.lastOutputAt - s.workStartedAt >= MIN_WORK_MS
        const pastStartup = Date.now() - s.startedAt > STARTUP_GRACE_MS
        this.on.status({ id, state: 'idle', notify: !s.hooked && worked && pastStartup })
      },
      s.hooked ? HOOKED_IDLE_AFTER_MS : IDLE_AFTER_MS
    )
    // Primeira tarefa à espera: entra quando a tela do agente se acalma pela primeira vez
    if (s.pendingPrompt && !s.hooked) {
      clearTimeout(s.promptTimer)
      s.promptTimer = setTimeout(() => this.sendPendingPrompt(id), IDLE_AFTER_MS)
    }
  }

  private sendPendingPrompt(id: string): void {
    const s = this.sessions.get(id)
    if (!s?.pendingPrompt) return
    const text = s.pendingPrompt
    s.pendingPrompt = undefined
    void this.submit(id, text)
  }

  // Aviso do próprio agente (ver agent-signals.ts)
  applySignal(id: string, signal: AgentSignal): void {
    const s = this.sessions.get(id)
    if (!s) return
    s.waiting = signal === 'waiting'
    const now = Date.now()
    // "busy" e "waiting" só vêm de quem avisa tudo (Claude Code, OpenCode); o Codex só avisa o fim
    if (signal !== 'finished') s.hooked = true
    if (signal === 'busy') {
      if (s.state !== 'working') {
        s.state = 'working'
        s.workStartedAt = now
        this.on.status({ id, state: 'working', notify: false })
      }
      return
    }
    clearTimeout(s.idleTimer)
    const wasWorking = s.state === 'working'
    s.state = 'idle'
    const pastStartup = now - s.startedAt > STARTUP_GRACE_MS
    if (signal === 'waiting') this.on.status({ id, state: 'idle', notify: true, reason: 'waiting' })
    else this.on.status({ id, state: 'idle', notify: pastStartup && (wasWorking || s.hooked), reason: 'done' })
    if (s.pendingPrompt) this.sendPendingPrompt(id)
  }

  // Observa a pasta de sinais: <terminal>.state (estado) e <terminal>.session (conversa do OpenCode)
  watchSignals(): void {
    const dir = this.ctx.signalsDir
    const read = (name: string): void => {
      const dot = name.lastIndexOf('.')
      if (dot < 0) return
      const id = name.slice(0, dot)
      const ext = name.slice(dot + 1)
      let text: string
      try {
        text = readFileSync(join(dir, name), 'utf8')
      } catch {
        return
      }
      if (ext === 'session') {
        const sessionId = text.trim()
        if (/^[\w-]{4,200}$/.test(sessionId) && this.sessions.get(id)?.kind === 'opencode') this.ctx.openCodeSessions.set(id, sessionId)
        return
      }
      if (ext !== 'state') return
      const s = this.sessions.get(id)
      if (!s || text === s.lastSignal) return
      s.lastSignal = text
      const signal = parseSignal(text)
      if (signal) this.applySignal(id, signal)
    }
    try {
      watch(dir, (_event, name) => {
        if (name) read(name.toString())
      })
    } catch {
      // sem observação: fica a leitura da tela
    }
  }

  // Últimas linhas com texto da tela do agente (como ele mostra agora, sem cores)
  readScreen(id: string, maxLines = 40): string | undefined {
    const s = this.sessions.get(id)
    if (!s) return undefined
    const buffer = s.screen.buffer.active
    const lines: string[] = []
    for (let i = 0; i < buffer.length; i++) lines.push(buffer.getLine(i)?.translateToString(true) ?? '')
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
    return lines.slice(-maxLines).join('\n')
  }

  // Terminais rodando (para o celular)
  list(): { id: string; workspaceId: string; kind: AgentKind; state: 'working' | 'idle' }[] {
    return [...this.sessions].map(([id, s]) => ({ id, workspaceId: s.workspaceId, kind: s.kind, state: s.state }))
  }

  // Workspace e pasta de um terminal rodando
  infoOf(id: string): { workspaceId: string; cwd: string; kind: AgentKind } | undefined {
    const s = this.sessions.get(id)
    return s ? { workspaceId: s.workspaceId, cwd: s.cwd, kind: s.kind } : undefined
  }

  hasPendingPrompt(id: string): boolean {
    return Boolean(this.sessions.get(id)?.pendingPrompt)
  }

  // Encerra a pedido de outro agente: a interface fica sabendo (o nó mostra "Encerrado")
  stop(id: string): void {
    if (!this.sessions.has(id)) return
    this.kill(id)
    this.on.exit(id, 0)
  }

  stateOf(id: string): 'working' | 'idle' | undefined {
    return this.sessions.get(id)?.state
  }

  // Momento da última mudança de estado (para saber se um agente parado está parado há tempo)
  lastOutputAt(id: string): number | undefined {
    return this.sessions.get(id)?.lastOutputAt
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

  // Teclas da pessoa (vindas do terminal na tela)
  userWrite(id: string, data: string): void {
    const s = this.sessions.get(id)
    if (!s) return
    s.draft = trackDraft(s.draft, data)
    s.lastKeyAt = Date.now()
    this.write(id, data)
  }

  // Espera a pessoa parar de digitar e enviar (ou apagar) o que estava escrevendo
  private async waitForDraft(id: string, expiresAt?: number): Promise<boolean> {
    for (;;) {
      const s = this.sessions.get(id)
      if (!s || (expiresAt !== undefined && Date.now() >= expiresAt)) return false
      const quiet = Date.now() - s.lastKeyAt
      if (quiet >= TYPING_PAUSE_MS && (s.draft === 0 || quiet >= DRAFT_GIVE_UP_MS)) return true
      await sleep(DRAFT_POLL_MS)
    }
  }

  canDispatchTask(id: string): boolean {
    const s = this.sessions.get(id)
    return Boolean(s?.agentRunning && s.offset && !s.waiting && !s.pendingPrompt && s.state === 'idle' &&
      s.draft === 0 && Date.now() - s.lastKeyAt >= TYPING_PAUSE_MS &&
      (s.hooked || Date.now() - s.startedAt >= STARTUP_GRACE_MS))
  }

  // Entrada vinda do bus nunca usa o caminho que executa linhas num shell.
  async submitAgent(id: string, text: string, beforeWrite?: () => boolean, expiresAt?: number): Promise<boolean> {
    const s = this.sessions.get(id)
    if (!s?.agentRunning) return false
    if (beforeWrite ? !this.canDispatchTask(id) : !(await this.waitForDraft(id, expiresAt))) return false
    if (this.sessions.get(id) !== s || s.waiting) return false
    const clean = text.replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, '')
    return this.submitPrompt(id, s, clean, expiresAt, beforeWrite)
  }

  // Envia um texto como se a pessoa tivesse digitado e apertado Enter.
  async submit(id: string, text: string): Promise<void> {
    if (!(await this.waitForDraft(id))) return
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
    await this.submitPrompt(id, s, text)
  }

  private submitPrompt(id: string, s: Session, text: string, expiresAt?: number, beforeWrite?: () => boolean): Promise<boolean> {
    const pending = (s.promptWrites ?? Promise.resolve(true)).catch(() => false).then(() => {
      if (this.sessions.get(id) !== s) return false
      return this.writePrompt(id, s, text, expiresAt, beforeWrite)
    })
    s.promptWrites = pending
    return pending
  }

  private async writePrompt(id: string, s: Session, text: string, expiresAt?: number, beforeWrite?: () => boolean): Promise<boolean> {
    // Primeira mensagem pelo CodingParty: leva junto as instruções (ver spawn)
    if (s.pendingBriefing) {
      text = `${s.pendingBriefing}\n\n---\n\n${text}`
    }
    // O Codex recebe uma colagem completa, seguida de Enter em outra escrita.
    const codex = s.kind === 'codex'
    const pasted = codex ? text.replace(/\r\n/g, '\n') : text.replace(/\r?\n/g, '\r')
    const payload = codex || text.includes('\n') ? `\x1b[200~${pasted}\x1b[201~` : text
    const delay = codex ? Math.min(2000, 350 + Math.ceil(Buffer.byteLength(text, 'utf8') / 40)) : ENTER_DELAY_MS
    if (expiresAt !== undefined && Date.now() + delay >= expiresAt) return false
    if (beforeWrite && (!this.canDispatchTask(id) || !beforeWrite())) return false
    this.write(id, payload)
    s.pendingBriefing = undefined
    await sleep(delay)
    if (this.sessions.get(id) !== s) return false
    this.write(id, '\r')
    return true
  }

  resize(id: string, cols: number, rows: number): void {
    if (cols < 1 || rows < 1) return
    const s = this.sessions.get(id)
    if (!s) return
    // O redesenho que o programa faz após o redimensionamento não é trabalho do agente
    s.lastInputAt = Date.now()
    try {
      s.screen.resize(cols, rows)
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
    clearTimeout(s.promptTimer)
    for (const d of s.disposables) d.dispose()
    s.screen.dispose()
    this.sessions.delete(id)
    try {
      s.proc.kill()
    } catch {
      // já tinha saído
    }
    this.on.stopped?.(id)
  }

  // Devolve os terminais encerrados
  killWorkspace(workspaceId: string): string[] {
    const ids = [...this.sessions].filter(([, s]) => s.workspaceId === workspaceId).map(([id]) => id)
    for (const id of ids) this.kill(id)
    return ids
  }

  shutdown(): void {
    this.stopping = true
    for (const id of [...this.sessions.keys()]) this.kill(id)
  }
}
