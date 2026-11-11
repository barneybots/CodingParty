import crypto from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { app } from 'electron'
import type { ComfyStatus, GeneratorEvent, GeneratorRun } from '@shared/ipc'
import { cancelPrompt, ComfyError, download, queuePrompt, textToImage, waitForImages } from './comfy'

// Fila dos geradores de imagem do canvas. Cada nó Gerador tem a sua: os pedidos (da pessoa ou
// de agentes) rodam um de cada vez no ComfyUI, e as imagens vão para Imagens\CodingParty.

const JOB_TIMEOUT_MS = 20 * 60 * 1000

export interface GeneratorResult {
  images?: string[]
  error?: string
}

interface Job {
  run: GeneratorRun
  onDone?: (r: GeneratorResult) => void
}

interface NodeQueue {
  jobs: Job[]
  running: boolean
  // Pedido no ComfyUI e como pará-lo
  promptId?: string
  abort?: AbortController
}

// Num perfil alternativo (testes), as imagens ficam dentro dele, longe da pasta Imagens de verdade
export function imagesFolder(): string {
  return process.env.SPACEPART_PROFILE_DIR ? join(app.getPath('userData'), 'imagens') : join(app.getPath('pictures'), 'CodingParty')
}

// Nome de arquivo a partir do título do nó: "Capa do app" → capa-do-app
function slug(title: string): string {
  return (
    title
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'imagem'
  )
}

export class GeneratorManager {
  private queues = new Map<string, NodeQueue>()
  private readonly clientId = crypto.randomUUID()

  constructor(
    private update: (e: GeneratorEvent) => void,
    private comfyUrl: () => string,
    private ensureComfy: () => Promise<ComfyStatus>,
    // Modelos (checkpoints) disponíveis, sem precisar ligar o ComfyUI
    readonly models: () => Promise<string[]>
  ) {}

  // Põe o pedido na fila do nó; devolve quantos pedidos há na frente dele
  run(run: GeneratorRun, onDone?: (r: GeneratorResult) => void): number {
    const q = this.queues.get(run.nodeId) ?? { jobs: [], running: false }
    this.queues.set(run.nodeId, q)
    const ahead = q.jobs.length + (q.running ? 1 : 0)
    q.jobs.push({ run, onDone })
    this.emit(run, 'queued', { prompt: run.by ? run.settings.prompt : undefined, by: run.by, byId: run.byId })
    void this.next(run.nodeId)
    return ahead
  }

  // Esvazia a fila do nó e para o que estiver rodando
  cancel(nodeId: string): void {
    const q = this.queues.get(nodeId)
    if (!q) return
    for (const job of q.jobs.splice(0)) job.onDone?.({ error: 'a geração foi cancelada.' })
    if (q.promptId) void cancelPrompt(this.comfyUrl(), q.promptId)
    q.abort?.abort()
  }

  isBusy(): boolean {
    return this.queues.size > 0
  }

  stop(): void {
    for (const q of this.queues.values()) {
      q.jobs.length = 0
      q.abort?.abort()
    }
  }

  private pending(nodeId: string): number {
    const q = this.queues.get(nodeId)
    return q ? q.jobs.length + (q.running ? 1 : 0) : 0
  }

  private emit(run: GeneratorRun, state: GeneratorEvent['state'], extra: Partial<GeneratorEvent> = {}): void {
    this.update({ workspaceId: run.workspaceId, nodeId: run.nodeId, state, pending: this.pending(run.nodeId), ...extra })
  }

  private async next(nodeId: string): Promise<void> {
    const q = this.queues.get(nodeId)
    if (!q || q.running) return
    const job = q.jobs.shift()
    if (!job) {
      this.queues.delete(nodeId)
      return
    }
    q.running = true
    q.abort = new AbortController()
    const timer = setTimeout(() => q.abort?.abort(), JOB_TIMEOUT_MS)
    this.emit(job.run, 'running', { startedAt: Date.now(), by: job.run.by, byId: job.run.byId })
    let result: GeneratorResult
    let canceled = false
    try {
      result = { images: await this.generate(job.run, q) }
    } catch (err) {
      canceled = q.abort.signal.aborted
      result = { error: canceled ? 'a geração foi cancelada (ou passou de 20 minutos).' : (err as Error).message }
    } finally {
      clearTimeout(timer)
      q.running = false
      q.promptId = undefined
      q.abort = undefined
    }
    if (result.images) this.emit(job.run, 'done', { images: result.images })
    else this.emit(job.run, canceled ? 'canceled' : 'error', { error: result.error })
    job.onDone?.(result)
    void this.next(nodeId)
  }

  private async generate(run: GeneratorRun, q: NodeQueue): Promise<string[]> {
    const url = this.comfyUrl()
    const s = run.settings
    if (!s.prompt.trim()) throw new ComfyError('escreva o que a imagem deve mostrar (o prompt está vazio).')
    // Liga o ComfyUI se ele estiver desligado (e der para ligar)
    const status = await this.ensureComfy()
    if (q.abort?.signal.aborted) throw new ComfyError('cancelado')
    if (!status.ok) throw new ComfyError(status.error ?? 'o ComfyUI não respondeu.')
    let checkpoint = s.checkpoint
    if (!checkpoint) {
      checkpoint = status.checkpoints[0] ?? ''
      if (!checkpoint) {
        throw new ComfyError('o ComfyUI não tem nenhum modelo. Coloque um arquivo .safetensors na pasta ComfyUI/models/checkpoints e reinicie o ComfyUI.')
      }
    }
    // Semente aleatória: até 2^48, para caber com folga num número do JavaScript
    const seed = s.seed >= 0 ? s.seed : Math.floor(Math.random() * 2 ** 48)
    q.promptId = await queuePrompt(url, textToImage(s, checkpoint, seed), this.clientId)
    // Cancelado enquanto o pedido ia para a fila: tira de lá também
    if (q.abort!.signal.aborted) {
      await cancelPrompt(url, q.promptId)
      throw new ComfyError('cancelado')
    }
    const images = await waitForImages(url, q.promptId, q.abort!.signal)

    const folder = imagesFolder()
    await mkdir(folder, { recursive: true })
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    const saved: string[] = []
    for (const [i, image] of images.entries()) {
      const ext = extname(image.filename).toLowerCase() || '.png'
      const file = join(folder, `${slug(run.title)}-${stamp}-${seed}${images.length > 1 ? `-${i + 1}` : ''}${ext}`)
      await writeFile(file, await download(url, image))
      saved.push(file)
    }
    return saved
  }
}
