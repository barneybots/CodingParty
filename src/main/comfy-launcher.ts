import { spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import type { ComfyStatus } from '@shared/ipc'
import { t } from '@shared/i18n'
import { baseUrl, comfyStatus } from './comfy'
import { logDir, writeLog } from './log'
import { stopChildTree } from './stop-child'

// Liga o ComfyUI sozinho quando um gerador precisa dele, para ninguém ter que abrir nada.
// Usa a versão portátil para Windows (python_embeded + ComfyUI\main.py): a pasta das
// Configurações ou, sem ela, uma das pastas de costume. O ComfyUI que o CodingParty ligou é
// desligado junto com o app (e libera a memória da placa de vídeo).

const START_TIMEOUT_MS = 3 * 60 * 1000
const POLL_MS = 1500
const LOG_TAIL = 30
// Depois de o ComfyUI cair, só liga sozinho de novo passado esse tempo (ou ao gerar)
const RETRY_AFTER_MS = 60_000

// crashed: o ComfyUI que o CodingParty ligou fechou sozinho (a mensagem em error explica). A interface
// usa isto em vez de procurar um trecho do texto, que muda com o idioma.
export type LauncherStatus = ComfyStatus & { crashed?: boolean }

// Onde o próprio CodingParty instala o ComfyUI (dados locais: não vão no perfil itinerante do
// Windows, são gigabytes)
export function defaultComfyParent(): string {
  return join(process.env.LOCALAPPDATA ?? join(os.homedir(), 'AppData', 'Local'), 'SpacePart')
}

// Pastas onde a versão portátil costuma ficar (a do CodingParty primeiro)
function usualPlaces(): string[] {
  const home = os.homedir()
  const names = ['ComfyUI_windows_portable', 'ComfyUI']
  const roots = [defaultComfyParent(), 'D:\\', 'C:\\', home, join(home, 'Desktop'), join(home, 'Downloads'), app.getPath('userData')]
  return roots.flatMap((root) => names.map((name) => join(root, name)))
}

// Instalação feita pelo CodingParty num computador sem placa compatível: roda no processador
function needsCpu(dir: string): boolean {
  try {
    return JSON.parse(readFileSync(join(dir, 'spacepart.json'), 'utf8')).gpu === 'cpu'
  } catch {
    return false
  }
}

const isPortable = (dir: string): boolean =>
  Boolean(dir) && existsSync(join(dir, 'python_embeded', 'python.exe')) && existsSync(join(dir, 'ComfyUI', 'main.py'))

export function findComfyInstall(configured: string): string | undefined {
  if (configured) return isPortable(configured) ? configured : undefined
  return usualPlaces().find(isPortable)
}

// Só dá para ligar um ComfyUI neste computador
function localPort(url: string): number | undefined {
  try {
    const u = new URL(baseUrl(url))
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return undefined
    return Number(u.port || (u.protocol === 'https:' ? 443 : 80))
  } catch {
    return undefined
  }
}

export interface LauncherPrefs {
  comfyUrl: string
  comfyPath: string
  comfyAutoStart: boolean
}

export class ComfyLauncher {
  private stopped = false
  private child?: ChildProcess
  private starting?: Promise<LauncherStatus>
  private tail: string[] = []
  // Erro do último ComfyUI que o CodingParty ligou e que caiu
  private lastFailure?: { at: number; code: number | null; last: string }

  constructor(private prefs: () => LauncherPrefs) {}

  // Estado do ComfyUI; se estiver desligado e der para ligar (e start não for false), começa a
  // ligar sem esperar. Primeiros passos e a janela de instalar só olham: não ligam nada.
  async status(url = this.prefs().comfyUrl, start = true): Promise<LauncherStatus> {
    const status = await comfyStatus(url)
    const extra = { managed: Boolean(this.child), install: findComfyInstall(this.prefs().comfyPath) }
    const failure = this.lastFailure
    if (!status.ok && failure && Date.now() - failure.at < RETRY_AFTER_MS) return { ...status, ...extra, error: this.failureMessage(failure), crashed: true }
    if (status.ok || !start || !this.canStart(url)) return { ...status, ...extra }
    void this.ensure(url)
    return { ...status, ...extra, starting: true }
  }

  // Garante o ComfyUI no ar: liga se preciso e espera ele responder
  async ensure(url = this.prefs().comfyUrl): Promise<LauncherStatus> {
    const status = await comfyStatus(url)
    if (status.ok || !this.canStart(url)) return status
    this.starting ??= this.start(url).finally(() => (this.starting = undefined))
    return this.starting
  }

  // Modelos da pasta models\checkpoints da instalação (uma subpasta de profundidade, no formato
  // que o ComfyUI usa: "sub\arquivo"). Sem instalação aqui, pergunta ao ComfyUI do endereço.
  async checkpoints(): Promise<string[]> {
    const dir = findComfyInstall(this.prefs().comfyPath)
    if (!dir) return (await comfyStatus(this.prefs().comfyUrl)).checkpoints
    const root = join(dir, 'ComfyUI', 'models', 'checkpoints')
    const isModel = (name: string): boolean => /\.(safetensors|ckpt|pt|pth|sft)$/i.test(name)
    try {
      const entries = await readdir(root, { withFileTypes: true })
      const nested = await Promise.all(
        entries
          .filter((e) => e.isDirectory())
          .map(async (d) => (await readdir(join(root, d.name)).catch(() => [])).filter(isModel).map((f) => `${d.name}\\${f}`))
      )
      return [...entries.filter((e) => e.isFile() && isModel(e.name)).map((e) => e.name), ...nested.flat()].sort((a, b) =>
        a.localeCompare(b)
      )
    } catch {
      return []
    }
  }

  stop(): void {
    this.stopped = true
    const child = this.child
    this.child = undefined
    // O main.py abre outros processos: derruba a árvore inteira
    stopChildTree(child)
  }

  private canStart(url: string): boolean {
    const p = this.prefs()
    return !this.stopped && p.comfyAutoStart && localPort(url) !== undefined && findComfyInstall(p.comfyPath) !== undefined
  }

  private failureMessage(failure: { code: number | null; last: string }): string {
    return t('backend.comfy.crashed', { code: String(failure.code), lines: failure.last || t('backend.comfy.noLines') })
  }

  private async start(url: string): Promise<LauncherStatus> {
    const dir = findComfyInstall(this.prefs().comfyPath)!
    const port = localPort(url)!
    if (!this.child) {
      mkdirSync(logDir(), { recursive: true })
      const log = createWriteStream(join(logDir(), 'comfyui.log'), { flags: 'w' })
      this.tail = []
      this.lastFailure = undefined
      // O mesmo que o run_nvidia_gpu.bat faz, sem abrir o navegador nem uma janela de console
      const child = spawn(
        join(dir, 'python_embeded', 'python.exe'),
        [
          '-s',
          join('ComfyUI', 'main.py'),
          '--windows-standalone-build',
          '--listen',
          '127.0.0.1',
          '--port',
          String(port),
          '--disable-auto-launch',
          ...(needsCpu(dir) ? ['--cpu'] : [])
        ],
        { cwd: dir, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }
      )
      const collect = (chunk: Buffer): void => {
        log.write(chunk)
        this.tail.push(...chunk.toString('utf8').split(/\r?\n/).filter((l) => l.trim()))
        this.tail = this.tail.slice(-LOG_TAIL)
      }
      child.stdout?.on('data', collect)
      child.stderr?.on('data', collect)
      child.on('exit', (code) => {
        log.end()
        if (this.child !== child) return
        this.child = undefined
        const last = this.tail.slice(-3).join(' · ')
        this.lastFailure = { at: Date.now(), code, last }
        writeLog('AVISO', 'ComfyUI fechou:', code, last)
      })
      child.on('error', (err) => writeLog('AVISO', 'Não deu para ligar o ComfyUI:', err.message))
      this.child = child
      writeLog('INFO', `Ligando o ComfyUI de ${dir} na porta ${port}`)
    }

    const end = Date.now() + START_TIMEOUT_MS
    for (;;) {
      const status = await comfyStatus(url)
      if (status.ok) return { ...status, managed: true, install: dir }
      if (!this.child) {
        const failure = this.lastFailure
        return failure ? { ...status, error: this.failureMessage(failure), crashed: true, install: dir } : { ...status, install: dir }
      }
      if (Date.now() > end) return { ...status, error: t('backend.comfy.startTimeout'), install: dir }
      await new Promise((r) => setTimeout(r, POLL_MS))
    }
  }
}
