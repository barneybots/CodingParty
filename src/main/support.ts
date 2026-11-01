import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { app, shell } from 'electron'
import { CREATOR, SETUP_AGENTS, SETUP_TOOLS, type ComfyStatus, type SetupCheck } from '@shared/ipc'
import { logDir } from './log'

// Primeiros passos (o que está instalado), o relatório de problema e as licenças de terceiros.

export function setupCheck(findExecutable: (name: string) => string | null): SetupCheck {
  const installed: SetupCheck['installed'] = {}
  for (const item of [...SETUP_AGENTS, ...SETUP_TOOLS]) installed[item.id] = findExecutable(item.bin) !== null
  return { installed, winget: findExecutable('winget') !== null }
}

const tail = (file: string, lines: number): string => {
  if (!existsSync(file)) return '(não existe)'
  return readFileSync(file, 'utf8').split(/\r?\n/).slice(-lines).join('\n')
}

// Relatório para mandar a quem fez o app: versão, sistema, o que está instalado e o fim dos logs.
// Vai para a Área de Trabalho e a pasta abre com ele selecionado: a pessoa vê o que tem dentro
// antes de mandar (nada sai do computador sozinho).
export async function reportProblem(check: SetupCheck, comfy: ComfyStatus): Promise<string> {
  const gpu = spawnSync('powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_VideoController).Name -join ", "'], {
    windowsHide: true,
    encoding: 'utf8'
  }).stdout?.trim()
  const lines = [
    `Relatório do CodingParty · ${new Date().toLocaleString('pt-BR')}`,
    `Mande este arquivo para ${CREATOR.name} (${CREATOR.url}) contando o que aconteceu.`,
    '',
    `Versão: ${app.getVersion()}${process.env.PORTABLE_EXECUTABLE_DIR ? ' (portátil)' : ''}`,
    `Windows: ${os.release()} ${os.arch()} · ${Math.round(os.totalmem() / 1024 ** 3)} GB de memória`,
    `Placa de vídeo: ${gpu || '(não identificada)'}`,
    `Instalado: ${Object.entries(check.installed).map(([id, ok]) => `${id} ${ok ? 'sim' : 'não'}`).join(', ')} · winget ${check.winget ? 'sim' : 'não'}`,
    `ComfyUI: ${comfy.ok ? `no ar (${comfy.device ?? '?'}, ${comfy.checkpoints.length} modelos)` : `fora do ar (${comfy.error ?? 'sem resposta'})`}${comfy.install ? ` · instalado em ${comfy.install}` : ''}`,
    '',
    '----- spacepart.log (fim) -----',
    tail(join(logDir(), 'spacepart.log'), 300),
    '',
    '----- comfyui.log (fim) -----',
    tail(join(logDir(), 'comfyui.log'), 80)
  ]
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
  const file = join(app.getPath('desktop'), `CodingParty-relatorio-${stamp}.txt`)
  await writeFile(file, lines.join('\r\n'), 'utf8')
  shell.showItemInFolder(file)
  return file
}

// Avisos de licença das bibliotecas que vão junto com o app (gerado por scripts/licencas.mjs)
export function openLicenses(): void {
  const file = app.isPackaged
    ? join(process.resourcesPath, 'LICENCAS-TERCEIROS.txt')
    : join(app.getAppPath(), 'resources', 'LICENCAS-TERCEIROS.txt')
  if (existsSync(file)) void shell.openPath(file)
}
