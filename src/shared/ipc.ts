// Contrato entre o processo main e o renderer.

// Rótulos e dicas abaixo são getters: leem o idioma atual a cada acesso
import { isLang, t, type Lang } from './i18n'

// Quem fez o CodingParty (tela Sobre, carregamento e instalador)
export const CREATOR = { name: "Barney'Dev", url: 'https://lowrender.xyz', site: 'lowrender.xyz' }

// Repositório público só com os instaladores e o arquivo de versão (o código é privado)
export const RELEASES_REPO = 'barneybots/SpacePart-releases'

// Resultado de procurar atualização
export interface UpdateCheck {
  state: 'available' | 'current' | 'disabled' | 'error'
  version?: string
  notes?: string
  // Versão portátil: página da versão nova
  url?: string
  error?: string
}

// Primeiros passos: o que o CodingParty usa e como instalar (no terminal, à vista da pessoa).
// needs: o que precisa estar instalado antes (o npm vem com o Node.js; o Claude Code usa o Git Bash).
export type SetupItemId =
  | 'claude'
  | 'opencode'
  | 'codex'
  | 'freebuff'
  | 'zcode'
  | 'kilo'
  | 'qwen'
  | 'kimi'
  | 'pi'
  | 'grok'
  | 'agy'
  | 'node'
  | 'git'

export interface SetupItem {
  id: SetupItemId
  label: string
  hint: string
  // Comando que mostra se está instalado
  bin: string
  // Como instalar; winget: precisa do instalador de apps do Windows. Sem comando: só pelo site
  command?: string
  winget?: boolean
  url: string
  needs?: SetupItemId[]
  // Pacote do npm (instalado com npm install -g): o app confere se há versão nova
  npmPackage?: string
}

export const SETUP_AGENTS: SetupItem[] = [
  {
    id: 'claude',
    label: 'Claude Code',
    get hint() { return t('ipc.setup.claude') },
    bin: 'claude',
    command: 'irm https://claude.ai/install.ps1 | iex',
    url: 'https://claude.com/product/claude-code',
    needs: ['git']
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    get hint() { return t('ipc.setup.opencode') },
    bin: 'opencode',
    command: 'npm.cmd install -g @opencode/cli',
    npmPackage: '@opencode/cli',
    url: 'https://opencode.ai',
    needs: ['node']
  },
  {
    id: 'codex',
    label: 'Codex',
    get hint() { return t('ipc.setup.codex') },
    bin: 'codex',
    command: 'npm.cmd install -g @openai/codex',
    npmPackage: '@openai/codex',
    url: 'https://github.com/openai/codex',
    needs: ['node']
  },
  {
    id: 'freebuff',
    label: 'Freebuff',
    get hint() { return t('ipc.setup.freebuff') },
    bin: 'freebuff',
    command: 'npm.cmd install -g freebuff',
    npmPackage: 'freebuff',
    url: 'https://www.npmjs.com/package/freebuff',
    needs: ['node']
  },
  {
    // A Z.ai ainda não publica instalador da versão de terminal (só monta pelo repositório).
    // Enquanto isso, usa o zcode-app-cli: cliente de terminal da comunidade, não oficial, que
    // traz o agente do ZCode Desktop e cria o mesmo comando zcode (aceita --continue).
    // Trocar pelo oficial quando a Z.ai publicar um.
    id: 'zcode',
    label: 'ZCode',
    get hint() { return t('ipc.setup.zcode') },
    bin: 'zcode',
    command: 'npm.cmd install -g zcode-app-cli@latest',
    npmPackage: 'zcode-app-cli',
    url: 'https://github.com/kingsword09/zcode-cli',
    needs: ['node']
  },
  // Os de baixo: comandos e instaladores oficiais de cada um (os mesmos que o Octo usa)
  {
    id: 'kilo',
    label: 'Kilo',
    get hint() { return t('ipc.setup.kilo') },
    bin: 'kilo',
    command: 'npm.cmd install -g @kilocode/cli',
    npmPackage: '@kilocode/cli',
    url: 'https://kilo.ai',
    needs: ['node']
  },
  {
    id: 'qwen',
    label: 'Qwen Code',
    get hint() { return t('ipc.setup.qwen') },
    bin: 'qwen',
    command: 'npm.cmd install -g @qwen-code/qwen-code',
    npmPackage: '@qwen-code/qwen-code',
    url: 'https://github.com/QwenLM/qwen-code',
    needs: ['node']
  },
  {
    id: 'kimi',
    label: 'Kimi Code',
    get hint() { return t('ipc.setup.kimi') },
    bin: 'kimi',
    command: 'irm https://code.kimi.com/kimi-code/install.ps1 | iex',
    url: 'https://code.kimi.com'
  },
  {
    id: 'pi',
    label: 'Pi',
    get hint() { return t('ipc.setup.pi') },
    bin: 'pi',
    command: 'irm https://pi.dev/install.ps1 | iex',
    url: 'https://pi.dev'
  },
  {
    id: 'grok',
    label: 'Grok Build',
    get hint() { return t('ipc.setup.grok') },
    bin: 'grok',
    command: 'irm https://x.ai/cli/install.ps1 | iex',
    url: 'https://x.ai'
  },
  {
    id: 'agy',
    label: 'Antigravity',
    get hint() { return t('ipc.setup.agy') },
    bin: 'agy',
    command: 'irm https://antigravity.google/cli/install.ps1 | iex',
    url: 'https://antigravity.google'
  }
]

export const SETUP_TOOLS: SetupItem[] = [
  {
    id: 'node',
    label: 'Node.js',
    get hint() { return t('ipc.setup.node') },
    bin: 'npm',
    command: 'winget install -e --id OpenJS.NodeJS.LTS',
    winget: true,
    url: 'https://nodejs.org'
  },
  {
    id: 'git',
    label: 'Git',
    get hint() { return t('ipc.setup.git') },
    bin: 'git',
    command: 'winget install -e --id Git.Git',
    winget: true,
    url: 'https://git-scm.com/download/win'
  }
]

export interface SetupCheck {
  installed: Partial<Record<SetupItemId, boolean>>
  // O instalador de apps do Windows (winget) existe: Node.js e Git instalam pelo terminal
  winget: boolean
}

export interface PhonePermissions {
  // Responder permissões e perguntas dos agentes
  answer: boolean
  send: boolean
  approve: boolean
  interrupt: boolean
}

export interface PhoneDevice {
  id: string
  name: string
  permissions: PhonePermissions
  connected: boolean
}

export type PhoneDeviceAction =
  | { type: 'add'; name: string }
  | { type: 'permissions'; id: string; permissions: PhonePermissions }
  | { type: 'revoke'; id: string }

// Celular na rede local (ver phone.ts)
export interface PhoneStatus {
  devices: PhoneDevice[]
  pairing?: string
  enabled: boolean
  // Endereço com o código de pareamento (vai no QR) e o mesmo sem o código, para mostrar
  url?: string
  shownUrl?: string
  qr?: string
  // Celulares que falaram com o app nos últimos 30 s
  phones: number
  error?: string
}

// Skill ou comando de um agente, para o "/" do Composer (ver skills.ts)
export interface SkillInfo {
  name: string
  description: string
  path: string
  // Agente de onde ela vem
  owner: AgentKind
  type: 'skill' | 'command'
}

// Saída de uma instalação rodando na janela de instalação (ver setup-runner.ts)
export interface SetupRunEvent {
  runId: string
  text?: string
  done?: boolean
  code?: number
}

// Agente instalado pelo npm com versão nova publicada
export interface AgentUpdate {
  id: SetupItemId
  label: string
  current: string
  latest: string
  command: string
}

export interface AppInfo {
  version: string
  portable: boolean
  // Rodando do código (npm run dev), não instalado
  dev: boolean
}

export type AgentKind = 'shell' | 'claude' | 'codex' | 'opencode' | 'freebuff' | 'zcode' | 'kilo' | 'qwen' | 'kimi' | 'pi' | 'grok' | 'agy'

// Agentes de IA (tudo menos o shell), na ordem em que aparecem nas listas
export const AI_AGENTS: Exclude<AgentKind, 'shell'>[] = ['claude', 'codex', 'opencode', 'kilo', 'qwen', 'kimi', 'pi', 'grok', 'agy', 'freebuff', 'zcode']

// Código de saída que o motor usa quando o programa não conhece uma opção do app
export const REFUSED_OPTIONS = -40

// Modo bypass: o agente roda ferramentas, comandos e edições sem pedir aprovação (flag de cada um).
// A trava de segurança do CodingParty continua valendo no Claude Code (ela é um gancho).
export const BYPASS_FLAGS: Partial<Record<AgentKind, string[]>> = {
  claude: ['--dangerously-skip-permissions'],
  codex: ['--dangerously-bypass-approvals-and-sandbox'],
  opencode: ['--auto'],
  kilo: ['--auto'],
  qwen: ['--yolo'],
  kimi: ['--auto'],
  pi: ['--approve'],
  grok: ['--always-approve'],
  agy: ['--dangerously-skip-permissions']
}

// "/all on" num projeto: "total" não pergunta nada; "trava" ainda pergunta o que a trava de
// segurança segura
export type AllowAll = 'trava' | 'total'
export interface AllowAllState {
  mode?: AllowAll
  // O que a pessoa escolheu da última vez (a pergunta aparece uma vez só por projeto)
  choice?: AllowAll
}

// O que acontece com cada agente ligado quando a permissão do projeto muda
export interface PermissionSwitch {
  // Reabre agora, continuando a conversa
  now: string[]
  // Reabre quando terminar o que está fazendo
  later: string[]
  // Só vale quando a pessoa reabrir
  manual: string[]
  // Continua pedindo: não tem essa opção, ou roda fora do Windows
  unsupported: string[]
}

// Quanto o agente pode fazer sem perguntar. "plano": só estuda e propõe
export type AgentMode = 'pergunta' | 'edita' | 'plano' | 'auto'
// O que vale para a próxima abertura do agente
export interface LaunchTuning {
  fork?: string
  modelName?: string
  effort?: string
  mode?: AgentMode
}

export interface PtySpawnOptions extends LaunchTuning {
  id: string
  workspaceId: string
  kind: AgentKind
  cwd?: string
  roleId?: string
  host?: TerminalHost
  // Continuar a última conversa do agente nesta pasta (ao reabrir o app)
  resume?: boolean
  // Modelo do Claude Code (opus, sonnet, haiku); vazio = o padrão da conta
  model?: ClaudeModel
  cols: number
  rows: number
  // Primeira tarefa do agente (Claude Code e OpenCode recebem na abertura; os outros, digitada)
  prompt?: string
  // Há outro agente do mesmo tipo na mesma pasta (o OpenCode sem conversa anotada não retoma)
  sharesFolder?: boolean
  // Modo bypass (ver BYPASS_FLAGS)
  bypass?: boolean
  // Sem a trava de segurança ("/all on" no modo tudo mesmo)
  unguarded?: boolean
}

// O que uma tela diz para ligar um agente. As opções dele (pasta, modelo, papel, bypass…) o motor
// já sabe: ver AgentLaunch
export interface PtyOpenRequest {
  id: string
  workspaceId: string
  cols: number
  rows: number
  // Terminal novo ou reiniciado: conversa nova. Sem isso, continua a última
  fresh?: boolean
  // Primeira tarefa do agente
  prompt?: string
  // Quem vai desenhar a saída (sem isto, o agente abre sem tela)
  view?: { token: number; visible: boolean }
}

// Com que opções um agente abre
export interface AgentLaunch {
  cwd: string
  host?: TerminalHost
  model?: ClaudeModel
  bypass?: boolean
  fork?: string
  modelName?: string
  effort?: string
  mode?: AgentMode
}

export type ClaudeModel = 'opus' | 'sonnet' | 'haiku'

export const CLAUDE_MODELS: { id: ClaudeModel | undefined; label: string; hint: string }[] = [
  { id: undefined, get label() { return t('ipc.model.default') }, get hint() { return t('ipc.model.defaultHint') } },
  { id: 'opus', label: 'Opus', get hint() { return t('ipc.model.opusHint') } },
  { id: 'sonnet', label: 'Sonnet', get hint() { return t('ipc.model.sonnetHint') } },
  { id: 'haiku', label: 'Haiku', get hint() { return t('ipc.model.haikuHint') } }
]

// Preferências do app (Configurações)
export interface Prefs {
  terminalFontSize: number
  notifications: boolean
  // Som curto quando um agente espera você ou termina (com o app em segundo plano)
  chime: boolean
  resumeConversations: boolean
  // Claude Code usa as ferramentas do CodingParty sem pedir permissão a cada vez
  autoAllowSpacepartTools: boolean
  // Pasta do segundo cérebro (notas do Obsidian), usada pelos papéis que pedem
  secondBrainPath: string
  // Trava de segurança: pede aprovação antes de comandos de administrador, registro e de
  // apagar fora da pasta do projeto
  securityGuard: boolean
  // Aparência
  theme: ThemeId
  accent: AccentId
  terminalFont: string
  // Animações da interface (o Windows com "efeitos de animação" desligados também desliga)
  animations: boolean
  // Guarda uma foto dos arquivos antes de cada pedido, para voltar no tempo
  snapshots: boolean
  // Não deixa o PC dormir enquanto algum agente trabalha
  keepAwake: boolean
  // Agente parado há tantos minutos fecha para liberar memória, e abre quando a pessoa escreve (0: nunca)
  sleepAfter: number
  // Selecionar texto num terminal já copia
  copyOnSelect: boolean
  // Lê os limites do plano pela barra de status do Claude Code (painel de uso)
  claudeLimitMeter: boolean
  // OpenCode na interface mínima (--mini), sem a tela grande com o logo
  openCodeMini: boolean
  // Mensagens prontas, inseridas no Composer com $
  savedPrompts: SavedPrompt[]
  // A janela de Primeiros passos já apareceu (abre sozinha uma vez só)
  onboardingDone: boolean
  // Versão do visual em que as preferências foram gravadas (para migrar o tema uma vez só)
  visualVersion: number
  // Endereço do ComfyUI que os geradores de imagem usam
  comfyUrl: string
  // Pasta do ComfyUI portátil (vazio = procura nas pastas de costume) e se o app liga ele sozinho
  comfyPath: string
  comfyAutoStart: boolean
  // Sem valor, o app decide ao abrir: quem já tinha projetos com vários agentes vê o Completo
  level?: Level
  // Fundo animado do console
  background: BackgroundId
  backgroundStrength: BackgroundStrength
  // Respostas dos agentes na letra de leitura, em vez da letra de terminal
  comfortableText: boolean
  // Um agente sozinho no projeto aparece como conversa ou como terminal
  agentView: 'conversa' | 'terminal'
  // O pet do rodapé e o nome dele (vazio = o nome de fábrica, no idioma do app)
  pet: boolean
  petName: string
  // Sons de tecla, envio e festa (os avisos de quem espera ficam em "chime")
  uiSounds: boolean
  // 0 a 1, para todos os sons do app
  volume: number
  // Idioma da interface. Na primeira vez que o app abre, segue o idioma do Windows.
  language: Lang
}

// Confiança numa pasta escolhida. found: o que ela traz e pode rodar comandos sozinho
export interface FolderTrust {
  state: 'yes' | 'no' | 'ask'
  found: string[]
}

// Quanto do app aparece: o Essencial mostra uma conversa; o Completo, todas as abas
export type Level = 'essencial' | 'completo'
export type BackgroundId = 'relevo' | 'sinais' | 'mare' | 'nenhum'
export type BackgroundStrength = 'suave' | 'medio' | 'forte'
export const BACKGROUNDS: BackgroundId[] = ['relevo', 'sinais', 'mare', 'nenhum']
export const BACKGROUND_STRENGTHS: BackgroundStrength[] = ['suave', 'medio', 'forte']

export type ThemeId = 'grafite' | 'preto' | 'papel' | 'verde' | 'ambar' | 'sistema'
export type AccentId = 'branco' | 'vermelho' | 'azul' | 'verde' | 'ambar' | 'violeta'

export const THEMES: { id: ThemeId; label: string; hint: string }[] = [
  { id: 'grafite', get label() { return t('ipc.theme.grafite') }, get hint() { return t('ipc.theme.grafiteHint') } },
  { id: 'preto', get label() { return t('ipc.theme.preto') }, get hint() { return t('ipc.theme.pretoHint') } },
  { id: 'papel', get label() { return t('ipc.theme.papel') }, get hint() { return t('ipc.theme.papelHint') } },
  { id: 'verde', get label() { return t('ipc.theme.verde') }, get hint() { return t('ipc.theme.verdeHint') } },
  { id: 'ambar', get label() { return t('ipc.theme.ambar') }, get hint() { return t('ipc.theme.ambarHint') } },
  { id: 'sistema', get label() { return t('ipc.theme.sistema') }, get hint() { return t('ipc.theme.sistemaHint') } }
]

// Cor de destaque: bordas em foco, botões, ligações, etiquetas e o ponto de estado.
// Amostras das Configurações: a cor no fundo escuro e no claro (as mesmas de styles/theme.css).
export const ACCENTS: { id: AccentId; label: string; color: string; onLight: string }[] = [
  { id: 'branco', get label() { return t('ipc.accent.branco') }, color: '#f2f2f3', onLight: '#18181b' },
  { id: 'vermelho', get label() { return t('ipc.accent.vermelho') }, color: '#e5484d', onLight: '#c62a2f' },
  { id: 'azul', get label() { return t('ipc.accent.azul') }, color: '#4f8cff', onLight: '#2160d8' },
  { id: 'verde', get label() { return t('ipc.accent.verde') }, color: '#3fb27f', onLight: '#15803d' },
  { id: 'ambar', get label() { return t('ipc.accent.ambar') }, color: '#f0a33a', onLight: '#b45309' },
  { id: 'violeta', get label() { return t('ipc.accent.violeta') }, color: '#9b8afb', onLight: '#6d4ae0' }
]

// Fontes mono comuns no Windows; as que não estiverem instaladas caem na próxima da lista
// Pasta sincronizada na nuvem (OneDrive, Dropbox, Google Drive, iCloud): a sincronização trava
// arquivos que os agentes estão escrevendo (node_modules, .git, bancos) e cria cópias em conflito.
// Devolve o nome do serviço, ou null. A Área de Trabalho e os Documentos costumam ficar no OneDrive.
export function cloudSyncFolder(path: string): string | null {
  const parts = path.split(/[\\/]+/).map((p) => p.toLowerCase())
  if (parts.some((p) => p === 'onedrive' || p.startsWith('onedrive - '))) return 'OneDrive'
  if (parts.some((p) => p === 'dropbox' || p.startsWith('dropbox ('))) return 'Dropbox'
  if (parts.some((p) => p === 'google drive' || p === 'my drive' || p === 'meu drive')) return 'Google Drive'
  if (parts.some((p) => p === 'iclouddrive' || p === 'icloud drive')) return 'iCloud Drive'
  return null
}

export const cloudSyncWarning = (service: string): string => t('ipc.cloudSync', { service })

export const TERMINAL_FONTS = ['Cascadia Code', 'Cascadia Mono', 'Consolas', 'JetBrains Mono', 'Fira Code']

// 2: visual limpo (canvas Grafite, controles flutuantes)
export const VISUAL_VERSION = 2

export const DEFAULT_PREFS: Prefs = {
  terminalFontSize: 13,
  notifications: true,
  chime: true,
  resumeConversations: true,
  autoAllowSpacepartTools: true,
  secondBrainPath: '',
  securityGuard: true,
  theme: 'grafite',
  accent: 'branco',
  terminalFont: 'Cascadia Code',
  animations: true,
  copyOnSelect: false,
  claudeLimitMeter: true,
  openCodeMini: false,
  savedPrompts: [],
  onboardingDone: false,
  visualVersion: VISUAL_VERSION,
  comfyUrl: 'http://127.0.0.1:8188',
  comfyPath: '',
  comfyAutoStart: true,
  background: 'relevo',
  backgroundStrength: 'medio',
  comfortableText: false,
  agentView: 'conversa',
  snapshots: true,
  keepAwake: false,
  sleepAfter: 0,
  pet: true,
  petName: '',
  uiSounds: false,
  volume: 0.4,
  language: 'pt'
}

// Temas das versões antigas passam para os novos: Neon vira Preto, Escuro sóbrio vira Grafite.
// (Vindo de antes do visual limpo, o Preto ainda vira Grafite logo abaixo.)
// Valor que não existe mais cai no padrão, para nada quebrar ao abrir.
const LEGACY_THEMES: Record<string, ThemeId> = { neon: 'preto', sobrio: 'grafite', claro: 'papel' }

export function normalizePrefs(saved: Partial<Record<keyof Prefs, unknown>> = {}): Prefs {
  const prefs = { ...DEFAULT_PREFS, ...saved } as Prefs
  const theme = String(prefs.theme)
  prefs.theme = THEMES.some((t) => t.id === theme) ? (theme as ThemeId) : (LEGACY_THEMES[theme] ?? DEFAULT_PREFS.theme)
  // Quem vem de antes do visual limpo e estava no Preto (o padrão de então) passa para o Grafite,
  // uma vez só: quem escolher o Preto depois continua nele
  if (Number(saved.visualVersion ?? 0) < VISUAL_VERSION) {
    if (prefs.theme === 'preto') prefs.theme = 'grafite'
    prefs.visualVersion = VISUAL_VERSION
  }
  if (!ACCENTS.some((a) => a.id === prefs.accent)) prefs.accent = DEFAULT_PREFS.accent
  if (!BACKGROUNDS.includes(prefs.background)) prefs.background = DEFAULT_PREFS.background
  if (!BACKGROUND_STRENGTHS.includes(prefs.backgroundStrength)) prefs.backgroundStrength = DEFAULT_PREFS.backgroundStrength
  if (prefs.level !== 'essencial' && prefs.level !== 'completo') delete prefs.level
  if (!(prefs.volume >= 0 && prefs.volume <= 1)) prefs.volume = DEFAULT_PREFS.volume
  prefs.petName = String(prefs.petName).slice(0, 20)
  if (!isLang(prefs.language)) prefs.language = DEFAULT_PREFS.language
  return prefs
}

// Mensagem pronta do Composer. Sem workspaceId, vale em todos os workspaces.
export interface SavedPrompt {
  id: string
  name: string
  text: string
  workspaceId?: string
}

// Rotina: manda um prompt a um agente de tempos em tempos. Linhas com && separam os passos: cada
// passo só vai depois de o agente terminar o anterior.
export interface Routine {
  id: string
  name: string
  workspaceId: string
  targetId: string
  targetTitle: string
  text: string
  intervalMin: number
  paused: boolean
  nextRunAt: number
  lastRunAt?: number
  // O que aconteceu na última vez (aparece na lista)
  lastResult?: string
}

export const ROUTINE_MIN_INTERVAL = 1
export const ROUTINE_MAX_INTERVAL = 7 * 24 * 60

export const routineSteps = (text: string): string[] =>
  text
    .split(/^\s*&&\s*$/m)
    .map((step) => step.trim())
    .filter(Boolean)

// Uma rotina mandou um passo a um agente (entra no painel de atividade)
export interface RoutineFired {
  workspaceId: string
  targetId: string
  name: string
  text: string
}

// Painel de uso: uma janela de limite do plano de um agente
export interface LimitWindow {
  label: string
  usedPercent: number
  resetsAt?: number
}

export interface AgentLimits {
  kind: AgentKind
  windows: LimitWindow[]
  // Quando o valor foi lido (ms) e por que não há limite para mostrar
  readAt?: number
  note?: string
}

export interface TokenTotals {
  today: number
  week: number
  models: { name: string; tokens: number }[]
}

// Tokens por agente; null: o agente não tem registro neste computador
export interface UsageScan {
  claude?: TokenTotals | null
  codex?: TokenTotals | null
  opencode?: TokenTotals | null
}

// Nota do segundo cérebro listada no painel (caminho relativo à pasta)
export interface BrainNote {
  path: string
  name: string
  modified: number
  size: number
}

// Situação da pasta do segundo cérebro (Configurações)
export interface SecondBrainInfo {
  exists: boolean
  // Nota de entrada encontrada (Início.md, README.md…), relativa à pasta
  entry?: string
  notes: number
}

export interface PtyOutput {
  id: string
  data: string
  // A tela inteira (já limpa o que havia), em vez de uma continuação
  whole: boolean
}

export interface PtyExitEvent {
  id: string
  exitCode: number
}

// working: produzindo saída; idle: parado. notify = parou depois de trabalhar um tempo.
export interface PtyStatusEvent {
  id: string
  state: 'working' | 'idle'
  notify: boolean
  // Dito pelo próprio agente: espera você (permissão ou pergunta) ou terminou o turno
  reason?: 'waiting' | 'done'
}

// ---------- Papéis ----------

export interface Role {
  id: string
  name: string
  color: string
  instructions: string
  builtin?: boolean
  // Só coordena: no Claude Code, comandos de terminal ficam bloqueados (e edição de
  // arquivos também, a não ser no segundo cérebro)
  coordinatorOnly?: boolean
  // Lê e registra no segundo cérebro (pasta definida nas Configurações)
  usesSecondBrain?: boolean
  // Tipo e modelo sugeridos ao escolher o papel para um agente novo
  defaultKind?: AgentKind
  defaultModel?: ClaudeModel
  // O que o agente pode fazer; false bloqueia (sem a chave, pode)
  permissions?: RolePermissions
}

export interface RolePermissions {
  // Rodar comandos no terminal
  commands?: boolean
  // Criar e editar arquivos
  edit?: boolean
  // Buscar e abrir páginas na internet
  web?: boolean
  // Rodar coisas como administrador do Windows
  admin?: boolean
}

export const PERMISSION_LABELS: { key: keyof RolePermissions; label: string; hint: string }[] = [
  { key: 'commands', get label() { return t('ipc.perm.commands') }, get hint() { return t('ipc.perm.commandsHint') } },
  { key: 'edit', get label() { return t('ipc.perm.edit') }, get hint() { return t('ipc.perm.editHint') } },
  { key: 'web', get label() { return t('ipc.perm.web') }, get hint() { return t('ipc.perm.webHint') } },
  { key: 'admin', get label() { return t('ipc.perm.admin') }, get hint() { return t('ipc.perm.adminHint') } }
]

// ---------- Workspace salvo em disco ----------

// Onde o terminal roda. Sem host (ou "local"), roda no Windows.
export type TerminalHost =
  | { type: 'local' }
  | { type: 'wsl'; distro?: string }
  | { type: 'ssh'; target: string }
  | { type: 'docker'; container: string }

export type HostType = TerminalHost['type']

export interface TerminalNodeData {
  delegatedBy?: string
  title: string
  kind: AgentKind
  cwd: string
  roleId?: string
  host?: TerminalHost
  model?: ClaudeModel
  // Modo bypass: o agente não pede aprovação (ver BYPASS_FLAGS)
  bypass?: boolean
  // Descarregado: o processo foi encerrado para liberar memória e só volta quando a pessoa pedir
  unloaded?: boolean
  // Nome da conversa dado pela pessoa (sem ele, vale o primeiro pedido)
  label?: string
  // Guardada: não liga nem aparece entre os agentes, até a pessoa trazer de volta
  archived?: boolean
  pinned?: boolean
  // Conversa de onde esta foi copiada: vale até ela ter a própria
  forkOf?: string
  // Modelo dos outros agentes (o do Claude Code fica em "model"), esforço e modo
  modelName?: string
  effort?: string
  mode?: AgentMode
  // Retoma sozinha quando o limite de uso voltar
  autoResume?: boolean
  [key: string]: unknown
}

export interface NoteNodeData {
  title: string
  text: string
  // Tom do cartão (uma de NODE_COLORS); sem ela, o âmbar do tema
  color?: string
  [key: string]: unknown
}

export interface GroupNodeData {
  title: string
  color: string
  [key: string]: unknown
}

export interface PortalNodeData {
  title: string
  url: string
  [key: string]: unknown
}

export type ShapeKind = 'rect' | 'ellipse' | 'arrow' | 'pen' | 'text'

export interface ShapeNodeData {
  shape: ShapeKind
  color: string
  text?: string
  // Seta: de que canto a que canto (0 ou 1 em cada eixo). Caneta: pontos de 0 a 1 dentro da caixa.
  points?: [number, number][]
  // Usado só para nomear o nó (paleta, menções); desenhos não têm título visível
  title: string
  [key: string]: unknown
}

// ---------- Quadro de tarefas (as colunas são as etapas do fluxo) ----------

export interface FlowStage {
  id: string
  name: string
  // Terminal responsável: quando uma tarefa chega aqui, o CodingParty entrega a ele.
  // Sem responsável, a tarefa só espera na coluna (entrada, concluídas…)
  owner?: string
  // O que precisa estar pronto para a tarefa avançar
  done?: string
  // Para onde a tarefa volta se não passar (id da etapa); sem isso, volta para a anterior
  onFail?: string
}

export interface TaskLogEntry {
  at: number
  // Quem fez (nome) e o que aconteceu
  who: string
  text: string
}

export const TASK_ATTEMPT_LABELS = {
  get pending() { return t('ipc.attempt.pending') },
  get manual() { return t('ipc.attempt.manual') },
  get sending() { return t('ipc.attempt.sending') },
  get sent() { return t('ipc.attempt.sent') },
  get accepted() { return t('ipc.attempt.accepted') },
  get uncertain() { return t('ipc.attempt.uncertain') }
} as const

export interface TaskAttempt {
  id: string
  stage: string
  holder: string
  state: keyof typeof TASK_ATTEMPT_LABELS
}

export const EXECUTION_REPORT_LABELS = {
  get result() { return t('ipc.report.result') },
  get summary() { return t('ipc.report.summary') },
  get detail() { return t('ipc.report.detail') }
} as const

export interface BoardExecution {
  id: string
  mode: 'direct' | 'planned' | 'automatic'
  partitura?: string
  plannerId?: string
  report: keyof typeof EXECUTION_REPORT_LABELS
  criteria?: string
  startedAt?: number
  control?: { state: 'paused' | 'cancelled'; at: number }
  integration?: ExecutionIntegration
}

export type ExecutionControlAction =
  | { type: 'pause' | 'resume' | 'cancel' }
  | { type: 'recover'; stage: string; attemptId: string }
  | { type: 'replace'; stage: string; attemptId: string | null; terminalId: string }

export interface ExecutionPlanStep {
  key: string
  title: string
  detail?: string
  assignee: string
  dependsOn: string[]
  requireGit?: boolean
  criteria?: string
}

export interface ExecutionPlanningRequest {
  id: string
  plannerId: string
  objective: string
  projectFolder?: string
  context?: string
  criteria?: string
  members: { key: string; title: string; role?: string }[]
}

export interface ExecutionRequest {
  id: string
  mode: BoardExecution['mode']
  report: BoardExecution['report']
  title: string
  detail?: string
  criteria?: string
  stage: string
  agentId?: string
  plannerId?: string
  plan?: { name: string; steps: ExecutionPlanStep[] }
}

export interface ExecutionLocation {
  boardId: string
  taskId: number
  terminalFolders?: Record<string, string>
}

export interface TaskCheckout {
  workspaceId: string
  repo: string
  path: string
  cwd: string
  branch: string
  base: string
  seed?: string
  error?: string
}

export interface ExecutionIntegration {
  repo: string
  branch: string
  base: string
  commit: string
  deliveries: string[]
  configuredTestCommand?: string
  testCommand?: string
  test?: GitDelivery['test']
  landedAt?: number
}

export type ExecutionIntegrationAction =
  | { type: 'prepare' }
  | { type: 'test'; commit: string; command: string }
  | { type: 'land'; commit: string }

export interface GitDelivery {
  id: string
  stage: string
  author: string
  at: number
  repo: string
  base: string
  commit: string
  branch?: string
  summary: string
  testCommand?: string
  test?: {
    runId: string
    at: number
    state: 'running' | 'pass' | 'fail' | 'interrupted'
    exitCode?: number | null
    output?: string
  }
  review?: { decision: 'approved' | 'rejected'; note?: string; at: number; reviewer: string }
}

export interface DeliveryDiff {
  stats: string
  patch: string
  truncated: boolean
}

export interface DeliveryTestResult {
  state: 'pass' | 'fail'
  exitCode: number | null
  output: string
}

export type DeliveryAction =
  | { type: 'submit'; terminalId: string; commit?: string; base?: string; summary: string }
  | { type: 'diff'; deliveryId: string }
  | { type: 'test'; deliveryId: string; command: string }
  | { type: 'review'; deliveryId: string; decision: 'approved' | 'rejected'; note?: string }

export interface BoardTask {
  id: number
  title: string
  detail?: string
  stage: string
  // Terminal que está com ela agora, quando não é o responsável da etapa
  assignee?: string
  // Terminal que criou (é avisado quando a tarefa termina)
  createdBy?: string
  log: TaskLogEntry[]
  attempt?: TaskAttempt
  handoff?: { previousHolder: string }
  lastHolder?: string
  completedAt?: number
  seenCompletionAt?: number
  returned?: { at: number; reason: string }
  execution?: BoardExecution
  delivery?: GitDelivery
  checkout?: TaskCheckout
  requiredDeliveryStage?: string
  planStep?: { executionId: string; dependsOn: number[]; criteria?: string }
}

export function pendingGitDelivery(task: BoardTask): GitDelivery | undefined {
  const delivery = task.delivery
  return delivery && delivery.stage === task.stage && !delivery.review ? delivery : undefined
}

export interface BoardNodeData {
  title: string
  stages: FlowStage[]
  tasks: BoardTask[]
  nextId: number
  executionBoard?: boolean
  [key: string]: unknown
}

// ---------- Banda: vários terminais num nó só ----------

// Os terminais da banda continuam sendo agentes comuns; a banda mostra um de cada vez
// e a lista de todos. Uma ligação com a banda vale para todos os membros.
export interface BandNodeData {
  title: string
  members: string[]
  // Membro mostrado agora
  active?: string
  // Quem coordena os outros
  lead?: string
  [key: string]: unknown
}

// ---------- Arquivo do projeto ----------

export interface FileNodeData {
  title: string
  path: string
  [key: string]: unknown
}

// Árvore de arquivos: uma pasta navegável
export interface TreeNodeData {
  title: string
  root: string
  [key: string]: unknown
}

export interface DirEntry {
  name: string
  path: string
  folder: boolean
}

// Conteúdo de uma pasta (truncated: tinha mais itens do que o limite mostrado)
export interface DirListing {
  exists: boolean
  entries: DirEntry[]
  truncated: boolean
}

// O que o app sabe de um arquivo para mostrar no nó
export interface FileInfo {
  exists: boolean
  size: number
  folder: boolean
  // Começo do texto (arquivos de texto) ou a imagem como data URL (imagens pequenas)
  text?: string
  image?: string
}

// ---------- Gerador de imagens (ComfyUI) ----------

// Receita de texto para imagem: o que vai para o ComfyUI a cada geração
export interface GeneratorSettings {
  prompt: string
  negative: string
  // Arquivo do modelo na pasta models/checkpoints do ComfyUI; vazio = o primeiro que houver
  checkpoint: string
  width: number
  height: number
  steps: number
  cfg: number
  // -1 = aleatória a cada geração
  seed: number
}

export interface GeneratorNodeData extends GeneratorSettings {
  title: string
  // Imagens geradas (caminhos no disco), a mais nova primeiro
  images: string[]
  [key: string]: unknown
}

export const DEFAULT_GENERATOR: GeneratorSettings = {
  prompt: '',
  negative: 'text, watermark, signature, blurry, lowres, deformed, bad anatomy',
  checkpoint: '',
  width: 512,
  height: 512,
  steps: 20,
  cfg: 7,
  seed: -1
}

// Tamanhos oferecidos no nó: os de 512 são o certo para modelos SD 1.5; os maiores, para SDXL
export const IMAGE_SIZES: { width: number; height: number; label: string }[] = [
  { width: 512, height: 512, get label() { return t('ipc.size.512sq') } },
  { width: 512, height: 768, get label() { return t('ipc.size.512p') } },
  { width: 768, height: 512, get label() { return t('ipc.size.768l') } },
  { width: 768, height: 768, label: '768 × 768' },
  { width: 1024, height: 1024, label: '1024 × 1024 (SDXL)' },
  { width: 832, height: 1216, get label() { return t('ipc.size.sdxlp') } },
  { width: 1216, height: 832, get label() { return t('ipc.size.sdxll') } }
]

// Estilo de um modelo, deduzido do nome do arquivo: os agentes escolhem o modelo por ele
export type ModelStyle = 'anime' | 'realista' | 'geral'

const ANIME_MODELS = /meina|anime|anything|counterfeit|illustrious|noob|animagine|pony|waifu|abyssorange|cetus|aam_|anylora|pastel/i
const REAL_MODELS = /real|photo|absolute|vision|epicrealism|juggernaut|cyberrealistic|majicmix/i

export function modelStyle(checkpoint: string): ModelStyle {
  if (ANIME_MODELS.test(checkpoint)) return 'anime'
  if (REAL_MODELS.test(checkpoint)) return 'realista'
  return 'geral'
}

export const MODEL_STYLE_LABELS: Record<ModelStyle, string> = {
  get anime() { return t('ipc.style.anime') },
  get realista() { return t('ipc.style.realista') },
  get geral() { return t('ipc.style.geral') }
}

// Modelos oferecidos no instalador e no app (baixados das páginas oficiais dos autores)
export interface ImageModelOffer {
  id: 'anime' | 'realista'
  label: string
  file: string
  url: string
  sizeGB: number
}

export const IMAGE_MODELS: ImageModelOffer[] = [
  {
    id: 'anime',
    get label() { return t('ipc.imageModel.anime') },
    file: 'MeinaMix_V10.safetensors',
    url: 'https://huggingface.co/Meina/MeinaMix/resolve/main/Meina%20V10%20-%20baked%20VAE.safetensors',
    sizeGB: 3.5
  },
  {
    id: 'realista',
    get label() { return t('ipc.imageModel.realista') },
    file: 'AbsoluteReality_1.8.1_pruned.safetensors',
    url: 'https://huggingface.co/Lykon/AbsoluteReality/resolve/main/AbsoluteReality_1.8.1_pruned.safetensors',
    sizeGB: 2.1
  }
]

// ComfyUI portátil: o download e o tamanho depois de extraído (sem os modelos)
export const COMFY_DOWNLOAD_GB = 2
export const COMFY_INSTALLED_GB = 4.5

// O que instalar para gerar imagens (escolhido no instalador do app ou na janela do app)
export interface ImageSetupChoice {
  anime: boolean
  realista: boolean
}

export interface ImageSetupProgress {
  state: 'running' | 'done' | 'error' | 'canceled'
  // Passo atual ("Baixando o ComfyUI", "Extraindo…", "Baixando o modelo anime")
  label: string
  // 0 a 100 do passo atual, quando dá para saber
  percent?: number
  // Passo atual / total de passos
  step: number
  steps: number
  error?: string
}

// O que o app sabe do ComfyUI (Configurações e o nó Gerador)
export interface ComfyStatus {
  ok: boolean
  url: string
  checkpoints: string[]
  // Placa de vídeo e memória dela (MB), quando o ComfyUI informa
  device?: string
  vramMB?: number
  error?: string
  // O CodingParty está ligando o ComfyUI / foi ele que ligou
  starting?: boolean
  managed?: boolean
  // Pasta da instalação encontrada (a das Configurações ou uma das de costume)
  install?: string
  // O ComfyUI que o CodingParty ligou fechou sozinho (error traz o motivo, no idioma do app)
  crashed?: boolean
}

// Pedido de geração: da interface (botão Gerar) ou de um agente (spacepart gerar)
export interface GeneratorRun {
  workspaceId: string
  nodeId: string
  title: string
  settings: GeneratorSettings
  // Nome e id do agente que pediu (sem isso, foi a pessoa)
  by?: string
  byId?: string
}

// Andamento de um gerador. pending: pedidos ainda não terminados (inclui o que está rodando).
export interface GeneratorEvent {
  workspaceId: string
  nodeId: string
  state: 'queued' | 'running' | 'done' | 'error' | 'canceled'
  pending: number
  startedAt?: number
  images?: string[]
  error?: string
  // Pedido de um agente: o prompt dele aparece no nó, e o agente fica "esperando a imagem"
  prompt?: string
  by?: string
  byId?: string
}

export type NodeKind = 'terminal' | 'note' | 'frame' | 'portal' | 'shape' | 'board' | 'band' | 'file' | 'generator' | 'tree'

export interface SavedNode {
  id: string
  type: NodeKind
  // Só nos arquivos da versão 1.x
  position?: { x: number; y: number }
  width?: number
  height?: number
  data:
    | TerminalNodeData
    | NoteNodeData
    | GroupNodeData
    | PortalNodeData
    | ShapeNodeData
    | BoardNodeData
    | BandNodeData
    | FileNodeData
    | GeneratorNodeData
    | TreeNodeData
}

// ---------- Ligações com significado ----------

// Entre dois terminais: "conversa" (os dois falam à vontade) ou "comanda" (a origem manda
// tarefas; o destino só responde a quem o comandou). Entre um terminal e uma nota, portal ou
// quadro: readOnly deixa o agente só ler.
export type EdgeKind = 'conversa' | 'comanda'

export interface EdgeData {
  kind?: EdgeKind
  readOnly?: boolean
  // Rótulo livre mostrado na linha ("revisa", "pede testes"…)
  label?: string
  // Desenho da linha na versão 1.x
  shape?: EdgeShape
  [key: string]: unknown
}

export type EdgeShape = 'cabo' | 'trilho'

export interface SavedEdge {
  id: string
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
  data?: EdgeData
}

export interface WorkspaceFile {
  version: 1
  name: string
  viewport?: { x: number; y: number; zoom: number }
  nodes: SavedNode[]
  edges: SavedEdge[]
  // Rascunho do Prompt Composer por terminal
  drafts?: Record<string, string>
  settings: { lastCwd?: string; lastKind?: AgentKind; lastRoleId?: string; view?: ProjectView }
  // Presente quando o workspace é um andar: cópia isolada em git worktrees
  floor?: FloorInfo
}

// Como a pessoa deixou o projeto na tela
export interface ProjectView {
  tab?: string
  // Abas que já apareceram (no Essencial, cada uma aparece quando passa a ter o que mostrar)
  tabs?: string[]
  // Abas que a pessoa fechou: voltam quando ela abrir de novo
  closed?: string[]
  // Para quem vai o que ela escreve ("all": a equipe)
  target?: string
  // Só a conversa deste agente (sem isso, todas as do projeto juntas)
  solo?: string
  // Conversa ou terminal na aba da conversa
  terminal?: boolean
  // Divisórias dos painéis (0 a 1)
  splitX?: number
  splitY?: number
  // Equipe mostrada na aba da equipe (sem isso, todos os agentes)
  team?: string
}

export interface FloorInfo {
  baseWorkspaceId: string
  branch: string
  worktrees: { repo: string; path: string }[]
  // Commit de onde cada repositório partiu (para contar o que o andar mudou)
  bases?: Record<string, string>
  // Andar de uma corrida: a mesma tarefa para vários agentes, cada um no seu andar
  race?: { id: string; task: string }
}

// Teste do projeto (o "teste" do .codingparty.json) rodando num andar
export interface FloorTest {
  command: string
  // untrusted: a pessoa ainda não aprovou este comando; idle: ainda não rodou
  state: 'untrusted' | 'idle' | 'running' | 'pass' | 'fail'
  at?: number
  output?: string
}

// O que mudou num repositório de um andar desde que ele nasceu
export interface FloorRepoStatus {
  repo: string
  path: string
  base?: string
  files: string[]
  added: number
  removed: number
  // Outros andares do mesmo repositório que mexem nos mesmos arquivos
  conflictsWith: { floorId: string; name: string; files: string[] }[]
  test?: FloorTest
  missing?: boolean
}

export type FloorStatusMap = Record<string, FloorRepoStatus[]>

// Corrida: a mesma tarefa para 2 a 4 agentes, cada um num andar próprio
export interface RaceRequest {
  task: string
  kinds: AgentKind[]
  cwd: string
}

export interface WorkspaceMeta {
  id: string
  name: string
  floor?: boolean
  // Última gravação do arquivo (ms)
  modified?: number
}

// Cópia de segurança de um workspace: uma por dia (name = data) e a de antes de voltar a uma cópia
export interface WorkspaceBackup {
  name: string
  savedAt: number
  nodes: number
}

export interface FloorResult {
  meta: WorkspaceMeta
  // Pastas que não estão em repositório git e ficaram como estavam
  unchanged: string[]
  // Arquivos ignorados pelo git copiados do projeto para o andar (.env e o que o .codingparty.json pedir)
  copied?: string[]
}

// O que aterrissar um andar faria em cada repositório
export interface LandRepoPreview {
  repo: string
  // Branch aberta no repositório original: é nela que o trabalho entra
  target: string
  commits: string[]
  files: string[]
  // Mudanças sem commit na worktree do andar (não entram no merge)
  dirty: string[]
  // O repositório original tem mudanças sem commit: o merge é recusado
  targetDirty: boolean
  conflicts: string[]
  error?: string
}

export interface LandPreview {
  branch: string
  baseWorkspaceId: string
  repos: LandRepoPreview[]
}

export interface LandResult {
  merged: string[]
  failures: string[]
}

// ---------- Topologia que o AgentBus usa para rotear mensagens ----------

export interface Topology {
  terminals: { id: string; title: string; kind: AgentKind; role?: string; roleId?: string; remote?: HostType; delegatedBy?: string; launch?: AgentLaunch }[]
  notes: { id: string; title: string; text: string }[]
  portals: { id: string; title: string; url: string }[]
  boards: ({ id: string } & BoardNodeData)[]
  files?: { id: string; title: string; path: string }[]
  generators?: { id: string; title: string; settings: GeneratorSettings; images: string[] }[]
  // a → b; kind "comanda": a manda em b. readOnly: o terminal só lê a nota/portal/quadro
  edges: { a: string; b: string; kind?: EdgeKind; readOnly?: boolean }[]
}

// Equipe salva pela pessoa a partir de uma equipe do projeto ("Salvar como equipe pronta").
// Posições relativas ao grupo; os responsáveis das etapas de um quadro apontam para a key do membro.
export interface SavedTeam {
  id: string
  name: string
  description: string
  members: {
    key: string
    title: string
    roleId?: string
    kind: AgentKind
    model?: ClaudeModel
    x: number
    y: number
    width: number
    height: number
  }[]
  extras: {
    key: string
    type: 'note' | 'board' | 'portal' | 'generator'
    x: number
    y: number
    width: number
    height: number
    // Gerador: a receita (prompt, modelo, tamanho), sem as imagens
    data: NoteNodeData | BoardNodeData | PortalNodeData | GeneratorNodeData
  }[]
  links: { a: string; b: string; data?: EdgeData }[]
  executionPlan?: ExecutionPlanStep[]
}

// Partitura: uma equipe inteira num arquivo (.spacepart) para guardar ou mandar para alguém:
// agentes (tipo, modelo, papel), notas, quadros (o fluxo), portals, ligações e os papéis usados.
export interface Partitura {
  formato: 'spacepart-partitura'
  versao: 1
  nome: string
  descricao: string
  equipe: SavedTeam
  papeis: Role[]
}

// Mudança num quadro feita pelo bus (agente) ou pedida pela interface
// Uma linha da visão de conversa (Claude Code)
// O que uma edição mudou num arquivo
export interface ChatChange {
  added: number
  removed: number
  // "+ linha" e "- linha" (só o começo, nas edições grandes)
  lines: string[]
}

// Os passos que o agente anotou para si
export interface PlanStep {
  text: string
  state: 'todo' | 'doing' | 'done'
}

export interface ChatSnapshot {
  plan?: PlanStep[]
  // Muda quando chega algo novo
  rev: string
  entries: ChatEntry[]
}

export interface ChatEntry {
  role: 'user' | 'assistant' | 'tool' | 'spacepart'
  text: string
  at: number
  // Ferramenta usada (role "tool") e um resumo do resultado
  tool?: string
  result?: string
  error?: boolean
  change?: ChatChange
}

// Consumo de um agente (painel de economia)
export interface AgentUsage {
  id: string
  kind: AgentKind
  // Contexto em uso agora (tokens) e quanto isso é da janela do modelo
  tokens: number
  percent: number
  model?: string
  // Claude Code: tokens escritos na conversa (no trecho lido) e quantas vezes editou arquivos
  // ou rodou comandos nos últimos 15 minutos
  output?: number
  handsOn?: number
}

// Trava de segurança: um agente quer rodar algo arriscado e espera a resposta da pessoa
export interface GuardRequest {
  id: string
  workspaceId: string
  terminalId: string
  title: string
  category: 'admin' | 'registro' | 'apagar'
  reason: string
  command: string
}

export interface AttentionItem {
  id: string
  workspaceId: string
  nodeId: string
  taskId?: number
  kind: 'waiting' | 'permission' | 'returned' | 'uncertain' | 'review' | 'blocked' | 'progress' | 'completed' | 'integration' | 'draft'
  stage?: string
  deliveryId?: string
  commit?: string
  title: string
  detail: string
  since: number
}

// Um agente pediu outro agente (spacepart agente novo): a interface cria o nó, ligado a ele
// (o líder manda no novo), e o terminal abre já com a tarefa
export interface AgentRequest {
  requestId: string
  workspaceId: string
  leaderId: string
  kind: AgentKind
  title?: string
  // Nome ou id do papel
  role?: string
  cwd?: string
  prompt: string
}


// Pergunta do processo principal (fechar, sair) mostrada como diálogo do próprio app
export interface WindowAsk {
  requestId: string
  title: string
  message: string
  detail?: string
  buttons: string[]
  defaultId: number
  cancelId: number
}

export type AgentRequestResult = { id: string; title: string } | { error: string }

// Um agente pediu uma banda (spacepart banda): a interface cria
export interface BandRequest {
  workspaceId: string
  title: string
  members: string[]
}

export interface BoardUpdate {
  restoreStages?: boolean
  workspaceId: string
  boardId: string
  data: BoardNodeData
}

// Ações da interface num quadro, aplicadas pelo bus (que entrega a tarefa a quem for a vez)
export type BoardAction =
  | { type: 'create'; title: string; detail?: string; stage?: string; assignee?: string }
  | { type: 'move'; taskId: number; stage: string }
  // Não passou na revisão da pessoa: volta, com o motivo, para quem fez
  | { type: 'return'; taskId: number; reason: string }
  | { type: 'assign'; taskId: number; terminalId: string | null }
  | { type: 'require-git'; taskId: number; required: boolean }
  | { type: 'retry'; taskId: number }
  | { type: 'remove'; taskId: number }

// Eventos do bus mostrados no console e no painel de atividade
// Uma linha da atividade. from/to são ids do projeto ("voce" = a pessoa). Os nomes são os da hora em
// que aconteceu: depois o agente pode mudar de nome ou sair.
export interface ActivityEntry extends Omit<BusActivity, 'kind'> {
  id: string
  at: number
  fromTitle: string
  toTitle: string
  kind: BusActivity['kind'] | 'composer'
}

// O que a conversão do canvas trouxe de cada projeto
export interface MigratedProject {
  id: string
  name: string
  agents: number
  teams: number
  notes: number
  boards: number
  pages: number
  files: number
  generators: number
  // Sem equivalente no 2.0: continuam no arquivo antigo
  drawings: number
  labels: number
  // Textos soltos, guardados numa nota
  texts: number
  copy: boolean
}

export interface MigrationReport {
  at: number
  from: string
  projects: MigratedProject[]
  // Arquivos que não deu para ler (continuam na pasta antiga)
  unreadable: string[]
  seen: boolean
}

export interface BusActivity {
  from: string
  to: string
  kind: 'message' | 'note' | 'portal' | 'task' | 'image'
  // Trecho do que aconteceu (texto da mensagem, linha da nota, ação no portal)
  summary: string
  // Imagem pronta de um gerador: mostrada em miniatura no cartão e no painel de atividade
  image?: string
}

export interface NoteAppend {
  workspaceId: string
  noteId: string
  text: string
}

export const IPC = {
  // Conversas, fila, permissões, fotos, mudanças e arquivos (shared/work.ts): método + argumentos
  workCall: 'work:call',
  workEvent: 'work:event',
  ptySpawn: 'pty:spawn',
  ptyWrite: 'pty:write',
  ptySubmit: 'pty:submit',
  ptyResize: 'pty:resize',
  ptyKill: 'pty:kill',
  ptyOutput: 'pty:output',
  ptyDrawn: 'pty:drawn',
  ptyVisible: 'pty:visible',
  ptyDetach: 'pty:detach',
  ptyLost: 'pty:lost',
  ptyReopenLost: 'pty:reopen-lost',
  ptyRelaunched: 'pty:relaunched',
  allowAllGet: 'allow-all:get',
  allowAllSet: 'allow-all:set',
  ptyUsage: 'pty:usage',
  chatRead: 'chat:read',
  ptyScreen: 'pty:screen',
  fileInfo: 'file:info',
  partituraSave: 'partitura:save',
  partituraOpen: 'partitura:open',
  partituraRead: 'partitura:read',
  fileReveal: 'file:reveal',
  fileOpen: 'file:open',
  ptyExit: 'pty:exit',
  ptyStatus: 'pty:status',

  workspaceList: 'workspace:list',
  workspaceCurrent: 'workspace:current',
  workspaceCreate: 'workspace:create',
  workspaceRename: 'workspace:rename',
  workspaceDelete: 'workspace:delete',
  workspaceLoad: 'workspace:load',
  workspacePeek: 'workspace:peek',
  workspaceSave: 'workspace:save',
  workspaceSaveSync: 'workspace:save-sync',
  workspaceSaveFailed: 'workspace:save-failed',
  workspaceBackups: 'workspace:backups',
  workspaceRestore: 'workspace:restore',
  workspaceBackupsFolder: 'workspace:backups-folder',
  workspaceUnload: 'workspace:unload',
  workspaceRunning: 'workspace:running',
  floorCreate: 'floor:create',
  floorPreview: 'floor:preview',
  floorCommit: 'floor:commit',
  floorLand: 'floor:land',
  floorFinish: 'floor:finish',
  fileList: 'file:list',
  routinesList: 'routines:list',
  routinesSave: 'routines:save',
  routinesRemove: 'routines:remove',
  routinesRunNow: 'routines:run-now',
  routinesChanged: 'routines:changed',
  routineFired: 'routines:fired',
  usageLimits: 'usage:limits',
  usageScan: 'usage:scan',

  portalRegister: 'portal:register',
  portalUnregister: 'portal:unregister',

  rolesLoad: 'roles:load',
  rolesSave: 'roles:save',
  rolesDefaults: 'roles:defaults',

  topology: 'bus:topology',
  busActivity: 'bus:activity',
  activityList: 'activity:list',
  activityAdd: 'activity:add',
  migrationGet: 'workspace:migration',
  migrationSeen: 'workspace:migration-seen',
  noteAppend: 'bus:note-append',
  boardUpdate: 'bus:board-update',
  boardAction: 'bus:board-action',
  executionCreate: 'bus:execution-create',
  executionStart: 'bus:execution-start',
  executionControl: 'bus:execution-control',
  executionIntegration: 'bus:execution-integration',
  executionPlanRequest: 'bus:execution-plan-request',
  executionPlanCancel: 'bus:execution-plan-cancel',
  taskDelivery: 'bus:task-delivery',
  bandRequest: 'bus:band-request',
  floorStatus: 'floor:status',
  floorTrust: 'floor:trust',
  folderChoose: 'folder:choose',
  folderAnswer: 'folder:answer',
  floorRace: 'floor:race',
  floorDiscardRace: 'floor:discard-race',
  agentRequest: 'bus:agent-request',
  agentRequestDone: 'bus:agent-request-done',
  guardRequest: 'bus:guard-request',
  guardResolved: 'bus:guard-resolved',
  guardAnswer: 'bus:guard-answer',
  teamsList: 'teams:list',
  teamsSave: 'teams:save',
  teamsRemove: 'teams:remove',

  focusNode: 'app:focus-node',
  chime: 'app:chime',
  attentionList: 'app:attention-list',
  attentionSeen: 'app:attention-seen',
  attentionChanged: 'app:attention-changed',
  attentionOpen: 'app:attention-open',
  saveAttachment: 'app:save-attachment',
  pickFolder: 'dialog:pick-folder',
  makeFolder: 'dialog:make-folder',

  clipboardRead: 'clipboard:read',
  clipboardWrite: 'clipboard:write',
  prefsGet: 'prefs:get',
  prefsSet: 'prefs:set',
  logError: 'log:error',
  appReady: 'app:ready',
  windowControl: 'window:control',
  windowAsk: 'window:ask',
  windowAskDone: 'window:ask-done',
  windowMaximized: 'window:maximized',
  windowLeaving: 'window:leaving',
  secondBrainCheck: 'brain:check',
  brainRecent: 'brain:recent',
  brainRead: 'brain:read',
  brainOpen: 'brain:open',
  appInfo: 'app:info',
  updateCheck: 'app:update-check',
  updateInstall: 'app:update-install',
  setupCheck: 'app:setup-check',
  agentUpdates: 'app:agent-updates',
  setupRun: 'app:setup-run',
  // Node.js e Git pedidos pelo instalador: confere e instala só o que falta
  toolsPending: 'app:tools-pending',
  setupTools: 'app:setup-tools',
  skillsList: 'skills:list',
  phoneStatus: 'phone:status',
  phoneSet: 'phone:set',
  phoneDevice: 'phone:device',
  setupRunEvent: 'app:setup-run-event',
  setupCancel: 'app:setup-cancel',
  reportProblem: 'app:report-problem',
  openLicenses: 'app:open-licenses',
  imageSetupPending: 'gen:setup-pending',
  imageSetupStart: 'gen:setup-start',
  imageSetupCancel: 'gen:setup-cancel',
  imageSetupProgress: 'gen:setup-progress',
  comfyStatus: 'gen:comfy-status',
  generatorRun: 'gen:run',
  generatorCancel: 'gen:cancel',
  generatorUpdate: 'gen:update',
  generatorImage: 'gen:image',
  generatorFolder: 'gen:open-folder',
  openLogs: 'log:open-folder',
  openFolder: 'shell:open-folder'
} as const

export const AGENT_LABELS: Record<AgentKind, string> = {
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

export const HOST_LABELS: Record<HostType, string> = {
  local: 'Windows',
  wsl: 'WSL',
  ssh: 'SSH',
  docker: 'Docker'
}

// Cores de papéis, grupos e desenhos: sóbrias, legíveis no fundo preto e no claro
export const NODE_COLORS = ['#a1a1aa', '#e5484d', '#f0a33a', '#3fb27f', '#4f8cff', '#9b8afb', '#d8689f'] as const

// Cores neon das versões antigas (guardadas em workspaces, papéis e partituras) e a
// equivalente sóbria de cada uma. Convertidas ao abrir.
const LEGACY_COLORS: Record<string, string> = {
  '#22e5ff': '#a1a1aa',
  '#a855f7': '#9b8afb',
  '#ff2bd6': '#d8689f',
  '#3dffa2': '#3fb27f',
  '#ffc93d': '#f0a33a',
  '#ff4d7e': '#e5484d',
  '#ff8a4c': '#e07b4f',
  '#7fadff': '#4f8cff',
  '#e8e8f4': '#d4d4d8'
}

export function migrateColor<T extends string | undefined>(color: T): T {
  return ((color && LEGACY_COLORS[color.toLowerCase()]) || color) as T
}
