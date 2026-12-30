import { isAsking } from '../core/screen-question'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, watch } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import type {
  AgentKind,
  AgentUsage,
  ChatSnapshot,
  ClaudeModel,
  Prefs,
  PtyOutput,
  PtySpawnOptions,
  PtyStatusEvent,
  Role,
  RolePermissions,
  TerminalHost
} from '@shared/ipc'
import { BYPASS_FLAGS, REFUSED_OPTIONS, SETUP_AGENTS } from '@shared/ipc'
import { getLanguage, t } from '@shared/i18n'
import { AgentScreen } from '../core/agent-screen'
import { OutputBatch } from '../core/output-batch'
import type { Disposable, StartProcess, TerminalProcess } from '../core/pty-host-client'
import { codexNotifyOverride, parseSignal, type AgentSignal } from './agent-signals'
import { secondBrainBriefing } from './second-brain'
import { claudeUsage, openCodeUsage } from './usage'
import type { RunningAgent } from '../core/permission-switch'
import type { AgentMode, LaunchTuning } from '@shared/ipc'
import { canReadChat, ConversationReader, findCodexSession } from '../core/conversation'

interface Listeners {
  stopped?(id: string): void
  // Saída para a janela: só dos terminais que estão à vista
  output(items: PtyOutput[]): void
  exit(id: string, exitCode: number): void
  // O processo dos terminais caiu e levou este junto (exit também é chamado)
  lost?(id: string, workspaceId: string): void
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
  // Instruções do CodingParty para os agentes (uma linha), no idioma atual do app a cada leitura
  agentInstructions: string
  // Versão para terminais por SSH ou Docker, que não têm a CLI spacepart
  remoteInstructions: string
  // Escreve a configuração MCP do terminal e devolve o caminho do arquivo
  mcpConfigFor(terminalId: string): string
  codexLaunchFor(id: string, executable: string, cwd: string, instructions: string, prompt: string | undefined,
    bypass: boolean, notify: string | undefined, session: string | undefined, trusted: boolean, tuning?: LaunchTuning): { file: string; args: string[]; env: Record<string, string> } | undefined
  // Pastas em que a pessoa confia: avisa o agente e devolve as opções dele (ver agent-trust.ts)
  trust: { has(folder: string): boolean; prepare(kind: AgentKind, folder: string): string[] }
  tokenFor(terminalId: string): string
  // Grava as instruções do agente num arquivo e devolve o caminho
  briefingFileFor(terminalId: string, text: string): string
  // Configuração extra do OpenCode (instruções + MCP) do terminal; devolve o caminho do arquivo
  openCodeConfigFor(terminalId: string, briefingFile: string, major: number, permission?: Record<string, unknown>, tuning?: LaunchTuning, folder?: string): string
  // Configuração do Claude Code com o gancho da trava de segurança; devolve o caminho
  claudeSettingsFor(terminalId: string, unguarded: boolean, folder: string): string | undefined
  // ID da conversa do Claude Code de cada terminal (para retomar a conversa certa)
  claudeSessions: { get(terminalId: string): string | undefined; set(terminalId: string, sessionId: string): void }
  // ID da conversa do OpenCode de cada terminal (gravado pelo plugin do CodingParty)
  openCodeSessions: { get(terminalId: string): string | undefined; set(terminalId: string, sessionId: string): void }
  // A conversa de onde este agente foi copiado
  forkOf(terminalId: string): string | undefined
  linkFor(terminalId: string): string
  codexSessions: { get(terminalId: string): string | undefined; set(terminalId: string, file: string): void }
  // Pasta em que cada agente de CONTINUES_FOLDER já conversou: sem conversa nenhuma, pedir para
  // continuar faria alguns deles nem abrir
  folderTalks: { get(terminalId: string): string | undefined; set(terminalId: string, cwd: string): void }
  // Caminho do executável (.exe/.cmd) no PATH dos terminais, ou null se não estiver instalado
  findExecutable(name: string): string | null
  findRole(id: string | undefined): Role | undefined
  getPrefs(): Prefs
  // Pasta do segundo cérebro configurada (e a nota de entrada dela), se existir
  secondBrain(): { dir: string; entry?: string } | undefined
}

// Um terminal desenhado na janela. Fora da vista, ele não recebe nada; ao voltar, recebe a tela pronta.
interface View {
  token: number
  visible: boolean
  // Falta alguma coisa nele: a próxima entrega é a tela inteira
  missed: boolean
  preparing: boolean
  // Enviado e ainda não desenhado
  unread: number
}

interface Session {
  agentRunning: boolean
  waiting: boolean
  // Já recebeu um pedido por aqui
  talked?: boolean
  proc: TerminalProcess
  kind: AgentKind
  workspaceId: string
  disposables: Disposable[]
  startedAt: number
  // Fim da saída crua do OpenCode (o consumo dele é lido dali)
  tail: string
  // Já escreveu alguma coisa
  started: boolean
  view?: View
  // Saída que ainda não entrou na cópia da tela; passando do limite, o programa espera
  pending: number
  paused: boolean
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
  // Cópia da tela com o histórico: outros agentes leem dela e as telas são montadas a partir dela
  screen: AgentScreen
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
  // Como abriu: sem pedir aprovação, e sem a trava de segurança
  bypass: boolean
  unguarded: boolean
  resumed: boolean
  // Codex: já achou o arquivo da conversa desta abertura, e quando procurou
  codexFile?: string
  answeredAt?: number
  // Avisa quando começa a trabalhar: dá para conferir se o primeiro pedido foi aceito
  reports: boolean
  openCode2: boolean
  codexLookedAt?: number
}

const TAIL_LIMIT = 40_000
const CODEX_LOOK_MS = 2500
// Uma entrega por quadro para a janela
const FRAME_MS = 16
// A janela está atrasada além disto: pula o meio e recebe a tela inteira quando alcançar
const MAX_UNREAD = 1_000_000
// Saída acumulada que faz o programa esperar, e quando ele volta
const PAUSE_AT = 2_000_000
const RESUME_AT = 200_000
// Saída logo depois de uma tecla é eco, não trabalho do agente
const ECHO_WINDOW_MS = 600
// Silêncio que conta como "parou"
const IDLE_AFTER_MS = 3000
// Só avisa se trabalhou pelo menos isso e não está na partida do processo
const MIN_WORK_MS = 2000
const STARTUP_GRACE_MS = 8000
// Linhas guardadas da tela de quem fechou, para dizer o motivo
const LAST_WORDS = 24
// Com o estado vindo do próprio agente, silêncio só conta como parada depois disto
const HOOKED_IDLE_AFTER_MS = 20000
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

function resolveShell(ctx: SpawnContext): string {
  return (cachedShell ??= ctx.findExecutable('pwsh.exe') ? 'pwsh.exe' : 'powershell.exe')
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

// Quem só sabe continuar a última conversa da pasta. O Claude Code, o Codex e o OpenCode voltam à
// conversa de cada terminal.
const CONTINUES_FOLDER: AgentKind[] = ['freebuff', 'zcode', 'kilo', 'qwen', 'kimi', 'pi', 'grok', 'agy']
const codexSessionId = (file: string): string | undefined => /([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.jsonl$/i.exec(file)?.[1]

// Como instalar cada agente (o mesmo catálogo da janela Primeiros passos)
function installHint(kind: AgentKind): string | undefined {
  const agent = SETUP_AGENTS.find((a) => a.id === kind)
  return agent && (agent.command ?? t('agentsetup.installHintUrl', { url: agent.url }))
}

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
    !perms.commands && t('agentsetup.block.commands'),
    !perms.edit && t('agentsetup.block.edit'),
    !perms.web && t('agentsetup.block.web'),
    perms.commands && !perms.admin && t('agentsetup.block.admin')
  ].filter(Boolean)
  return blocked.length ? t('agentsetup.restrictions', { list: blocked.join(', ') }) : ''
}

// Sem as ferramentas MCP spacepart_* (todos menos Claude Code, OpenCode e Codex no Windows), o agente
// conversa e delega pelo comando spacepart. "Só coordena" então libera esse comando e nenhum outro.
// Texto com os comandos equivalentes: agentsetup.mcpEquivalents

function cliOnlyRestrictions(perms: Required<RolePermissions>): string {
  const extra = [!perms.edit && t('agentsetup.cliOnly.noEdit'), !perms.web && t('agentsetup.cliOnly.noWeb')].filter(Boolean)
  return t('agentsetup.cliOnly', { extra: extra.length ? `; ${extra.join('; ')}` : '' })
}

function agentBriefing(base: string, role: Role | undefined, ctx: SpawnContext, mcp = true): string {
  if (!role) return base
  const brain = brainFor(role, ctx)
  const parts = [base, t('agentsetup.roleLine', { name: role.name, instructions: role.instructions })]
  const perms = effectivePermissions(role, ctx)
  // Sem MCP, bloquear comandos tiraria o único jeito de coordenar: fica só o spacepart
  const restrictions = !mcp && !perms.commands ? cliOnlyRestrictions(perms) : restrictionsText(perms)
  if (restrictions) parts.push(restrictions)
  if (!mcp && /spacepart_/.test(role.instructions)) parts.push(t('agentsetup.mcpEquivalents'))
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

function openCodePermission(role: Role | undefined, ctx: SpawnContext, unguarded: boolean): Record<string, unknown> | undefined {
  const perms = effectivePermissions(role, ctx)
  const permission: Record<string, unknown> = {}
  // Primeiro o que pergunta; o que o papel bloqueia vem depois e vale mais
  const bash: Record<string, string> = ctx.getPrefs().securityGuard && !unguarded ? Object.fromEntries(GUARD_PATTERNS.map((p) => [p, 'ask'])) : {}
  if (!perms.admin) for (const p of ADMIN_PATTERNS) bash[p] = 'deny'
  if (!perms.commands) permission.bash = 'deny'
  else if (Object.keys(bash).length) permission.bash = bash
  if (!perms.edit) permission.edit = 'deny'
  if (!perms.web) permission.webfetch = 'deny'
  return Object.keys(permission).length ? permission : undefined
}

// Só o que o papel bloqueia continua valendo (sem regra, o OpenCode 2 já permite, menos ler .env)
function withoutAsking(permission: Record<string, unknown> = {}): Record<string, unknown> {
  const { bash, ...rest } = permission
  const blocked = typeof bash === 'object' ? Object.entries(bash as object).filter(([, effect]) => effect !== 'ask') : []
  return { read: 'allow', ...rest, ...(typeof bash === 'string' ? { bash } : blocked.length ? { bash: Object.fromEntries(blocked) } : {}) }
}

// O Claude Code guarda cada conversa em ~/.claude/projects/<pasta com tudo que não é letra
// ou número trocado por "-">/<id>.jsonl. Sem o arquivo, "--resume" falharia e o agente não abriria.
export function claudeTranscript(cwd: string, sessionId: string): string {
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
  // Sem a trava de segurança
  unguarded?: boolean
  // Versão do OpenCode instalado (a 2 abre de outro jeito)
  openCode?: number
  // O programa recusou as opções do app: abre só ele, e as instruções vão com a primeira mensagem
  plain?: boolean
  // Conversa de onde esta é copiada, modelo, esforço e modo
  tuning?: LaunchTuning
}

const LATE_WAIT_MS = 4000
// Num computador ocupado o programa pode levar bem mais para desenhar a primeira tela
const BLANK_GIVE_UP_MS = 90_000
const MODEL_GIVE_UP_MS = 45_000
// Linhas com " · " que não são a do modelo: a do começo, com a pasta, e a de antes de carregar
const NO_MODEL = /Default · Default model|oc mini v|[A-Za-z]:[\\/]/
const ACCEPT_LOOK_MS = 2500
const ACCEPT_LOOKS = 12
const RESEND_LOOK = 7
const squash = (text: string): string => text.replace(/[\s│┃|]+/g, '')
const CLAUDE_MODES: Record<AgentMode, string> = { pergunta: 'default', edita: 'acceptEdits', plano: 'plan', auto: 'auto' }

// O OpenCode 2 trocou opções da 1. Sem resposta, vale a atual
function openCodeMajor(exe: string): Promise<number> {
  return new Promise((resolve) => {
    const script = /\.(cmd|bat)$/i.test(exe)
    execFile(script ? process.env.ComSpec || 'cmd.exe' : exe, script ? ['/d', '/s', '/c', `""${exe}" --version"`] : ['--version'],
      { timeout: 5000, windowsHide: true, windowsVerbatimArguments: script, encoding: 'utf8' },
      (_, out) => resolve(Number(/(\d+)\.\d+\.\d+/.exec(out ?? '')?.[1] ?? 2)))
  })
}

// "Unrecognized flag: --mini": a versão instalada não conhece uma opção que o app usa
const REFUSED = /\b(unrecognized|unknown|unexpected|invalid|no such)\s+(command[- ]line\s+)?(flag|option|argument|switch)/i
const REFUSED_WITHIN_MS = 20_000

// Tarefa que dá para passar na linha de comando do PowerShell. Aspas duplas somem no caminho até
// o programa (PowerShell 5.1) e quebras de linha cortam o comando: nesses casos ela é digitada.
const promptFitsCommandLine = (text: string): boolean => text.length <= 4000 && !/["\r\n`]/.test(text)

// Caminho absoluto numa regra de permissão do Claude Code: //c/Users/…
const claudePath = (path: string): string => `//${path.replace(/^([a-z]):/i, (_, drive: string) => drive.toLowerCase()).replace(/\\/g, '/')}`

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
    const hint = installHint(kind)
    const lines = [
      t('agentsetup.notFound', { name: AGENT_NAMES[kind] }),
      ...(hint ? [t('agentsetup.installRun', { command: hint })] : []),
      t('agentsetup.restartTerminal')
    ]
    const command = lines.map((l) => `Write-Host ${psQuote(l)} -ForegroundColor Yellow`).join('; ')
    return { command, running: false, resumed: false, briefed: false }
  }

  if (extra.plain) return { command: `& ${psQuote(exe)}`, running: true, resumed: false, briefed: false }

  const openCode2 = kind === 'opencode' && (extra.openCode ?? 2) >= 2
  const mini = kind === 'opencode' && ctx.getPrefs().openCodeMini
  const parts = [`& ${psQuote(exe)}`, ...(cwd ? ctx.trust.prepare(kind, cwd) : [])]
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
      // Copiada de outra conversa: começa com tudo o que ela tinha, num arquivo só dela
      const { fork } = extra.tuning ?? {}
      if (fork && claudeConversationExists(cwd ?? '', fork)) {
        parts.push('--resume', psQuote(fork), '--fork-session')
        resumed = true
      }
      parts.push('--session-id', psQuote(sessionId))
    }
  } else if (kind === 'opencode') {
    // Interface mínima (opção nas Configurações): um comando na versão 2, uma opção na 1
    if (mini) parts.push(openCode2 ? 'mini' : '--mini')
    // A versão 2 divide um servidor entre todas as janelas, e ele não veria a configuração deste
    // agente: cada um abre o seu
    if (openCode2) parts.push('--standalone')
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
  } else if (resume && CONTINUES_FOLDER.includes(kind) && ctx.folderTalks.get(id) === (cwd ?? '')) {
    parts.push('--continue')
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
  if (extra.bypass && BYPASS_FLAGS[kind] && !(openCode2 && mini)) {
    parts.push(...BYPASS_FLAGS[kind]!)
    if (kind === 'kilo') bypassEnv = { KILO_NO_DAEMON: '1' }
  }
  if (kind === 'claude') {
    if (model) parts.push('--model', psQuote(model))
    const { effort, mode } = extra.tuning ?? {}
    if (effort) parts.push('--effort', psQuote(effort))
    if (mode && !extra.bypass) parts.push('--permission-mode', psQuote(CLAUDE_MODES[mode]))
    // Instruções por arquivo: nada de aspas ou quebras de linha passando pela linha de comando
    parts.push('--append-system-prompt-file', psQuote(ctx.briefingFileFor(id, agentBriefing(ctx.agentInstructions, role, ctx))))
    // Pasta do segundo cérebro liberada mesmo trabalhando em outro projeto
    const brain = brainFor(role, ctx)
    if (brain) parts.push('--add-dir', psQuote(brain.dir))
    // O que o papel bloqueia (só coordena, sem comandos, sem editar, sem internet, sem administrador)
    const blocked = blockedTools(role, ctx)
    if (blocked.length) parts.push('--disallowedTools', ...blocked.map(psQuote))
    // Imagens dos geradores: o agente abre o que pediu para conferir o resultado. Só leitura: com
    // --add-dir, o Claude Code pararia em toda abertura para perguntar se a pasta é de confiança
    const allowed = [`Read(${claudePath(ctx.imagesDir)}/**)`]
    if (ctx.getPrefs().autoAllowSpacepartTools) allowed.push('mcp__spacepart', 'Bash(spacepart:*)')
    parts.push('--allowedTools', ...allowed.map(psQuote))
    // Trava de segurança (um gancho confere cada comando) e a barra de status que lê os limites do plano
    const settings = ctx.claudeSettingsFor(id, extra.unguarded === true, cwd ?? '')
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
    let permission = openCodePermission(role, ctx, extra.unguarded === true)
    // A interface mínima da versão 2 não tem --auto: o "não perguntar" vai na configuração
    if (openCode2 && mini && extra.bypass) permission = withoutAsking(permission)
    const env = { OPENCODE_CONFIG: ctx.openCodeConfigFor(id, briefing, openCode2 ? 2 : 1, permission, extra.tuning, cwd ?? '') }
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

function missingRemoteTool(name: string): string[] {
  switch (name) {
    case 'ssh':
      return [t('agentsetup.missing.ssh'), t('agentsetup.missing.sshHint')]
    case 'docker':
      return [t('agentsetup.missing.docker'), t('agentsetup.missing.dockerHint')]
    case 'wsl':
      return [t('agentsetup.missing.wsl'), t('agentsetup.missing.wslHint')]
    default:
      return [t('agentsetup.notFound', { name })]
  }
}

// Prepara um comando do Windows (ssh, docker, wsl) para o node-pty. Um .cmd/.bat precisa
// passar pelo cmd.exe. Sem o programa instalado, abre um PowerShell explicando o que falta
// (em vez de o terminal ficar em branco).
function resolveExecutable(name: string, args: string[], ctx: SpawnContext): Launch {
  const path = ctx.findExecutable(name)
  if (!path) {
    const message = missingRemoteTool(name)
      .map((l) => `Write-Host ${psQuote(l)} -ForegroundColor Yellow`)
      .join('; ')
    return {
      file: resolveShell(ctx),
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
      if (kind === 'codex' && !extra.plain) {
        const executable = ctx.findExecutable('codex')
        const file = resume ? ctx.codexSessions.get(id) : undefined
        const session = file && existsSync(file) ? codexSessionId(file) : undefined
        const codex = executable && ctx.codexLaunchFor(id, executable, cwd || os.homedir(),
          agentBriefing(ctx.agentInstructions, role, ctx), extra.prompt, extra.bypass === true, codexNotifyOverride(ctx.signalCmd), session, Boolean(cwd && ctx.trust.has(cwd)), { ...extra.tuning, fork: session ? undefined : codexSessionId(extra.tuning?.fork ?? '') })
        if (codex) return { ...codex, agentRunning: true, resumed: Boolean(session ?? extra.tuning?.fork), briefed: true, prompted: Boolean(extra.prompt) }
      }
      const local = localAgentCommand(id, kind, cwd, role, resume, model, ctx, extra)
      return {
        prompted: local.prompted,
        file: resolveShell(ctx),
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
      const shared = 'SPACEPART_BIN/p:SPACEPART_EXE/p:SPACEPART_CLI:SPACEPART_BUS:SPACEPART_TOKEN:SPACEPART_TERMINAL_ID:SPACEPART_AGENT_KIND:SPACEPART_LANG'
      const wslenv = process.env.WSLENV ? `${process.env.WSLENV}:${shared}` : shared
      return { ...resolveExecutable('wsl', args, ctx), env: { WSLENV: wslenv, SPACEPART_BIN: ctx.binDir } }
    }
    case 'ssh': {
      // O ~ (pasta da pessoa do outro lado) só vale fora das aspas
      const folder = cwd && (/^~(\/|$)/.test(cwd) ? `~${cwd.length > 2 ? `/${shQuote(cwd.slice(2))}` : ''}` : shQuote(cwd))
      const remote = `${folder ? `cd ${folder} && ` : ''}exec ${agent ?? '$SHELL -l'}`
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
  private lastWords = new Map<string, string>()
  // Quem não aceitou as opções do app (e a primeira tarefa, que ficou por fazer)
  private refused = new Map<string, { prompt?: string }>()
  private stopping = false
  private batch = new OutputBatch<string>(FRAME_MS, (items) => this.on.output(items.map(({ key, data, whole }) => ({ id: key, data, whole }))))

  constructor(
    private ctx: SpawnContext,
    private on: Listeners,
    private startProcess: StartProcess
  ) {}

  // Termina quando o programa abriu
  async spawn({ id, workspaceId, kind, cwd, roleId, host, resume, model, cols, rows, prompt, sharesFolder, bypass, unguarded, fork, modelName, effort, mode }: PtySpawnOptions): Promise<void> {
    if (this.stopping) throw new Error(t('agentsetup.shuttingDown'))
    // Processo já rodando (troca de workspace, ou StrictMode montando duas vezes)
    const existing = this.sessions.get(id)
    if (existing) {
      this.resize(id, cols, rows)
      // Quem pediu achava que ele estava desligado: o pedido não se perde
      if (prompt) void this.submit(id, prompt)
      return existing.proc.started
    }

    const where: TerminalHost = host ?? { type: 'local' }
    const role = this.ctx.findRole(roleId)
    // Retomar só vale para agentes locais (do outro lado não dá para saber se há conversa)
    const wantsResume = Boolean(resume) && where.type === 'local' && this.ctx.getPrefs().resumeConversations
    let openCode: number | undefined
    const openCodeExe = kind === 'opencode' && where.type === 'local' && this.ctx.findExecutable('opencode')
    if (openCodeExe) {
      openCode = await openCodeMajor(openCodeExe)
      if (this.stopping) throw new Error(t('agentsetup.shuttingDown'))
      // Dois pedidos para o mesmo terminal enquanto a versão era conferida
      const other = this.sessions.get(id)
      if (other) return other.proc.started
    }
    const refused = this.refused.get(id)
    prompt ??= refused?.prompt
    const plain = refused !== undefined
    if (refused) refused.prompt = undefined
    const launch = launchFor(id, kind, cwd, where, role, wantsResume, model, this.ctx, { prompt, sharesFolder, bypass, unguarded, openCode, plain, tuning: { fork, modelName, effort, mode } })

    const proc = this.startProcess(launch.file, launch.args, {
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
        SPACEPART_AGENT_KIND: kind,
        SPACEPART_LINK: this.ctx.linkFor(id),
        // Idioma do app na abertura: a CLI spacepart e o servidor MCP respondem nele
        SPACEPART_LANG: getLanguage()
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
      tail: '',
      started: false,
      pending: 0,
      paused: false,
      lastInputAt: 0,
      draft: 0,
      lastKeyAt: 0,
      lastOutputAt: now,
      hooked: false,
      // Sem tela à vista, quem responde às perguntas do programa é a cópia
      screen: new AgentScreen(cols, rows, (reply) => {
        if (this.sessions.get(id) === s && !this.isShown(s)) s.proc.write(reply)
      }),
      state: 'idle',
      workStartedAt: now,
      cwd: cwd ?? '',
      local: where.type === 'local',
      bypass: bypass === true,
      unguarded: unguarded === true,
      reports: where.type === 'local' && launch.briefed === true && (kind === 'claude' || kind === 'opencode'),
      openCode2: (openCode ?? 0) >= 2,
      resumed: launch.resumed,
      codexFile: kind === 'codex' && launch.resumed ? this.ctx.codexSessions.get(id) : undefined
    }
    s.disposables.push(
      proc.onData((data) => this.handleOutput(id, s, data)),
      proc.onExit(({ exitCode, lost }) => {
        clearTimeout(s.idleTimer)
        clearTimeout(s.promptTimer)
        this.sessions.delete(id)
        this.on.stopped?.(id)
        if (lost) this.on.lost?.(id, workspaceId)
        // As últimas linhas ainda podem estar a caminho da tela
        s.screen.write('', () => {
          this.sendLastScreen(id, s)
          this.lastWords.set(id, s.screen.lastLines(LAST_WORDS))
          s.screen.dispose()
          // Opção que esta versão do programa não conhece: a janela abre de novo, sem as opções do app.
          // Com um papel que bloqueia algo, não: sem as opções, o bloqueio sumiria
          const free = Object.values(effectivePermissions(role, this.ctx)).every(Boolean)
          if (!plain && free && exitCode !== 0 && s.agentRunning && s.local && !s.talked && Date.now() - s.startedAt < REFUSED_WITHIN_MS && REFUSED.test(s.screen.lastLines(LAST_WORDS) ?? '')) {
            this.refused.set(id, { prompt })
            return this.on.exit(id, REFUSED_OPTIONS)
          }
          this.on.exit(id, exitCode)
        })
      })
    )
    this.sessions.set(id, s)
    this.lastWords.delete(id)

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
    try {
      await proc.started
    } catch (err) {
      if (this.sessions.get(id) === s) this.kill(id)
      if (where.type === 'local' && cwd && !existsSync(cwd)) throw new Error(t('agentsetup.folderMissing', { cwd }))
      throw err
    }
  }

  // ---------- O que a janela mostra ----------

  // Um terminal da janela passou a desenhar este agente (token diz qual, se ele for trocado por outro)
  attach(id: string, token: number, visible: boolean): void {
    const s = this.sessions.get(id)
    if (!s) return
    this.batch.drop(id)
    s.view = { token, visible, missed: true, preparing: false, unread: 0 }
    this.sendScreen(id, s)
  }

  detach(id: string, token: number): void {
    const s = this.sessions.get(id)
    if (s?.view?.token !== token) return
    s.view = undefined
    this.batch.drop(id)
  }

  setVisible(id: string, token: number, visible: boolean): void {
    const s = this.sessions.get(id)
    if (s?.view?.token !== token) return
    s.view.visible = visible
    this.sendScreen(id, s)
  }

  // A janela desenhou o que recebeu
  drawn(id: string, token: number, length: number): void {
    const s = this.sessions.get(id)
    if (s?.view?.token !== token) return
    s.view.unread = Math.max(0, s.view.unread - length)
    this.sendScreen(id, s)
  }

  // A janela fechou, caiu ou recarregou
  detachAll(): void {
    for (const [id, s] of this.sessions) {
      s.view = undefined
      this.batch.drop(id)
    }
  }

  // Na partida o terminal conta como visível: alguns agentes perguntam as cores da tela ao abrir, e
  // só a janela sabe responder
  private isShown(s: Session): boolean {
    return Boolean(s.view && (s.view.visible || Date.now() - s.startedAt < STARTUP_GRACE_MS))
  }

  // Entrega a tela inteira, se falta alguma coisa e ela está à vista
  private sendScreen(id: string, s: Session): void {
    const { view } = s
    if (!view?.missed || view.preparing || view.unread > RESUME_AT || !this.isShown(s)) return
    view.preparing = true
    // Espera a saída que já chegou entrar na cópia; a que vier depois segue como continuação
    s.screen.write('', () => {
      view.preparing = false
      if (s.view !== view || this.sessions.get(id) !== s || !this.isShown(s)) return
      const data = s.screen.snapshot()
      view.missed = false
      view.unread += data.length
      this.batch.replace(id, data)
    })
  }

  // O programa saiu: a tela dele não muda mais, então vai completa mesmo fora da vista
  private sendLastScreen(id: string, s: Session): void {
    if (s.view?.missed) this.batch.replace(id, s.screen.snapshot())
    this.batch.flush()
  }

  private deliver(id: string, s: Session, data: string): void {
    s.pending -= data.length
    if (s.paused && s.pending <= RESUME_AT) {
      s.paused = false
      s.proc.resume()
    }
    const { view } = s
    if (!view || view.missed) return
    if (!this.isShown(s) || view.unread > MAX_UNREAD) {
      view.missed = true
      return
    }
    view.unread += data.length
    this.batch.push(id, data)
  }

  private handleOutput(id: string, s: Session, data: string): void {
    const now = Date.now()
    s.lastOutputAt = now
    s.started = true
    if (s.kind === 'opencode') s.tail = (s.tail + data).slice(-TAIL_LIMIT)
    s.pending += data.length
    if (!s.paused && s.pending > PAUSE_AT) {
      s.paused = true
      s.proc.pause()
    }
    // A janela recebe na mesma ordem em que a cópia é atualizada: nada falta nem se repete entre
    // uma tela inteira e a continuação dela
    s.screen.write(data, () => this.deliver(id, s, data))

    // Com o estado vindo do agente, a tela não decide quando ele começa (redesenhos e o
    // cursor piscando não são trabalho); o silêncio longo só cobre uma interrupção com Esc
    const isEcho = now - s.lastInputAt < ECHO_WINDOW_MS
    // A tela de abertura de um agente também não
    const opening = s.kind !== 'shell' && !s.talked && now - s.startedAt < STARTUP_GRACE_MS
    if (!s.hooked && !isEcho && !opening && s.state === 'idle') {
      s.state = 'working'
      s.workStartedAt = now
      this.on.status({ id, state: 'working', notify: false })
    }
    clearTimeout(s.idleTimer)
    s.idleTimer = setTimeout(
      () => {
        if (!s.hooked && this.checkQuestion(id, s)) return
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

  // Parado numa pergunta da tela (confiar na pasta, entrar na conta…): quem responde é a pessoa
  private checkQuestion(id: string, s: Session): boolean {
    if (!s.agentRunning || this.sessions.get(id) !== s) return false
    const asking = isAsking(s.screen.lastLines(24), !s.talked)
    if (asking === s.waiting) return asking
    s.waiting = asking
    s.state = 'idle'
    this.on.status({ id, state: 'idle', notify: asking, ...(asking ? { reason: 'waiting' as const } : {}) })
    return asking
  }

  // O programa ainda não consegue receber texto: a tela está vazia ou, no OpenCode 2, sem o modelo
  private isLoading(s: Session): boolean {
    const age = Date.now() - s.startedAt
    if (!s.reports || s.hooked || age > BLANK_GIVE_UP_MS) return false
    const screen = s.screen.lastLines(40).trim()
    return !screen || (s.openCode2 && age < MODEL_GIVE_UP_MS && !screen.split('\n').some((line) => /\S · \S/.test(line) && !NO_MODEL.test(line)))
  }

  private sendPendingPrompt(id: string): void {
    const s = this.sessions.get(id)
    if (!s?.pendingPrompt) return
    // Ainda carregando: o que fosse digitado agora se perderia
    if (this.isLoading(s)) {
      clearTimeout(s.promptTimer)
      s.promptTimer = setTimeout(() => this.sendPendingPrompt(id), 500)
      return
    }
    // Fica guardado: a próxima parada da tela tenta de novo
    if (!s.hooked && this.checkQuestion(id, s)) return
    const text = s.pendingPrompt
    s.pendingPrompt = undefined
    void this.waitForDraft(id).then((quiet) => quiet && this.sessions.get(id) === s && this.submitPrompt(id, s, text))
  }

  // Respondido pelo app: ele voltou a trabalhar
  answered(id: string): void {
    const s = this.sessions.get(id)
    if (!s) return
    s.answeredAt = Date.now()
    this.applySignal(id, 'busy')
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
    // Já dá para saber qual é a conversa, mesmo sem o console à vista
    if (s.kind === 'codex' && s.local) this.chatSource(id, 'codex', s, s.cwd)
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
      // O aviso de que ele espera você sai por um programa à parte e pode chegar depois da resposta
      if (signal === 'waiting' && Date.now() - (s.answeredAt ?? 0) < LATE_WAIT_MS) return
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

  // Últimas linhas com texto da tela do agente (como ele mostra agora ou, se fechou, como ficou), sem cores
  readScreen(id: string, maxLines = 40): string | undefined {
    return this.sessions.get(id)?.screen.lastLines(maxLines) ?? this.lastWords.get(id)?.split('\n').slice(-maxLines).join('\n')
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
    const s = this.sessions.get(id)
    if (!s) return
    this.sendLastScreen(id, s)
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

  private conversations = new ConversationReader()

  // A conversa deste agente, para o console (também depois que ele saiu: a pasta vem do projeto).
  // null: nada mudou desde a revisão conhecida.
  chatOf(id: string, kind: AgentKind, cwd: string, rev?: string): ChatSnapshot | null {
    const s = this.sessions.get(id)
    const empty = rev === '' ? null : { rev: '', entries: [] }
    if (!canReadChat(kind) || s?.local === false) return empty
    const source = this.chatSource(id, kind, s, cwd)
    return source ? this.conversations.read(kind, source, rev) : empty
  }

  // Onde está a conversa do agente (o arquivo, ou o id no banco do OpenCode)
  sourceOf(id: string, kind: AgentKind, cwd: string): string | undefined {
    const s = this.sessions.get(id)
    return s?.local === false ? undefined : this.chatSource(id, kind, s, cwd)
  }

  private chatSource(id: string, kind: AgentKind, s: Session | undefined, cwd: string): string | undefined {
    if (kind === 'opencode') return this.ctx.openCodeSessions.get(id)
    if (kind === 'claude') {
      const sessionId = this.ctx.claudeSessions.get(id)
      if (!sessionId) return undefined
      const file = claudeTranscript(s?.cwd ?? cwd, sessionId)
      // Cópia que ainda não falou: mostra a conversa de onde ela veio
      const from = this.ctx.forkOf(id)
      return from && !existsSync(file) ? claudeTranscript(s?.cwd ?? cwd, from) : file
    }
    if (!s || s.codexFile) return s?.codexFile ?? this.ctx.codexSessions.get(id) ?? this.ctx.forkOf(id)
    // O arquivo só nasce com o primeiro pedido
    if (Date.now() - (s.codexLookedAt ?? 0) > CODEX_LOOK_MS) {
      s.codexLookedAt = Date.now()
      const taken = new Set([...this.sessions].flatMap(([other, session]) => (other !== id && session.codexFile ? [session.codexFile] : [])))
      s.codexFile = findCodexSession(s.cwd || os.homedir(), s.startedAt, s.resumed, taken)
      if (s.codexFile) this.ctx.codexSessions.set(id, s.codexFile)
    }
    return s.codexFile ?? (s.resumed ? this.ctx.codexSessions.get(id) ?? this.ctx.forkOf(id) : undefined)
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
        measure = openCodeUsage(s.tail)
      }
      if (measure) report.push({ id, kind: s.kind, ...measure })
    }
    return report
  }

  // Quem está ligado num projeto e com qual permissão abriu
  launched(workspaceId: string): RunningAgent[] {
    return [...this.sessions].filter(([, s]) => s.workspaceId === workspaceId)
      .map(([id, s]) => ({ id, kind: s.kind, local: s.local, bypass: s.bypass, unguarded: s.unguarded, resumes: this.canResume(id, s) }))
  }

  // Reabrir não perde a conversa
  private canResume(id: string, s: Session): boolean {
    if (!this.ctx.getPrefs().resumeConversations) return false
    if (s.kind === 'claude' || s.kind === 'opencode') return true
    if (s.kind === 'codex') return this.chatSource(id, 'codex', s, s.cwd) !== undefined || (!s.talked && !s.lastKeyAt)
    // Só dá para continuar a última da pasta: com outro igual ali, voltaria na conversa errada
    const alone = ![...this.sessions].some(([other, one]) => other !== id && one.kind === s.kind && one.cwd === s.cwd)
    return CONTINUES_FOLDER.includes(s.kind) && (this.ctx.folderTalks.get(id) !== s.cwd || alone)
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
    const typed = s.draft > 0
    s.draft = trackDraft(s.draft, data)
    if (typed && data.includes('\r')) this.rememberTalk(id, s)
    s.lastKeyAt = Date.now()
    this.write(id, data)
  }

  private rememberTalk(id: string, s: Session): void {
    if (s.local && CONTINUES_FOLDER.includes(s.kind)) this.ctx.folderTalks.set(id, s.cwd)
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
    return Boolean(s?.agentRunning && s.started && !s.waiting && !s.pendingPrompt && s.state === 'idle' &&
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
    // Ainda abrindo: o texto se perderia na tela de carregamento. Vai quando ela se acalmar
    const opening = this.sessions.get(id)
    // (quem já recebeu um pedido, ou avisou que está trabalhando, já abriu)
    if (opening?.agentRunning && !opening.talked && !opening.hooked && (opening.pendingPrompt || Date.now() - opening.startedAt < STARTUP_GRACE_MS || this.isLoading(opening))) {
      opening.pendingPrompt = opening.pendingPrompt ? `${opening.pendingPrompt}\n${text}` : text
      clearTimeout(opening.promptTimer)
      const quiet = opening.started ? Date.now() - opening.lastOutputAt : 0
      opening.promptTimer = setTimeout(() => this.sendPendingPrompt(id), Math.max(0, IDLE_AFTER_MS - quiet))
      return
    }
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
    // O próximo só vai depois que o primeiro foi mesmo aceito
    s.promptWrites = s.hooked || !s.reports ? pending : pending.then((sent) => sent && this.confirmFirst(id, s, text))
    return pending
  }

  // Um programa que ainda está carregando pode engolir o primeiro pedido, ou só o Enter dele
  private async confirmFirst(id: string, s: Session, text: string): Promise<boolean> {
    const sentAt = Date.now()
    const start = squash(text).slice(0, 40)
    for (let look = 0; look < ACCEPT_LOOKS; look++) {
      await sleep(ACCEPT_LOOK_MS)
      // Aceito, fechado, parado numa pergunta, ou a pessoa está mexendo no terminal
      if (this.sessions.get(id) !== s || s.hooked || s.waiting || s.lastKeyAt > sentAt) return true
      const screen = s.screen.lastLines(60)
      if (isAsking(screen, true)) return true
      if (squash(screen).includes(start) || /\[Pasted/i.test(screen)) this.write(id, '\r')
      // Repetir um pedido aceito seria pior: só uma vez, e depois de muito silêncio
      else if (look === RESEND_LOOK) await this.writePrompt(id, s, text)
    }
    return true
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
    s.talked = true
    this.rememberTalk(id, s)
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
    this.batch.drop(id)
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
