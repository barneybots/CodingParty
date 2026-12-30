import type { BackgroundId, BackgroundStrength } from '@shared/ipc'

// Fundo vivo do console: uma malha de letras bem apagadas que se mexe devagar atrás da interface.
// Reage ao que acontece (pedido enviado, agente esperando, trabalho pronto), abre espaço em volta
// do texto e nunca entra nos terminais. Um desenho só, no máximo 20 vezes por segundo, menos com o
// computador ocupado ou a janela em segundo plano.

export interface BackdropOptions {
  style: BackgroundId
  strength: BackgroundStrength
  light: boolean
  motion: boolean
  working: number
}

type Tint = 'faint' | 'accent' | 'warn' | 'ok'
type Point = [x: number, y: number, glyph: number]
interface Ripple { color: Tint; reach: number; lasts: number; x: number; y: number; start: number }

const CW = 10
const CH = 20
const LEVELS = 12
const GLYPHS = [...' ·:-=+*/|\\─│┌┐└┘•']
const G = Object.fromEntries(GLYPHS.map((glyph, n) => [glyph, n]))
const RAMP = [' ', ' ', '·', '·', ':', '-', '=', '+', '*'].map((glyph) => G[glyph])
const STRENGTH: Record<BackgroundStrength, number> = { suave: 0.55, medio: 0.85, forte: 1.25 }
const TINTS: Tint[] = ['faint', 'accent', 'warn', 'ok']
const FRAME_MS = 50
const BUSY_FRAME_MS = 120
const AWAY_FRAME_MS = 250
// Onde há texto, o fundo se apaga (e mais ainda nas barras)
const BARS = '.cp-top, .cp-foot'
const TEXT = `${BARS}, .cp-says, .cp-call, .cp-clear, .cp-tabs > *, .cp-stage :is(p, h1, h2, h3, li, button, summary, label, article, section > div)`

const css = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

export class Backdrop {
  private ctx: CanvasRenderingContext2D
  private cols = 0
  private rows = 0
  private scale = 1
  // Uma folha de letras prontas por cor
  private sheets: Partial<Record<Tint, HTMLCanvasElement>> = {}
  private accent = ''
  // Quanto do fundo aparece em cada célula, e para onde esse valor caminha
  private clear = new Float32Array(0)
  private goal = new Float32Array(0)
  private tracks: Point[][] = []
  private packets: { track: number; at: number; speed: number }[] = []
  private ripples: Ripple[] = []
  private mouse = { x: -999, y: -999, power: 0 }
  private last = 0
  private lastText = 0
  private cost = 0
  private frame = 0
  private observer: ResizeObserver

  constructor(private canvas: HTMLCanvasElement, private options: BackdropOptions) {
    this.ctx = canvas.getContext('2d')!
    this.observer = new ResizeObserver(() => requestAnimationFrame(() => this.measure()))
    this.observer.observe(canvas)
    this.host.addEventListener('pointermove', this.onMove)
    this.host.addEventListener('pointerdown', this.onDown)
    this.measure()
    this.frame = requestAnimationFrame(this.loop)
  }

  private get host(): HTMLElement {
    return this.canvas.parentElement!
  }

  dispose(): void {
    cancelAnimationFrame(this.frame)
    this.observer.disconnect()
    this.host.removeEventListener('pointermove', this.onMove)
    this.host.removeEventListener('pointerdown', this.onDown)
  }

  set(options: BackdropOptions): void {
    this.options = options
    if (this.cols) this.paintSheets()
  }

  ripple(color: Tint, from?: Element | { clientX: number; clientY: number } | null, reach = 620): void {
    if (!this.options.motion || this.options.style === 'nenhum') return
    const base = this.canvas.getBoundingClientRect()
    let [x, y] = [base.left + base.width / 2, base.top + base.height / 2]
    if (from instanceof Element && from.isConnected) {
      const box = from.getBoundingClientRect()
      ;[x, y] = [box.left + box.width / 2, box.top + box.height / 2]
    } else if (from && 'clientX' in from) [x, y] = [from.clientX, from.clientY]
    this.ripples.push({ color, reach, lasts: reach * 2.4, x: (x - base.left) / CW, y: (y - base.top) / CH, start: performance.now() })
    if (this.ripples.length > 5) this.ripples.shift()
  }

  private onMove = (e: PointerEvent): void => {
    const base = this.canvas.getBoundingClientRect()
    const covered = (e.target as Element).closest?.('.cp-term, .cp-side, .cp-foot, .dialog-backdrop')
    this.mouse = { x: (e.clientX - base.left) / CW, y: (e.clientY - base.top) / CH, power: covered ? 0 : 1 }
  }

  private onDown = (e: PointerEvent): void => {
    if ((e.target as Element).closest?.('button, input, textarea, select, summary, a, .cp-term, .cp-side, .cp-foot, .cp-card, .dialog-backdrop')) return
    this.ripple('accent', e)
  }

  private measure(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!w || !h) return
    this.scale = Math.min(2, window.devicePixelRatio || 1)
    this.canvas.width = w * this.scale
    this.canvas.height = h * this.scale
    this.cols = Math.ceil(w / CW)
    this.rows = Math.ceil(h / CH)
    this.clear = new Float32Array(this.cols * this.rows).fill(1)
    this.goal = new Float32Array(this.cols * this.rows).fill(1)
    this.layTracks()
    this.paintSheets()
  }

  private paintSheets(): void {
    this.accent = css('--cp-accent')
    for (const tint of TINTS) this.sheets[tint] = this.sheet(css(`--cp-${tint}`))
    this.findText()
    this.draw(performance.now())
  }

  private sheet(color: string): HTMLCanvasElement {
    const sheet = document.createElement('canvas')
    sheet.width = GLYPHS.length * CW * this.scale
    sheet.height = LEVELS * CH * this.scale
    const c = sheet.getContext('2d')!
    c.scale(this.scale, this.scale)
    c.font = `400 14px ${css('--cp-mono')}`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = color
    for (let n = 0; n < LEVELS; n++) {
      c.globalAlpha = (n + 1) / LEVELS
      GLYPHS.forEach((glyph, k) => {
        // Cada letra fica presa na própria célula: as linhas de moldura passam um pouco do tamanho
        c.save()
        c.beginPath()
        c.rect(k * CW, n * CH, CW, CH)
        c.clip()
        c.fillText(glyph, k * CW + CW / 2, n * CH + CH / 2)
        c.restore()
      })
    }
    return sheet
  }

  // Trilhos dos "sinais": caminhos com cantos, sempre os mesmos para o mesmo tamanho de janela
  private layTracks(): void {
    let seed = 7
    const next = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647
    this.tracks = Array.from({ length: Math.max(6, Math.round(this.rows / 2.6)) }, () => {
      let x = Math.floor(next() * this.cols * 0.3) - 4
      let y = Math.floor(next() * this.rows)
      const points: Point[] = []
      while (x < this.cols + 2 && points.length < 400) {
        if (next() < 0.07) {
          const down = next() >= 0.5
          const length = 2 + Math.floor(next() * 5)
          points.push([x, y, down ? G['┐'] : G['┘']])
          for (let k = 1; k < length; k++) points.push([x, down ? y + k : y - k, G['│']])
          y += down ? length : -length
          points.push([x, y, down ? G['└'] : G['┌']])
        } else points.push([x, y, G['─']])
        x++
      }
      return points
    })
    this.packets = this.tracks.map((track, n) => ({ track: n, at: (n * 37) % track.length, speed: 0.35 + ((n * 13) % 7) / 12 }))
  }

  private findText(): void {
    const { cols, rows, goal } = this
    goal.fill(1)
    const base = this.canvas.getBoundingClientRect()
    for (const el of this.host.querySelectorAll(TEXT)) {
      const box = el.getBoundingClientRect()
      if (!box.width || box.bottom < base.top || box.top > base.bottom) continue
      const level = el.matches(BARS) ? 0.34 : 0.06
      const [x0, x1] = [Math.max(0, Math.floor((box.left - base.left) / CW) - 1), Math.min(cols - 1, Math.ceil((box.right - base.left) / CW))]
      const [y0, y1] = [Math.max(0, Math.floor((box.top - base.top) / CH)), Math.min(rows - 1, Math.ceil((box.bottom - base.top) / CH) - 1)]
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) goal[y * cols + x] = Math.min(goal[y * cols + x], level)
    }
  }

  private height(x: number, y: number, t: number): number {
    return Math.sin(x * 0.062 + t * 0.55) + Math.sin(y * 0.17 - t * 0.42 + x * 0.021) + Math.sin(x * 0.034 - y * 0.12 + t * 0.31) +
      Math.sin(Math.hypot(x - this.cols * 0.7, (y - this.rows * 0.35) * 2) * 0.11 - t * 0.6)
  }

  // Letra e força de uma célula no estilo escolhido
  private cell(x: number, y: number, t: number): [glyph: number, power: number] {
    if (this.options.style === 'mare') {
      const v = (this.height(x, y, t) + 4) / 8
      return [RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.floor(v * RAMP.length)))], v * v * 0.95]
    }
    if (this.options.style !== 'relevo') return [0, 0]
    const slow = t * 0.7
    const here = this.height(x, y, slow) * 1.7
    const [dx, dy] = [this.height(x + 1, y, slow) * 1.7 - here, this.height(x, y + 1, slow) * 1.7 - here]
    const level = Math.floor(here)
    if (Math.floor(here + dx) === level && Math.floor(here + dy) === level) return [0, 0]
    const slope = (dy / 2 / (Math.abs(dx) + 0.0001)) * Math.sign(dx || 1)
    const glyph = Math.abs(slope) > 1.6 ? G['-'] : Math.abs(slope) < 0.35 ? G['|'] : slope > 0 ? G['/'] : G['\\']
    return [glyph, level % 3 === 0 ? 0.75 : 0.42]
  }

  private stamp(tint: Tint, glyph: number, x: number, y: number, power: number): void {
    const sheet = this.sheets[tint]
    if (power < 0.06 || !glyph || !sheet) return
    const n = Math.min(LEVELS - 1, Math.floor(power * LEVELS))
    const s = this.scale
    this.ctx.drawImage(sheet, glyph * CW * s, n * CH * s, CW * s, CH * s, x * CW, y * CH, CW, CH)
  }

  private signals(pace: number, strength: number): void {
    const { cols, rows, clear } = this
    const inside = ([x, y]: Point): boolean => y >= 0 && y < rows && x >= 0 && x < cols
    for (const track of this.tracks) for (const p of track) if (inside(p)) this.stamp('faint', p[2], p[0], p[1], 0.3 * strength * clear[p[1] * cols + p[0]])
    for (const packet of this.packets) {
      const track = this.tracks[packet.track]
      packet.at = (packet.at + packet.speed * pace) % (track.length + 14)
      for (let k = 0; k < 12; k++) {
        const p = track[Math.floor(packet.at) - k]
        if (p && inside(p)) this.stamp('accent', k ? p[2] : G['•'], p[0], p[1], (1 - k / 12) * 0.8 * strength * clear[p[1] * cols + p[0]])
      }
    }
  }

  // Um brilho corre em volta da moldura de quem está trabalhando, por fora do terminal
  private halos(now: number): void {
    const base = this.canvas.getBoundingClientRect()
    const { ctx } = this
    this.host.querySelectorAll('.cp-term[data-state="working"]').forEach((el, n) => {
      const box = el.getBoundingClientRect()
      const [x, y, w, h] = [box.left - base.left - 3, box.top - base.top - 3, box.width + 6, box.height + 6]
      const around = 2 * (w + h)
      const point = (at: number): [number, number] => {
        const d = ((at % around) + around) % around
        if (d < w) return [x + d, y]
        if (d < w + h) return [x + w, y + d - w]
        if (d < 2 * w + h) return [x + w - (d - w - h), y + h]
        return [x, y + h - (d - 2 * w - h)]
      }
      const head = ((now / 1000) * 260 + n * 400) % around
      ctx.strokeStyle = this.accent
      ctx.lineWidth = 2
      for (let k = 0; k < 26; k++) {
        ctx.globalAlpha = (1 - k / 26) ** 2
        ctx.beginPath()
        ctx.moveTo(...point(head - k * 8))
        ctx.lineTo(...point(head - (k + 1) * 8))
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    })
  }

  private draw(now: number): void {
    const { ctx, cols, rows, scale, clear, goal, options } = this
    if (!cols || !this.sheets.faint) return
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, this.canvas.clientWidth, this.canvas.clientHeight)
    if (options.style === 'nenhum') return
    const { motion } = options
    const t = motion ? now / 1000 : 8
    const strength = STRENGTH[options.strength] * (options.light ? 0.7 : 1)
    this.ripples = this.ripples.filter((ripple) => now - ripple.start < ripple.lasts)
    this.mouse.power *= 0.94
    if (options.style === 'sinais') this.signals(motion ? 1 + options.working * 0.5 : 0, strength)
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const k = y * cols + x
        clear[k] += (goal[k] - clear[k]) * (motion ? 0.2 : 1)
        let [glyph, power] = this.cell(x, y, t)
        let tint: Tint = 'faint'
        let energy = 0
        for (const ripple of this.ripples) {
          const life = (now - ripple.start) / ripple.lasts
          if (life < 0) continue
          const distance = Math.hypot((x - ripple.x) * CW, (y - ripple.y) * CH)
          const e = Math.exp(-(((distance - life * ripple.reach) / 34) ** 2)) * (1 - life)
          if (e > energy) {
            energy = e
            if (e > 0.08) tint = ripple.color
          }
        }
        if (this.mouse.power > 0.05) {
          const distance = Math.hypot((x - this.mouse.x) * CW, (y - this.mouse.y) * CH)
          const e = Math.max(0, 1 - distance / 110) * this.mouse.power * 0.5
          if (e > energy) {
            energy = e
            tint = 'accent'
          }
        }
        if (energy > 0.08) {
          glyph ||= energy > 0.5 ? G['+'] : G['·']
          power = Math.max(power, energy * 0.9)
        }
        if (glyph && power > 0.04) this.stamp(tint, glyph, x, y, power * strength * clear[k])
      }
    }
    if (motion) this.halos(now)
  }

  private loop = (now: number): void => {
    this.frame = requestAnimationFrame(this.loop)
    if (this.options.style === 'nenhum') return
    // Animações desligadas: o desenho fica parado e só abre espaço quando o texto muda de lugar
    if (!this.options.motion) {
      if (now - this.last < 300) return
      this.last = now
      const before = this.goal.slice()
      this.findText()
      if (this.goal.some((v, k) => v !== before[k])) this.draw(now)
      return
    }
    const pace = !document.hasFocus() ? AWAY_FRAME_MS : this.cost > 14 ? BUSY_FRAME_MS : FRAME_MS
    if (now - this.last < pace) return
    this.last = now
    if (now - this.lastText > 200) {
      this.lastText = now
      this.findText()
    }
    const start = performance.now()
    this.draw(now)
    this.cost = this.cost * 0.9 + (performance.now() - start) * 0.1
  }
}

// O fundo que está na tela (há um só)
let current: Backdrop | null = null
export const setBackdrop = (backdrop: Backdrop | null): void => void (current = backdrop)
export const ripple: Backdrop['ripple'] = (...args) => current?.ripple(...args)
