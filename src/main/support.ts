import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { app, shell } from 'electron'
import { CREATOR, SETUP_AGENTS, SETUP_TOOLS, type ComfyStatus, type SetupCheck } from '@shared/ipc'
import { localeOf, t } from '@shared/i18n'
import { logDir } from './log'

// Primeiros passos (o que está instalado), o relatório de problema e as licenças de terceiros.

export function setupCheck(findExecutable: (name: string) => string | null): SetupCheck {
  const installed: SetupCheck['installed'] = {}
  for (const item of [...SETUP_AGENTS, ...SETUP_TOOLS]) installed[item.id] = findExecutable(item.bin) !== null
  return { installed, winget: findExecutable('winget') !== null }
}

const tail = (file: string, lines: number): string => {
  if (!existsSync(file)) return t('main.report.missing')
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
  const yesNo = (ok: boolean): string => (ok ? t('main.report.yes') : t('main.report.no'))
  const lines = [
    t('main.report.title', { date: new Date().toLocaleString(localeOf()) }),
    t('main.report.sendTo', { name: CREATOR.name, url: CREATOR.url }),
    '',
    t('main.report.version', { version: app.getVersion() }) + (process.env.PORTABLE_EXECUTABLE_DIR ? t('main.report.portable') : ''),
    t('main.report.windows', { release: os.release(), arch: os.arch(), gb: Math.round(os.totalmem() / 1024 ** 3) }),
    t('main.report.gpu', { gpu: gpu || t('main.report.gpuUnknown') }),
    t('main.report.installed', {
      list: Object.entries(check.installed).map(([id, ok]) => `${id} ${yesNo(Boolean(ok))}`).join(', '),
      winget: yesNo(check.winget)
    }),
    `ComfyUI: ${comfy.ok
      ? t('main.report.comfyUp', { device: comfy.device ?? '?', n: comfy.checkpoints.length })
      : t('main.report.comfyDown', { error: comfy.error ?? t('main.report.noResponse') })}${comfy.install ? t('main.report.comfyInstall', { path: comfy.install }) : ''}`,
    '',
    t('main.report.logEnd', { file: 'spacepart.log' }),
    tail(join(logDir(), 'spacepart.log'), 300),
    '',
    t('main.report.logEnd', { file: 'comfyui.log' }),
    tail(join(logDir(), 'comfyui.log'), 80)
  ]
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
  const file = join(app.getPath('desktop'), `${t('main.report.fileName')}-${stamp}.txt`)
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
