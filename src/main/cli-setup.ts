import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { getLanguage, t } from '@shared/i18n'
import { claudeSignalHooks, fileUrl, OPENCODE_PLUGIN, OPENCODE2_PLUGIN, SIGNAL_CMD } from './agent-signals'
import { createFinder } from '../core/find-executable'
import type { AgentBus } from './bus'
import { imagesFolder } from './generators'
import type { SpawnContext } from './pty-manager'
import type { LaunchTuning } from '@shared/ipc'
import type { Connections } from './workshop'
import { inspectSecondBrain } from './second-brain'
import { hasOwnStatusLine, limitsFile } from './usage-report'

// Instala o comando `spacepart` para os terminais do app:
// - spacepart.cmd para PowerShell/cmd
// - spacepart (script sh) para Git Bash, que é o shell que o Claude Code usa no Windows, e para
//   o WSL, onde chama o CodingParty.exe do Windows pela interoperabilidade (as variáveis passam
//   pelo WSLENV)
// Os dois rodam a CLI com o próprio executável do app em modo Node (ELECTRON_RUN_AS_NODE),
// então o usuário não precisa ter Node instalado.

const CMD_SHIM = [
  '@echo off',
  'setlocal',
  'set ELECTRON_RUN_AS_NODE=1',
  '"%SPACEPART_EXE%" "%SPACEPART_CLI%" %*',
  ''
].join('\r\n')

const SH_SHIM = [
  '#!/bin/sh',
  'export ELECTRON_RUN_AS_NODE=1',
  'export WSLENV="${WSLENV:+$WSLENV:}ELECTRON_RUN_AS_NODE:SPACEPART_BUS:SPACEPART_TOKEN:SPACEPART_TERMINAL_ID:SPACEPART_LANG"',
  'exec "$SPACEPART_EXE" "$SPACEPART_CLI" "$@"',
  ''
].join('\n')

// Instruções do CodingParty para os agentes (agentsetup.instructions e agentsetup.remoteInstructions,
// uma linha só). Ficam no idioma do app no momento em que o agente abre.

export function cliScript(name: string): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'cli', name)
    : join(app.getAppPath(), 'resources', 'cli', name)
}

// Pastas onde os instaladores dos agentes (e do Node.js e do Git) costumam colocar os comandos.
// Entram no PATH dos terminais mesmo que ainda não existam: assim, o que for instalado com o app
// aberto (pelos Primeiros passos) já é encontrado, sem reiniciar o CodingParty.
function agentInstallDirs(): string[] {
  const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files'
  return [
    join(os.homedir(), '.local', 'bin'),
    join(process.env.APPDATA ?? join(os.homedir(), 'AppData', 'Roaming'), 'npm'),
    join(programFiles, 'nodejs'),
    join(programFiles, 'Git', 'cmd')
  ]
}

// Variáveis salvas no Windows (usuário e máquina), lidas do registro.
function persistentEnvNames(): Set<string> {
  const names = new Set<string>()
  for (const key of ['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment']) {
    const out = spawnSync('reg', ['query', key], { windowsHide: true, encoding: 'utf8' })
    for (const line of out.stdout?.split(/\r?\n/) ?? []) {
      const m = /^\s{4}(\S+)\s{4}REG_/.exec(line)
      if (m) names.add(m[1].toUpperCase())
    }
  }
  return names
}

// Ambiente dos terminais: o do app, sem as marcas de uma sessão do Claude Code que tenha
// aberto o CodingParty. Herdadas, elas fazem os agentes se acharem "sessões filhas" (e, por
// exemplo, não salvarem as conversas). Variáveis que você mesmo configurou no Windows ficam.
function terminalBaseEnv(): Record<string, string> {
  const persistent = persistentEnvNames()
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(process.env)) {
    if (value === undefined) continue
    if (/^(SPACEPART_|CODEX_THREAD_ID$|CODEX_INTERNAL_ORIGINATOR_OVERRIDE$)/i.test(name)) continue
    const inheritedSession = /^(CLAUDE|ANTHROPIC_|MCP_)/i.test(name) && !persistent.has(name.toUpperCase())
    if (!inheritedSession) env[name] = value
  }
  return env
}

// Quanto o Claude Code espera a resposta de uma permissão pelo app (no terminal, espera para sempre)
const ASK_SECONDS = 3600

export function setupCli(
  bus: AgentBus,
  findRole: SpawnContext['findRole'],
  getPrefs: SpawnContext['getPrefs'],
  trust: SpawnContext['trust'],
  forks: SpawnContext['forkOf'],
  // Endereço em que este agente conversa com o app (texto ao vivo, permissões e perguntas)
  linkFor: (terminalId: string) => string,
  connections: Connections
): SpawnContext {
  const userData = app.getPath('userData')
  const binDir = join(userData, 'bin')
  const mcpDir = join(userData, 'mcp')
  const briefingDir = join(userData, 'instrucoes')
  const imagesDir = imagesFolder()
  // Estado exato e conversas dos agentes (ver agent-signals.ts); o que sobrou da última execução sai
  const signalsDir = join(userData, 'sinais')
  for (const d of [binDir, mcpDir, briefingDir, imagesDir, signalsDir]) mkdirSync(d, { recursive: true })
  for (const f of readdirSync(signalsDir)) if (f.endsWith('.state')) rmSync(join(signalsDir, f), { force: true })
  const signalCmd = join(binDir, 'spacepart-signal.cmd')
  writeFileSync(signalCmd, SIGNAL_CMD)
  const openCodePlugin = join(binDir, 'codingparty-opencode-plugin.js')
  writeFileSync(openCodePlugin, OPENCODE_PLUGIN)
  // O OpenCode 2 só aceita plugin em pasta
  const openCode2Plugin = join(binDir, 'codingparty-opencode')
  mkdirSync(openCode2Plugin, { recursive: true })
  writeFileSync(join(openCode2Plugin, 'package.json'), JSON.stringify({ name: 'codingparty-opencode', version: '1.0.0', type: 'module', main: 'index.js' }))
  writeFileSync(join(openCode2Plugin, 'index.js'), OPENCODE2_PLUGIN)
  writeFileSync(join(binDir, 'spacepart.cmd'), CMD_SHIM)
  writeFileSync(join(binDir, 'spacepart'), SH_SHIM)
  // O mesmo comando com o nome novo do app (spacepart continua valendo para papéis e equipes antigos)
  writeFileSync(join(binDir, 'codingparty.cmd'), CMD_SHIM)
  writeFileSync(join(binDir, 'codingparty'), SH_SHIM)

  // No Windows a variável costuma se chamar "Path"; reaproveita a chave existente
  // para não criar duas versões com maiúsculas diferentes.
  const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') ?? 'Path'
  const currentPath = process.env[pathKey] ?? ''
  const known = currentPath.toLowerCase().split(';')
  const extraDirs = agentInstallDirs().filter((d) => !known.includes(d.toLowerCase()))
  const terminalPath = [binDir, currentPath, ...extraDirs].filter(Boolean).join(';')

  // Procura no mesmo PATH que os terminais usam
  const findExecutable = createFinder(terminalPath)

  // terminal → ID da conversa, um arquivo por agente (sessoes-claude.json, sessoes-opencode.json)
  const sessionStore = (name: string): SpawnContext['claudeSessions'] => {
    const file = join(userData, name)
    let sessions: Record<string, string> = {}
    try {
      if (existsSync(file)) sessions = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      // arquivo ilegível: as conversas recomeçam do zero
    }
    return {
      get: (terminalId) => sessions[terminalId],
      set: (terminalId, sessionId) => {
        if (sessions[terminalId] === sessionId) return
        sessions[terminalId] = sessionId
        writeFileSync(file, JSON.stringify(sessions, null, 2), 'utf8')
      }
    }
  }
  const claudeSessions = sessionStore('sessoes-claude.json')
  const openCodeSessions = sessionStore('sessoes-opencode.json')
  // Aqui, o caminho do arquivo da conversa
  const codexSessions = sessionStore('sessoes-codex.json')
  // Aqui, a pasta em que o agente já conversou
  const folderTalks = sessionStore('conversas-por-pasta.json')

  const briefingFileFor = (terminalId: string, text: string): string => {
    const file = join(briefingDir, `${terminalId}.md`)
    writeFileSync(file, text, 'utf8')
    return file
  }

  // Servidor MCP "spacepart" para o Claude Code: as mesmas ações da CLI como ferramentas nativas.
  // O token muda a cada execução do app, então o arquivo é regravado a cada início de agente.
  const mcpConfigFor = (terminalId: string): string => {
    const file = join(mcpDir, `${terminalId}.json`)
    const config = {
      mcpServers: {
        spacepart: {
          type: 'stdio',
          command: process.execPath,
          args: [cliScript('spacepart-mcp.cjs')],
          env: {
            ELECTRON_RUN_AS_NODE: '1',
            SPACEPART_BUS: bus.pipePath,
            SPACEPART_TOKEN: bus.tokenFor(terminalId),
            SPACEPART_TERMINAL_ID: terminalId,
            // Idioma das descrições das ferramentas e das mensagens do próprio servidor
            SPACEPART_LANG: getLanguage()
          }
        }
      }
    }
    writeFileSync(file, JSON.stringify(config, null, 2))
    return file
  }

  // Para o OpenCode: as instruções (por arquivo) e o mesmo servidor MCP, no formato dele.
  // Ele soma este arquivo à configuração da pessoa, então modelo e permissões dela continuam valendo.
  const openCodeConfigFor = (terminalId: string, briefingFile: string, major: number, permission?: Record<string, unknown>, tuning?: LaunchTuning, folder = ''): string => {
    const file = join(mcpDir, `${terminalId}.opencode.json`)
    const server = {
      type: 'local',
      command: [process.execPath, cliScript('spacepart-mcp.cjs')],
      environment: {
        ELECTRON_RUN_AS_NODE: '1',
        SPACEPART_BUS: bus.pipePath,
        SPACEPART_TOKEN: bus.tokenFor(terminalId),
        SPACEPART_TERMINAL_ID: terminalId,
        // Idioma das descrições das ferramentas e das mensagens do próprio servidor
        SPACEPART_LANG: getLanguage()
      }
    }
    // Conexões que a pessoa desligou para esta pasta
    const known = connections.openCodeServers(folder)
    const disabled = Object.fromEntries(connections.offFor(folder, 'opencode').flatMap((name) => (known[name] ? [[name, { ...known[name], enabled: false }]] : [])))
    const config = {
      $schema: 'https://opencode.ai/config.json',
      instructions: [briefingFile],
      ...(tuning?.modelName ? { model: tuning.modelName } : {}),
      ...(tuning?.mode === 'plano' ? { default_agent: 'plan' } : {}),
      // Avisa o estado (trabalhando, esperando você, terminou) e o ID da conversa
      ...(major >= 2 ? { plugins: [fileUrl(openCode2Plugin)] } : { plugin: [fileUrl(openCodePlugin)] }),
      // Bloqueios do papel (comandos, edição, internet, administrador)
      ...(permission ? { permission } : {}),
      // codemode: false deixa cada ferramenta à vista do modelo, como na versão 1
      mcp: major >= 2 ? { servers: { ...disabled, spacepart: { ...server, codemode: false } } } : { ...disabled, spacepart: { ...server, enabled: true } }
    }
    writeFileSync(file, JSON.stringify(config, null, 2))
    return file
  }

  // Configuração extra do Claude Code, por terminal.
  // Trava de segurança: gancho PreToolUse que, antes de cada comando (Bash ou PowerShell), roda
  // "spacepart guard", que pede aprovação no app se o comando for arriscado. Forma sem shell
  // (programa + argumentos): funciona com ou sem Git Bash.
  // Painel de uso: a barra de status é o único lugar onde o Claude Code entrega os limites do plano
  // sem precisar das credenciais. Quem já tem uma barra própria continua com ela.
  // Estado exato: ganchos assíncronos que avisam quando ele trabalha, espera você ou termina.
  const claudeSettingsFor = (terminalId: string, unguarded: boolean, folder: string): string | undefined => {
    const prefs = getPrefs()
    const meter = prefs.claudeLimitMeter && !hasOwnStatusLine()
    const file = join(mcpDir, `${terminalId}.guard.json`)
    const hooks = claudeSignalHooks(signalCmd) as Record<string, unknown[]>
    // Por endereço local, sem abrir um programa a cada linha: o texto enquanto ele escreve, e as
    // permissões e perguntas, que dá para responder pelo app ou no terminal
    const link = (timeout: number): Record<string, unknown> => ({
      type: 'http', url: linkFor(terminalId), timeout, headers: { 'x-spacepart-token': '$SPACEPART_TOKEN' }, allowedEnvVars: ['SPACEPART_TOKEN']
    })
    hooks.MessageDisplay = [{ hooks: [link(5)] }]
    hooks.PermissionRequest = [...hooks.PermissionRequest, { hooks: [link(ASK_SECONDS)] }]
    if (prefs.securityGuard && !unguarded) {
      hooks.PreToolUse = [
        {
          matcher: 'Bash|PowerShell',
          hooks: [{ type: 'command', command: 'cmd.exe', args: ['/d', '/c', join(binDir, 'spacepart.cmd'), 'guard'], timeout: 220 }]
        },
        ...hooks.PreToolUse
      ]
    }
    const off = connections.offFor(folder, 'claude')
    const settings = {
      hooks,
      // Conexões que a pessoa desligou para esta pasta
      ...(off.length ? { permissions: { deny: off.map((name) => `mcp__${name.replace(/[^\w-]/g, '_')}`) } } : {}),
      ...(meter ? { statusLine: { type: 'command', command: 'spacepart status-line' } } : {})
    }
    writeFileSync(file, JSON.stringify(settings, null, 2))
    return file
  }

  return {
    binDir,
    imagesDir,
    signalsDir,
    signalCmd,
    claudeSettingsFor,
    // Lidas a cada início de agente: seguem o idioma do app naquele momento
    get agentInstructions() {
      return t('agentsetup.instructions')
    },
    get remoteInstructions() {
      return t('agentsetup.remoteInstructions')
    },
    mcpConfigFor,
    codexLaunchFor(id, executable, cwd, instructions, prompt, bypass, notify, session, trusted, tuning) {
      const mcp = JSON.parse(readFileSync(mcpConfigFor(id), 'utf8')).mcpServers.spacepart
      const taskFile = prompt ? join(briefingDir, id + '.task.md') : undefined
      if (taskFile) writeFileSync(taskFile, prompt!, 'utf8')
      const shellEnv = {
        SPACEPART_EXE: process.execPath, SPACEPART_CLI: cliScript('spacepart.cjs'),
        SPACEPART_BUS: bus.pipePath, SPACEPART_TOKEN: bus.tokenFor(id), SPACEPART_TERMINAL_ID: id,
        SPACEPART_AGENT_KIND: 'codex', SPACEPART_LANG: getLanguage(), [pathKey]: terminalPath
      }
      // lang: os avisos que o codex-launch.cjs monta rodam aqui no app, sem SPACEPART_LANG no ambiente
      const config = { executable, cwd, instructionsFile: briefingFileFor(id, instructions), taskFile, mcp, shellEnv, bypass, notify, session, trusted, tuning, off: connections.offFor(cwd, 'codex'), lang: getLanguage() }
      writeFileSync(join(mcpDir, id + '.codex.json'), JSON.stringify(config), 'utf8')
      // O terminal abre o codex.exe direto. Passar por um script rodando no próprio app
      // (ELECTRON_RUN_AS_NODE) deixava o Codex sem o terminal: ele fechava na hora, com código 1
      // e sem mensagem.
      try {
        const launcher = cliScript('codex-launch.cjs')
        const { nativeExecutable, launchArguments } = createRequire(launcher)(launcher)
        return { file: nativeExecutable(executable), args: launchArguments(config), env: {} }
      } catch (err) {
        console.error('Codex: abrindo pelo PowerShell porque o executável nativo não foi encontrado:', err)
        return undefined
      }
    },
    trust,
    tokenFor: (id) => bus.tokenFor(id),
    openCodeConfigFor,
    briefingFileFor,
    claudeSessions,
    openCodeSessions,
    forkOf: (terminalId) => forks(terminalId),
    codexSessions,
    folderTalks,
    findExecutable,
    findRole,
    getPrefs,
    secondBrain: () => {
      const dir = getPrefs().secondBrainPath
      const info = inspectSecondBrain(dir)
      return info.exists ? { dir, entry: info.entry } : undefined
    },
    baseEnv: terminalBaseEnv(),
    linkFor,
    env: {
      [pathKey]: terminalPath,
      SPACEPART_EXE: process.execPath,
      SPACEPART_CLI: cliScript('spacepart.cjs'),
      SPACEPART_LIMITS: limitsFile(),
      SPACEPART_BUS: bus.pipePath,
      SPACEPART_SIGNALS: signalsDir
    }
  }
}
