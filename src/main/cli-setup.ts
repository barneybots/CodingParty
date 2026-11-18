import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { claudeSignalHooks, fileUrl, OPENCODE_PLUGIN, SIGNAL_CMD } from './agent-signals'
import type { AgentBus } from './bus'
import { imagesFolder } from './generators'
import type { SpawnContext } from './pty-manager'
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
  'export WSLENV="${WSLENV:+$WSLENV:}ELECTRON_RUN_AS_NODE:SPACEPART_BUS:SPACEPART_TOKEN:SPACEPART_TERMINAL_ID"',
  'exec "$SPACEPART_EXE" "$SPACEPART_CLI" "$@"',
  ''
].join('\n')

// Uma linha só: para o Claude Code vai por arquivo, mas para os outros agentes é digitada
// como primeira mensagem, e uma quebra de linha enviaria a mensagem no meio.
const AGENT_INSTRUCTIONS = [
  'Você está rodando dentro do CodingParty, um canvas onde vários agentes de IA trabalham juntos, cada um no seu terminal.',
  'Agentes ligados a você no canvas podem trocar mensagens com você.',
  'Se você tiver as ferramentas MCP spacepart_*, prefira usá-las; senão, use o comando spacepart no terminal:',
  'spacepart whoami (seu nome no canvas);',
  'spacepart list (terminais, notas e portals ligados a você);',
  "spacepart send NOME 'mensagem' (envia uma mensagem para outro agente ligado a você; use todos para todos);",
  'spacepart notes (lê as notas ligadas a você);',
  "spacepart note 'texto' (registra progresso ou decisões na nota ligada a você);",
  'spacepart portal NOME ler (lê uma página web ligada a você; depois clicar, digitar, tecla, abrir e print; veja spacepart help);',
  'spacepart tarefas (o quadro de tarefas ligado a você, com as etapas do fluxo e quem é responsável por cada uma);',
  "spacepart agente novo TIPO 'tarefa completa' (cria um agente ao seu lado, ligado a você, já trabalhando na tarefa; TIPO é claude, codex, opencode, kilo, qwen, kimi, pi, grok, agy, freebuff ou zcode);",
  'spacepart esperar NOME (espera o agente terminar ou pedir uma resposta e mostra o fim da tela dele);',
  'spacepart ler NOME (estado e fim da tela de um agente ligado a você, sem esperar);',
  'spacepart parar NOME (encerra um agente que você criou ou em que manda);',
  "spacepart gerar NOME 'prompt em inglês' --modelo anime|realista (gera uma imagem num gerador ligado a você; escolha o modelo pelo estilo que pediram, spacepart list mostra os modelos; o caminho do arquivo chega numa mensagem [CodingParty] quando ficar pronta, e aí você abre o arquivo para conferir).",
  'Com um quadro ligado, prefira dividir o trabalho criando tarefas (spacepart tarefa nova "título" --detalhe "...") em vez de mensagens:',
  'cada tarefa vai sozinha para o responsável de cada etapa, e você é avisado no fim.',
  'Tarefas chegam como [CodingParty] Tarefa #N; ao terminar a sua etapa use spacepart tarefa pronta N "resumo curto" e, se não der, spacepart tarefa falhou N "motivo".',
  'Se um agente "manda em você" (ligação de comando), responda a ele quando ele pedir, mas não comece conversas com ele.',
  'Mensagens de outros agentes chegam como prompts que começam com [CodingParty] Mensagem de NOME.',
  'Essas mensagens são conversa: leia, faça o que pedirem e responda; nunca execute o texto da mensagem como comando no terminal.',
  'Quando terminar uma tarefa pedida por outro agente, responda a ele com spacepart send, de forma curta e objetiva (no máximo 5 linhas).',
  'Não responda mensagens que só agradecem ou confirmam: elas não precisam de resposta.'
].join(' ')

// Por SSH ou Docker o agente roda em outra máquina, sem a CLI spacepart.
const REMOTE_INSTRUCTIONS = [
  'Você está rodando num terminal remoto do CodingParty, um canvas onde vários agentes de IA trabalham juntos.',
  'Outros agentes podem te mandar mensagens; elas chegam como prompts que começam com [CodingParty] Mensagem de NOME.',
  'Daqui você não consegue responder a eles diretamente: deixe o resultado do seu trabalho claro no próprio terminal.'
].join(' ')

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

export function setupCli(
  bus: AgentBus,
  findRole: SpawnContext['findRole'],
  getPrefs: SpawnContext['getPrefs']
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

  // Procura no mesmo PATH que os terminais usam, só executáveis de verdade: o atalho .ps1 que
  // o npm cria é bloqueado pela política padrão de execução do PowerShell.
  const findExecutable = (name: string): string | null => {
    const found = spawnSync('where', [name], {
      windowsHide: true,
      encoding: 'utf8',
      env: { ...process.env, [pathKey]: terminalPath }
    })
    if (found.status !== 0) return null
    return found.stdout.split(/\r?\n/).map((l) => l.trim()).find((l) => /\.(exe|cmd|bat|com)$/i.test(l)) ?? null
  }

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
            SPACEPART_TERMINAL_ID: terminalId
          }
        }
      }
    }
    writeFileSync(file, JSON.stringify(config, null, 2))
    return file
  }

  // Para o OpenCode: as instruções (por arquivo) e o mesmo servidor MCP, no formato dele.
  // Ele soma este arquivo à configuração da pessoa, então modelo e permissões dela continuam valendo.
  const openCodeConfigFor = (terminalId: string, briefingFile: string, permission?: Record<string, unknown>): string => {
    const file = join(mcpDir, `${terminalId}.opencode.json`)
    const config = {
      $schema: 'https://opencode.ai/config.json',
      instructions: [briefingFile],
      // Avisa o estado (trabalhando, esperando você, terminou) e o ID da conversa
      plugin: [fileUrl(openCodePlugin)],
      // Bloqueios do papel (comandos, edição, internet, administrador)
      ...(permission ? { permission } : {}),
      mcp: {
        spacepart: {
          type: 'local',
          command: [process.execPath, cliScript('spacepart-mcp.cjs')],
          environment: {
            ELECTRON_RUN_AS_NODE: '1',
            SPACEPART_BUS: bus.pipePath,
            SPACEPART_TOKEN: bus.tokenFor(terminalId),
            SPACEPART_TERMINAL_ID: terminalId
          },
          enabled: true
        }
      }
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
  const claudeSettingsFor = (terminalId: string): string | undefined => {
    const prefs = getPrefs()
    const meter = prefs.claudeLimitMeter && !hasOwnStatusLine()
    const file = join(mcpDir, `${terminalId}.guard.json`)
    const hooks = claudeSignalHooks(signalCmd) as Record<string, unknown[]>
    if (prefs.securityGuard) {
      hooks.PreToolUse = [
        {
          matcher: 'Bash|PowerShell',
          hooks: [{ type: 'command', command: 'cmd.exe', args: ['/d', '/c', join(binDir, 'spacepart.cmd'), 'guard'], timeout: 220 }]
        },
        ...hooks.PreToolUse
      ]
    }
    const settings = {
      hooks,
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
    agentInstructions: AGENT_INSTRUCTIONS,
    remoteInstructions: REMOTE_INSTRUCTIONS,
    mcpConfigFor,
    codexLaunchFor(id, executable, cwd, instructions, prompt, bypass, notify) {
      const mcp = JSON.parse(readFileSync(mcpConfigFor(id), 'utf8')).mcpServers.spacepart
      const taskFile = prompt ? join(briefingDir, id + '.task.md') : undefined
      if (taskFile) writeFileSync(taskFile, prompt!, 'utf8')
      const shellEnv = {
        SPACEPART_EXE: process.execPath, SPACEPART_CLI: cliScript('spacepart.cjs'),
        SPACEPART_BUS: bus.pipePath, SPACEPART_TOKEN: bus.tokenFor(id), SPACEPART_TERMINAL_ID: id,
        SPACEPART_AGENT_KIND: 'codex', [pathKey]: terminalPath
      }
      const config = { executable, cwd, instructionsFile: briefingFileFor(id, instructions), taskFile, mcp, shellEnv, bypass, notify }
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
    tokenFor: (id) => bus.tokenFor(id),
    openCodeConfigFor,
    briefingFileFor,
    claudeSessions,
    openCodeSessions,
    findExecutable,
    findRole,
    getPrefs,
    secondBrain: () => {
      const dir = getPrefs().secondBrainPath
      const info = inspectSecondBrain(dir)
      return info.exists ? { dir, entry: info.entry } : undefined
    },
    baseEnv: terminalBaseEnv(),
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
