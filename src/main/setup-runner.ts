import { spawn, type ChildProcess } from 'node:child_process'
import { SETUP_AGENTS, SETUP_TOOLS, type SetupItemId, type SetupRunEvent } from '@shared/ipc'
import { stopChildTree } from './stop-child'

// Instala ou atualiza um agente (ou o Node.js e o Git) fora do canvas: o comando roda aqui, sem
// terminal e sem workspace, e a saída vai para a janela de instalação da interface. A interface só
// diz qual item e o que fazer; o comando vem do catálogo (nada digitado chega a ser executado).
// Roda no PowerShell com -ExecutionPolicy Bypass só neste processo, e o npm pelo npm.cmd: o atalho
// npm.ps1 é bloqueado pela política padrão do Windows.

let current: { child: ChildProcess; runId: string } | undefined

function commandFor(id: SetupItemId, action: 'install' | 'update'): string | undefined {
  const item = [...SETUP_AGENTS, ...SETUP_TOOLS].find((i) => i.id === id)
  if (!item) return undefined
  if (action === 'update') return item.npmPackage ? `npm.cmd install -g ${item.npmPackage}@latest` : undefined
  if (!item.command) return undefined
  // npm → npm.cmd; winget sem perguntas (os termos aceitos aqui são os de sempre do winget)
  return item.command
    .replace(/^npm /, 'npm.cmd ')
    .replace(/^winget install (.*)$/, 'winget install $1 --accept-source-agreements --accept-package-agreements')
}

export function runSetup(
  id: SetupItemId,
  action: 'install' | 'update',
  env: Record<string, string>,
  emit: (ev: SetupRunEvent) => void
): { runId: string; command: string } | { error: string } {
  if (current) return { error: 'Já tem uma instalação em andamento. Espere ela terminar.' }
  const command = commandFor(id, action)
  if (!command) return { error: 'Nada para rodar neste item.' }
  const runId = `${id}-${Date.now()}`
  const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command], {
    env: { ...process.env, ...env, NO_COLOR: '1', npm_config_color: 'false' },
    windowsHide: true
  })
  current = { child, runId }
  const out = (data: Buffer): void => emit({ runId, text: data.toString('utf8') })
  child.stdout?.on('data', out)
  child.stderr?.on('data', out)
  child.on('error', (err) => {
    emit({ runId, text: `\n${err.message}\n` })
  })
  child.on('close', (code) => {
    if (current?.runId === runId) current = undefined
    emit({ runId, done: true, code: code ?? 1 })
  })
  return { runId, command }
}

export function cancelSetup(): void {
  stopChildTree(current?.child)
}

export const isSetupRunning = (): boolean => Boolean(current)
