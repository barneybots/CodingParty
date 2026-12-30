import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { QueueItem } from '@shared/work'

// O que a pessoa escreveu enquanto o agente trabalhava: vai um por vez, na ordem, quando ele fica
// livre. Fica no disco; o que sobrou de outra vez que o app abriu espera a pessoa mandar.

const LOOK_MS = 700
// Depois de mandar um, espera o agente mostrar que começou
const GAP_MS = 3500

export interface QueueDeps {
  free(id: string): boolean
  submit(id: string, text: string): Promise<void>
  changed(id: string, items: QueueItem[]): void
}

export class SendQueue {
  private items: Record<string, QueueItem[]> = {}
  private sent = new Map<string, number>()
  private timer?: ReturnType<typeof setInterval>

  constructor(private file: string, private deps: QueueDeps) {
    try {
      if (existsSync(file)) this.items = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      // arquivo ilegível: a fila recomeça vazia
    }
    for (const list of Object.values(this.items)) for (const item of list) item.held = true
    this.watch()
  }

  all(): Record<string, QueueItem[]> {
    return this.items
  }

  add(id: string, item: QueueItem): void {
    this.set(id, [...(this.items[id] ?? []), item])
  }

  set(id: string, items: QueueItem[]): void {
    if (items.length) this.items[id] = items
    else delete this.items[id]
    this.save()
    this.deps.changed(id, items)
    this.watch()
  }

  // Acabou o limite de uso: mandar agora só gastaria os pedidos
  hold(id: string): void {
    if (this.items[id]) this.set(id, this.items[id].map((item) => ({ ...item, held: true })))
  }

  stop(): void {
    clearInterval(this.timer)
  }

  // Começou a trabalhar: o próximo já pode ir assim que ele ficar livre
  started(id: string): void {
    this.sent.delete(id)
  }

  private watch(): void {
    const busy = Object.values(this.items).some((list) => list.some((item) => !item.held))
    if (busy) this.timer ??= setInterval(() => this.look(), LOOK_MS)
    else {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }

  private look(): void {
    for (const [id, list] of Object.entries(this.items)) {
      const [next, ...rest] = list
      if (!next || next.held || Date.now() - (this.sent.get(id) ?? 0) < GAP_MS || !this.deps.free(id)) continue
      // Sai da fila antes de ir: um erro no meio nunca manda duas vezes
      this.sent.set(id, Date.now())
      this.set(id, rest)
      void this.deps.submit(id, next.full ?? next.text).catch((err) => console.error('Falha ao mandar da fila:', err))
    }
  }

  private save(): void {
    try {
      writeFileSync(this.file, JSON.stringify(this.items), 'utf8')
    } catch (err) {
      console.error('Falha ao guardar a fila:', err)
    }
  }
}
