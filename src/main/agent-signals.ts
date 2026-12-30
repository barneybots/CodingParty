import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'

// Estado exato dos agentes: em vez de adivinhar pelo silêncio da tela, o próprio agente avisa
// quando começa a trabalhar, quando espera você (permissão ou pergunta) e quando termina.
// - Claude Code: ganchos (hooks) assíncronos no --settings de cada terminal
// - OpenCode: um plugin carregado pela configuração extra (OPENCODE_CONFIG)
// - Codex: o "notify" dele, chamado no fim de cada turno
// Cada aviso grava "<sinal> <hora>" em <pasta de sinais>\<terminal>.state; o app observa a pasta.
// O OpenCode também grava o ID da conversa em <terminal>.session, para retomar a conversa certa.
// Ideia (não o código) do Octo, de Lucas Marujo (github.com/lucasmarujo/octo, licença MIT).

export type AgentSignal = 'busy' | 'waiting' | 'finished'

const SIGNALS: AgentSignal[] = ['busy', 'waiting', 'finished']

// Lê "busy 14:03:22,51" → 'busy'
export function parseSignal(text: string): AgentSignal | undefined {
  const word = text.trim().split(/\s+/)[0]?.toLowerCase()
  return SIGNALS.find((s) => s === word)
}

// Grava o sinal no arquivo do terminal. A hora junto faz dois "finished" seguidos serem mudanças
// diferentes no arquivo (o app compara o conteúdo).
export const SIGNAL_CMD = [
  '@echo off',
  'if "%SPACEPART_SIGNALS%"=="" exit /b 0',
  'if "%SPACEPART_TERMINAL_ID%"=="" exit /b 0',
  '>"%SPACEPART_SIGNALS%\\%SPACEPART_TERMINAL_ID%.state" echo %1 %DATE% %TIME%',
  ''
].join('\r\n')

// O que os dois plugins do OpenCode (1 e 2) têm em comum
const OPENCODE_COMMON = `import { writeFileSync } from "node:fs"
import { join } from "node:path"

const dir = process.env.SPACEPART_SIGNALS
const id = process.env.SPACEPART_TERMINAL_ID
const busy = new Set()
let last = ""
let session = ""

function write(name, text) {
  if (!dir || !id) return
  try {
    writeFileSync(join(dir, id + name), text)
  } catch {}
}

function report(signal) {
  if (signal === last) return
  last = signal
  write(".state", signal + " " + Date.now())
}

function remember(sessionID) {
  if (!sessionID || sessionID === session) return
  session = sessionID
  write(".session", sessionID)
}
`

// Plugin do OpenCode. Roda dentro do OpenCode, que herda as variáveis do terminal. Escreve direto
// no arquivo (sem abrir processos) e nunca deixa um erro chegar ao OpenCode.
export const OPENCODE_PLUGIN = `${OPENCODE_COMMON}
const replies = ["permission.replied", "question.replied", "question.rejected"]

async function event({ event }) {
  try {
    const properties = event.properties ?? {}
    if (event.type === "session.status") {
      remember(properties.sessionID)
      if (properties.status?.type === "idle") {
        busy.delete(properties.sessionID)
        if (busy.size === 0) report("finished")
      } else {
        busy.add(properties.sessionID)
        report("busy")
      }
    } else if (event.type === "permission.asked" || event.type === "question.asked") {
      report("waiting")
    } else if (replies.includes(event.type) && busy.size > 0) {
      report("busy")
    }
  } catch {}
}

export default {
  id: "codingparty",
  server: async () => ({ event }),
}
`

// Caminho como file:// (o OpenCode carrega plugins locais por URL)
export function fileUrl(path: string): string {
  const text = path.replace(/\\/g, '/')
  const prefix = text.startsWith('/') ? 'file://' : 'file:///'
  return prefix + text.replace(/[^A-Za-z0-9\-._~/:]/g, (ch) => encodeURIComponent(ch))
}

// Ganchos do Claude Code que gravam o estado. Assíncronos: não atrasam o agente.
export function claudeSignalHooks(signalCmd: string): Record<string, unknown[]> {
  const hook = (signal: AgentSignal): Record<string, unknown> => ({
    type: 'command',
    command: 'cmd.exe',
    args: ['/d', '/c', signalCmd, signal],
    async: true,
    timeout: 10
  })
  return {
    UserPromptSubmit: [{ hooks: [hook('busy')] }],
    PostToolUse: [{ hooks: [hook('busy')] }],
    // Pergunta ao usuário ou plano para aprovar: é com você
    PreToolUse: [{ matcher: 'AskUserQuestion|ExitPlanMode', hooks: [hook('waiting')] }],
    PermissionRequest: [{ hooks: [hook('waiting')] }],
    Stop: [{ hooks: [hook('finished')] }],
    StopFailure: [{ hooks: [hook('finished')] }]
  }
}

// O Codex chama o "notify" no fim de cada turno (com um JSON como último argumento, que o
// .cmd ignora). Em strings literais do TOML (aspas simples), as barras do Windows passam como estão.
// Quem já tem um notify próprio no config.toml continua com o dele.
export function codexNotifyOverride(signalCmd: string): string | undefined {
  if (signalCmd.includes("'")) return undefined
  const home = process.env.CODEX_HOME || join(os.homedir(), '.codex')
  const config = join(home, 'config.toml')
  try {
    if (existsSync(config) && /^\s*notify\s*=/m.test(readFileSync(config, 'utf8'))) return undefined
  } catch {
    return undefined
  }
  return `notify=['cmd.exe','/d','/c','${signalCmd}','finished']`
}

// O OpenCode 2 mudou o formato dos plugins e o nome dos avisos. Uma conversa auxiliar começa com a
// principal ainda trabalhando: só a primeira conta como a conversa do terminal.
export const OPENCODE2_PLUGIN = `${OPENCODE_COMMON}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function event(type, sessionID) {
  if (type === "session.execution.started") {
    if (busy.size === 0) remember(sessionID)
    busy.add(sessionID)
    report("busy")
  } else if (type.startsWith("session.execution.")) {
    busy.delete(sessionID)
    if (busy.size === 0) report("finished")
  } else if (type === "permission.asked" || type === "form.created") {
    report("waiting")
  } else if (["permission.replied", "form.replied", "form.cancelled"].includes(type) && busy.size > 0) {
    report("busy")
  }
}

export default {
  id: "codingparty",
  setup(ctx) {
    const stop = new AbortController()
    void (async () => {
      while (!stop.signal.aborted) {
        try {
          for await (const e of ctx.event.subscribe({ signal: stop.signal })) event(e.type, e.data?.sessionID)
        } catch {}
        await pause(1000)
      }
    })()
    return () => stop.abort()
  }
}
`
