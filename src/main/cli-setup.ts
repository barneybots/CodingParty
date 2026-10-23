import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { AgentBus } from './bus'
import type { SpawnContext } from './pty-manager'

// Instala o comando `spacepart` para os terminais do app:
// - spacepart.cmd para PowerShell/cmd
// - spacepart (script sh) para Git Bash, que é o shell que o Claude Code usa no Windows
// Os dois rodam a CLI com o próprio executável do app em modo Node (ELECTRON_RUN_AS_NODE),
// então o usuário não precisa ter Node instalado.

const CMD_SHIM = [
  '@echo off',
  'setlocal',
  'set ELECTRON_RUN_AS_NODE=1',
  '"%SPACEPART_EXE%" "%SPACEPART_CLI%" %*',
  ''
].join('\r\n')

const SH_SHIM = ['#!/bin/sh', 'ELECTRON_RUN_AS_NODE=1 exec "$SPACEPART_EXE" "$SPACEPART_CLI" "$@"', ''].join('\n')

// Uma linha só e sem aspas duplas: o texto vira argumento de linha de comando, e o
// PowerShell 5.1 e os atalhos .cmd (claude instalado via npm) quebram argumentos com
// quebras de linha ou aspas duplas internas.
const AGENT_INSTRUCTIONS = [
  'Você está rodando dentro do SpacePart, um canvas onde vários agentes de IA trabalham juntos, cada um no seu terminal.',
  'Agentes ligados a você no canvas podem trocar mensagens com você.',
  'Se você tiver as ferramentas MCP spacepart_*, prefira usá-las; senão, use o comando spacepart no terminal:',
  'spacepart whoami (seu nome no canvas);',
  'spacepart list (terminais e notas ligados a você);',
  "spacepart send NOME 'mensagem' (envia uma mensagem para outro agente ligado a você);",
  'spacepart notes (lê as notas ligadas a você);',
  "spacepart note 'texto' (registra progresso ou decisões na nota ligada a você).",
  'Mensagens de outros agentes chegam como prompts que começam com [SpacePart] Mensagem de NOME.',
  'Quando terminar uma tarefa pedida por outro agente, responda a ele com spacepart send, de forma curta e objetiva.'
].join(' ')

function cliScript(name: string): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'cli', name)
    : join(app.getAppPath(), 'resources', 'cli', name)
}

export function setupCli(bus: AgentBus, findRole: SpawnContext['findRole']): SpawnContext {
  const userData = app.getPath('userData')
  const binDir = join(userData, 'bin')
  const mcpDir = join(userData, 'mcp')
  mkdirSync(binDir, { recursive: true })
  mkdirSync(mcpDir, { recursive: true })
  writeFileSync(join(binDir, 'spacepart.cmd'), CMD_SHIM)
  writeFileSync(join(binDir, 'spacepart'), SH_SHIM)

  // No Windows a variável costuma se chamar "Path"; reaproveita a chave existente
  // para não criar duas versões com maiúsculas diferentes.
  const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') ?? 'Path'
  const currentPath = process.env[pathKey] ?? ''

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
            SPACEPART_TOKEN: bus.token,
            SPACEPART_TERMINAL_ID: terminalId
          }
        }
      }
    }
    writeFileSync(file, JSON.stringify(config, null, 2))
    return file
  }

  return {
    agentInstructions: AGENT_INSTRUCTIONS,
    mcpConfigFor,
    findRole,
    env: {
      [pathKey]: `${binDir};${currentPath}`,
      SPACEPART_EXE: process.execPath,
      SPACEPART_CLI: cliScript('spacepart.cjs'),
      SPACEPART_BUS: bus.pipePath,
      SPACEPART_TOKEN: bus.token
    }
  }
}
