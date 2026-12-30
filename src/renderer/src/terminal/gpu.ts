import type { Terminal } from '@xterm/xterm'
import { WebglAddon } from '@xterm/addon-webgl'

// Desenho pela placa de vídeo. O Chromium só mantém 16 contextos por página e, passando disso,
// derruba o mais antigo sem avisar. Aqui só os terminais à vista têm um, até o limite; quem fica
// sem usa o desenho comum. Quem sai da vista só devolve o dele quando outro precisa.

const MAX_CONTEXTS = 8

interface Slot {
  term: Terminal
  shown: boolean
  // A placa de vídeo não aceitou: não insiste neste terminal
  failed: boolean
  addon?: WebglAddon
}

export interface Gpu {
  setShown(shown: boolean): void
  // Antes de term.dispose()
  dispose(): void
}

const slots = new Set<Slot>()

export function gpuFor(term: Terminal): Gpu {
  const slot: Slot = { term, shown: false, failed: false }
  slots.add(slot)
  return {
    setShown(shown) {
      slot.shown = shown
      if (shown) give(slot)
    },
    dispose() {
      slots.delete(slot)
      take(slot)
      for (const other of slots) give(other)
    }
  }
}

function give(slot: Slot): void {
  if (slot.addon || !slot.shown || slot.failed) return
  const using = [...slots].filter((other) => other.addon)
  if (using.length >= MAX_CONTEXTS) {
    const idle = using.find((other) => !other.shown)
    if (!idle) return
    take(idle)
  }
  const addon = new WebglAddon()
  try {
    addon.onContextLoss(() => take(slot))
    slot.term.loadAddon(addon)
    slot.addon = addon
  } catch {
    slot.failed = true
    addon.dispose()
  }
}

function take(slot: Slot): void {
  if (!slot.addon) return
  const canvases = [...(slot.term.element?.querySelectorAll('canvas') ?? [])]
  slot.addon.dispose()
  slot.addon = undefined
  // Sem isto o contexto só seria devolvido quando a memória fosse limpa. Só os canvas do addon
  // saíram da página
  for (const canvas of canvases) if (!canvas.isConnected) canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
}
