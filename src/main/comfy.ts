import { DEFAULT_PREFS, type ComfyStatus, type GeneratorSettings } from '@shared/ipc'
import { t } from '@shared/i18n'

// Cliente do ComfyUI, o servidor local de geração de imagens (padrão http://127.0.0.1:8188).
// O CodingParty só fala com ele pela API HTTP: monta a receita de texto para imagem, põe na fila,
// espera terminar e baixa as imagens. Nenhum código do ComfyUI roda dentro do app.

const STATUS_TIMEOUT_MS = 4000
const REQUEST_TIMEOUT_MS = 15_000
const POLL_MS = 1000

export class ComfyError extends Error {}

export interface ComfyImage {
  filename: string
  subfolder: string
  type: string
}

export function baseUrl(url: string): string {
  const clean = (url || DEFAULT_PREFS.comfyUrl).trim().replace(/\/+$/, '')
  return /^https?:\/\//i.test(clean) ? clean : `http://${clean}`
}

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new ComfyError(t('backend.comfy.canceled')))
    })
  })

async function call(url: string, path: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs)
  try {
    return await fetch(`${baseUrl(url)}${path}`, { ...init, signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout })
  } catch (err) {
    if (init.signal?.aborted) throw new ComfyError(t('backend.comfy.canceled'))
    throw new ComfyError(t('backend.comfy.noResponseAt', { url: baseUrl(url), detail: (err as Error).message }))
  }
}

async function json<T>(url: string, path: string, init?: RequestInit, timeoutMs?: number): Promise<T> {
  const res = await call(url, path, init, timeoutMs)
  const body = await res.text()
  let data: unknown
  try {
    data = JSON.parse(body)
  } catch {
    throw new ComfyError(t('backend.comfy.oddResponse', { path, status: res.status }))
  }
  if (!res.ok) throw new ComfyError(describeError(data) ?? t('backend.comfy.refused', { status: res.status }))
  return data as T
}

// Erros da fila vêm como { error: { message, details }, node_errors: { id: { errors: [...] } } }
function describeError(data: unknown): string | undefined {
  const d = data as { error?: { message?: string; details?: string }; node_errors?: Record<string, { errors?: { message?: string; details?: string }[] }> }
  if (!d?.error) return undefined
  const details = Object.values(d.node_errors ?? {})
    .flatMap((n) => n.errors ?? [])
    .map((e) => [e.message, e.details].filter(Boolean).join(': '))
  return [d.error.message, ...details].filter(Boolean).join(' · ')
}

// Lista de opções de uma entrada do object_info: formato antigo [[...opções], {...}] ou o
// novo ["COMBO", { options: [...] }]
function comboOptions(spec: unknown): string[] {
  if (!Array.isArray(spec)) return []
  if (Array.isArray(spec[0])) return spec[0].map(String)
  const options = (spec[1] as { options?: unknown })?.options
  return Array.isArray(options) ? options.map(String) : []
}

export async function comfyStatus(url: string): Promise<ComfyStatus> {
  const base = baseUrl(url)
  try {
    const stats = await json<{ devices?: { name?: string; vram_total?: number }[] }>(url, '/system_stats', {}, STATUS_TIMEOUT_MS)
    const info = await json<Record<string, { input?: { required?: { ckpt_name?: unknown } } }>>(
      url,
      '/object_info/CheckpointLoaderSimple',
      {},
      STATUS_TIMEOUT_MS
    )
    const device = stats.devices?.[0]
    return {
      ok: true,
      url: base,
      checkpoints: comboOptions(info.CheckpointLoaderSimple?.input?.required?.ckpt_name),
      // "cuda:0 NVIDIA GeForce GTX 1660 Ti : cudaMallocAsync" → só o nome da placa
      device: device?.name?.replace(/^\S+:\d+\s+/, '').replace(/\s*:\s*\S+$/, ''),
      vramMB: device?.vram_total ? Math.round(device.vram_total / 1024 / 1024) : undefined
    }
  } catch (err) {
    return { ok: false, url: base, checkpoints: [], error: (err as Error).message }
  }
}

// Receita de texto para imagem (formato de API do ComfyUI): modelo → textos → amostrador → imagem.
// Clip skip 2 (a penúltima camada do CLIP), o recomendado para modelos anime e indiferente para os outros.
export function textToImage(s: GeneratorSettings, checkpoint: string, seed: number): Record<string, unknown> {
  return {
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } },
    '10': { class_type: 'CLIPSetLastLayer', inputs: { stop_at_clip_layer: -2, clip: ['4', 1] } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: s.width, height: s.height, batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: s.prompt, clip: ['10', 0] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: s.negative, clip: ['10', 0] } },
    '3': {
      class_type: 'KSampler',
      inputs: {
        seed,
        steps: s.steps,
        cfg: s.cfg,
        sampler_name: 'dpmpp_2m',
        scheduler: 'karras',
        denoise: 1,
        model: ['4', 0],
        positive: ['6', 0],
        negative: ['7', 0],
        latent_image: ['5', 0]
      }
    },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'CodingParty', images: ['8', 0] } }
  }
}

export async function queuePrompt(url: string, workflow: Record<string, unknown>, clientId: string): Promise<string> {
  const res = await json<{ prompt_id?: string }>(url, '/prompt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: clientId })
  })
  if (!res.prompt_id) throw new ComfyError(t('backend.comfy.noPromptId'))
  return res.prompt_id
}

interface HistoryEntry {
  outputs?: Record<string, { images?: ComfyImage[] }>
  status?: { status_str?: string; completed?: boolean; messages?: [string, { exception_message?: string }][] }
}

// Espera o pedido sair do histórico do ComfyUI e devolve as imagens salvas por ele
export async function waitForImages(url: string, promptId: string, signal: AbortSignal): Promise<ComfyImage[]> {
  for (;;) {
    const history = await json<Record<string, HistoryEntry>>(url, `/history/${encodeURIComponent(promptId)}`, { signal })
    const entry = history[promptId]
    if (entry?.status?.status_str === 'error') {
      const reason = entry.status.messages?.find(([kind]) => kind === 'execution_error')?.[1]?.exception_message
      throw new ComfyError(reason ? t('backend.comfy.generateFailedReason', { reason: reason.trim() }) : t('backend.comfy.generateFailed'))
    }
    if (entry?.outputs && (entry.status?.completed ?? true)) {
      const images = Object.values(entry.outputs).flatMap((o) => o.images ?? []).filter((i) => i.type === 'output')
      if (images.length === 0) throw new ComfyError(t('backend.comfy.noImages'))
      return images
    }
    await sleep(POLL_MS, signal)
  }
}

export async function download(url: string, image: ComfyImage): Promise<Buffer> {
  const query = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder, type: image.type })
  const res = await call(url, `/view?${query}`)
  if (!res.ok) throw new ComfyError(t('backend.comfy.downloadFailed', { file: image.filename, status: res.status }))
  return Buffer.from(await res.arrayBuffer())
}

// Tira o pedido da fila; se já estiver rodando, interrompe
export async function cancelPrompt(url: string, promptId: string): Promise<void> {
  const queue = await json<{ queue_running?: unknown[][] }>(url, '/queue').catch(() => ({ queue_running: [] }))
  const running = (queue.queue_running ?? []).some((item) => item[1] === promptId)
  const post = (path: string, body: unknown): Promise<unknown> =>
    call(url, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined)
  if (running) await post('/interrupt', {})
  else await post('/queue', { delete: [promptId] })
}
