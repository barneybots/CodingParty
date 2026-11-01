import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream } from 'node:stream/web'
import { path7za } from '7zip-bin'
import {
  COMFY_DOWNLOAD_GB,
  COMFY_INSTALLED_GB,
  IMAGE_MODELS,
  type ImageSetupChoice,
  type ImageSetupProgress
} from '@shared/ipc'
import { defaultComfyParent, findComfyInstall } from './comfy-launcher'
import { writeLog } from './log'

// Instala a geração de imagens no computador de quem usa o app: o ComfyUI portátil (a versão
// certa para a placa de vídeo) e os modelos escolhidos, baixados das páginas oficiais. A escolha
// vem do instalador do CodingParty (registro do Windows, lida e apagada no primeiro início) ou da
// janela "Geração de imagens" do app.

const COMFY_RELEASES = 'https://api.github.com/repos/Comfy-Org/ComfyUI/releases/latest'
// Chave com o nome antigo do app (o instalador continua gravando nela)
const REG_KEY = 'HKCU\\Software\\SpacePart'

// Dentro do app empacotado, o 7za fica fora do .asar (asarUnpack)
const sevenZip = (): string => path7za.replace('app.asar', 'app.asar.unpacked')

type Gpu = 'nvidia' | 'amd' | 'intel' | 'cpu'

function detectGpu(): Gpu {
  const out = spawnSync('powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_VideoController).Name -join "|"'], {
    windowsHide: true,
    encoding: 'utf8'
  }).stdout
  if (/nvidia/i.test(out)) return 'nvidia'
  if (/radeon|\bamd\b/i.test(out)) return 'amd'
  // Só as Intel Arc rodam o ComfyUI; as integradas (UHD, Iris) vão pelo processador
  if (/intel.*\barc\b/i.test(out)) return 'intel'
  return 'cpu'
}

// Pacote do ComfyUI para a placa: sem placa compatível, o da NVIDIA rodando no processador
const assetFor = (gpu: Gpu): string => `ComfyUI_windows_portable_${gpu === 'cpu' ? 'nvidia' : gpu}.7z`

// Escolha feita no instalador do CodingParty; apaga depois de ler (vale só uma vez)
export function takePendingChoice(): ImageSetupChoice | null {
  const out = spawnSync('reg', ['query', REG_KEY], { windowsHide: true, encoding: 'utf8' }).stdout ?? ''
  const value = (name: string): boolean => new RegExp(`^\\s+${name}\\s+REG_SZ\\s+1\\s*$`, 'mi').test(out)
  if (!/Imagens/i.test(out)) return null
  const choice = { anime: value('ImagensAnime'), realista: value('ImagensRealista') }
  for (const name of ['ImagensAnime', 'ImagensRealista']) spawnSync('reg', ['delete', REG_KEY, '/v', name, '/f'], { windowsHide: true })
  return choice.anime || choice.realista ? choice : null
}

const freeGB = (dir: string): number => {
  try {
    let probe = dir
    while (!existsSync(probe) && dirname(probe) !== probe) probe = dirname(probe)
    const s = statfsSync(probe)
    return (s.bavail * s.bsize) / 1024 ** 3
  } catch {
    return Infinity
  }
}

export class ComfySetup {
  private abort?: AbortController
  running = false

  constructor(
    private emit: (p: ImageSetupProgress) => void,
    private comfyPath: () => string
  ) {}

  cancel(): void {
    this.abort?.abort()
  }

  async run(choice: ImageSetupChoice): Promise<void> {
    if (this.running) return
    this.running = true
    this.abort = new AbortController()
    const signal = this.abort.signal
    const models = IMAGE_MODELS.filter((m) => choice[m.id])
    let install = findComfyInstall(this.comfyPath())
    const steps = (install ? 0 : 2) + models.length
    let step = 0
    const say = (label: string, percent?: number): void => this.emit({ state: 'running', label, percent, step, steps })
    try {
      const parent = install ? dirname(install) : defaultComfyParent()
      const missing = models.filter((m) => !install || !existsSync(join(install, 'ComfyUI', 'models', 'checkpoints', m.file)))
      const needGB = (install ? 0 : COMFY_DOWNLOAD_GB + COMFY_INSTALLED_GB) + missing.reduce((sum, m) => sum + m.sizeGB, 0)
      if (freeGB(parent) < needGB + 1) {
        throw new Error(`falta espaço: precisa de uns ${Math.ceil(needGB + 1)} GB livres em ${parent.slice(0, 3)} e há ${freeGB(parent).toFixed(1)} GB.`)
      }

      if (!install) {
        step = 1
        const gpu = detectGpu()
        say('Procurando a versão do ComfyUI…')
        const release = (await (await fetch(COMFY_RELEASES, { signal })).json()) as { assets?: { name: string; browser_download_url: string }[] }
        const asset = release.assets?.find((a) => a.name === assetFor(gpu))
        if (!asset) throw new Error(`não achei o pacote ${assetFor(gpu)} na última versão do ComfyUI.`)
        mkdirSync(parent, { recursive: true })
        const archive = join(parent, asset.name)
        await download(asset.browser_download_url, archive, signal, (pct) => say(`Baixando o ComfyUI (${gpu === 'cpu' ? 'sem placa de vídeo compatível: vai usar o processador' : gpu.toUpperCase()})…`, pct))
        step = 2
        // Extrai numa pasta à parte e só depois põe no lugar: meio extraído, o app não pode
        // achar que o ComfyUI já está instalado e tentar ligá-lo
        const staging = join(parent, '.extraindo')
        rmSync(staging, { recursive: true, force: true })
        await extract(archive, staging, signal, (pct) => say('Extraindo o ComfyUI…', pct))
        install = join(parent, 'ComfyUI_windows_portable')
        renameSync(join(staging, 'ComfyUI_windows_portable'), install)
        rmSync(staging, { recursive: true, force: true })
        rmSync(archive, { force: true })
        if (!findComfyInstall(install)) throw new Error('o pacote do ComfyUI veio diferente do esperado (sem python_embeded).')
        // Sem placa compatível: o app liga o ComfyUI com --cpu (ver comfy-launcher)
        writeFileSync(join(install, 'spacepart.json'), JSON.stringify({ gpu }, null, 2))
      }

      const checkpoints = join(install, 'ComfyUI', 'models', 'checkpoints')
      mkdirSync(checkpoints, { recursive: true })
      for (const m of models) {
        step++
        const file = join(checkpoints, m.file)
        if (existsSync(file)) continue
        await download(m.url, file, signal, (pct) => say(`Baixando o modelo ${m.label}…`, pct))
      }
      this.emit({ state: 'done', label: 'Pronto: a geração de imagens está instalada.', step: steps, steps })
      writeLog('INFO', `Geração de imagens instalada em ${install} (${models.map((m) => m.id).join(', ') || 'sem modelos novos'})`)
    } catch (err) {
      const canceled = signal.aborted
      this.emit({
        state: canceled ? 'canceled' : 'error',
        label: canceled ? 'Instalação cancelada. O que já baixou fica guardado para a próxima vez.' : 'A instalação parou.',
        error: canceled ? undefined : (err as Error).message,
        step,
        steps
      })
      if (!canceled) writeLog('AVISO', 'Falha ao instalar a geração de imagens:', (err as Error).message)
    } finally {
      this.running = false
      this.abort = undefined
    }
  }
}

// Baixa para <arquivo>.part e renomeia no fim; um .part que sobrou continua de onde parou
async function download(url: string, file: string, signal: AbortSignal, progress: (percent: number) => void): Promise<void> {
  const part = `${file}.part`
  const already = existsSync(part) ? statSync(part).size : 0
  const res = await fetch(url, { signal, headers: already ? { Range: `bytes=${already}-` } : {} })
  if (!res.ok || !res.body) throw new Error(`o download falhou (HTTP ${res.status}): ${url}`)
  const resumed = res.status === 206
  const total = Number(res.headers.get('content-length') ?? 0) + (resumed ? already : 0)
  let done = resumed ? already : 0
  let lastPct = -1
  const body = Readable.fromWeb(res.body as ReadableStream<Uint8Array>)
  body.on('data', (chunk: Buffer) => {
    done += chunk.length
    const pct = total ? Math.floor((done / total) * 100) : 0
    if (pct !== lastPct) {
      lastPct = pct
      progress(pct)
    }
  })
  await pipeline(body, createWriteStream(part, { flags: resumed ? 'a' : 'w' }), { signal })
  renameSync(part, file)
}

// Extrai o .7z com o 7-Zip que vem com o app, lendo a porcentagem que ele imprime
function extract(archive: string, into: string, signal: AbortSignal, progress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(sevenZip(), ['x', archive, `-o${into}`, '-y', '-bsp1', '-bso0'], { windowsHide: true, signal })
    child.stdout.on('data', (chunk: Buffer) => {
      const m = /(\d+)%/.exec(chunk.toString())
      if (m) progress(Number(m[1]))
    })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`o 7-Zip parou com o código ${code} ao extrair o ComfyUI.`))))
  })
}
