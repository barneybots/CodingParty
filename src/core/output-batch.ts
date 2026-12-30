// Junta os pedaços de saída dos terminais e entrega de uma vez. O primeiro pedaço depois de uma
// pausa sai na hora (a tecla digitada aparece sem atraso); numa enxurrada, sai um pacote por intervalo.

export interface Batched<K> {
  key: K
  data: string
  // A tela inteira, no lugar de tudo que veio antes (e não uma continuação)
  whole: boolean
}

export class OutputBatch<K> {
  private waiting = new Map<K, { parts: string[]; whole: boolean }>()
  private timer?: ReturnType<typeof setTimeout>
  private lastSent = 0

  constructor(
    private everyMs: number,
    private send: (items: Batched<K>[]) => void
  ) {}

  push(key: K, data: string): void {
    const item = this.waiting.get(key)
    if (item) item.parts.push(data)
    else this.waiting.set(key, { parts: [data], whole: false })
    this.schedule()
  }

  replace(key: K, data: string): void {
    this.waiting.set(key, { parts: [data], whole: true })
    this.schedule()
  }

  drop(key: K): void {
    this.waiting.delete(key)
  }

  flush(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    if (!this.waiting.size) return
    const items = [...this.waiting].map(([key, { parts, whole }]) => ({ key, data: parts.join(''), whole }))
    this.waiting.clear()
    this.lastSent = Date.now()
    this.send(items)
  }

  private schedule(): void {
    this.timer ??= setTimeout(() => this.flush(), Math.max(0, this.lastSent + this.everyMs - Date.now()))
  }
}
