import type { BackgroundId, BackgroundStrength } from '@shared/ipc'

// Fundo vivo do console: uma malha de letras bem apagadas que se mexe devagar atrás da interface.
// Reage ao que acontece (pedido enviado, agente esperando, trabalho pronto), abre espaço em volta
// do texto e nunca entra nos terminais. Quem desenha é a placa de vídeo: primeiro uma imagem com um
// ponto por letra (qual letra, que força, que cor), depois as letras. O processador só manda os
// números de cada quadro, então o resto da tela continua fluido.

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
const GLYPHS = [...' ·:-=+*/|\\─│┌┐└┘•']
const G = Object.fromEntries(GLYPHS.map((glyph, n) => [glyph, n]))
const RAMP = [' ', ' ', '·', '·', ':', '-', '=', '+', '*'].map((glyph) => G[glyph])
const STRENGTH: Record<BackgroundStrength, number> = { suave: 0.55, medio: 0.85, forte: 1.25 }
const TINTS: Tint[] = ['faint', 'accent', 'warn', 'ok']
const MAX_RIPPLES = 5
const HALO_STEPS = 26
// Tempo mínimo entre dois quadros: em foco acompanha a tela (até uns 140 por segundo)
const FRAME_MS = 6.5
const AWAY_FRAME_MS = 32
// Sem placa de vídeo, o desenho cai no processador
const SLOW_FRAME_MS = 120

// Onde há texto, o fundo se apaga (e mais ainda nas barras)
const BARS = '.cp-top, .cp-foot'
const TEXT = `${BARS}, .cp-says, .cp-call, .cp-clear, .cp-tabs > *, .cp-stage :is(p, h1, h2, h3, li, button, summary, label, article, section > div)`

const FULL = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 0, 1); }`

// Uma célula por ponto: letra, força e cor
const CELLS = `#version 300 es
precision highp float;
uniform vec2 size, cell;
uniform vec4 phase;
uniform int style;
uniform float strength;
uniform vec4 ripples[${MAX_RIPPLES}];
uniform int tints[${MAX_RIPPLES}];
uniform vec3 mouse;
uniform sampler2D room, base;
out vec4 result;

float height(vec2 p) {
  return sin(p.x * 0.062 + phase.x) + sin(p.y * 0.17 - phase.y + p.x * 0.021) + sin(p.x * 0.034 - p.y * 0.12 + phase.z)
    + sin(length(vec2(p.x - size.x * 0.7, (p.y - size.y * 0.35) * 2.0)) * 0.11 - phase.w);
}
const int ramp[${RAMP.length}] = int[](${RAMP.join()});

void main() {
  vec2 p = floor(gl_FragCoord.xy);
  int glyph = 0, tint = 0;
  float power = 0.0;
  if (style == 1) {
    float v = (height(p) + 4.0) / 8.0;
    glyph = ramp[clamp(int(v * ${RAMP.length}.0), 0, ${RAMP.length - 1})];
    power = v * v * 0.95;
  } else if (style == 2) {
    float here = height(p) * 1.7, dx = height(p + vec2(1, 0)) * 1.7 - here, dy = height(p + vec2(0, 1)) * 1.7 - here, level = floor(here);
    if (floor(here + dx) != level || floor(here + dy) != level) {
      float slope = dy / 2.0 / (abs(dx) + 0.0001) * (dx < 0.0 ? -1.0 : 1.0);
      glyph = abs(slope) > 1.6 ? ${G['-']} : abs(slope) < 0.35 ? ${G['|']} : slope > 0.0 ? ${G['/']} : ${G['\\']};
      power = mod(level, 3.0) == 0.0 ? 0.75 : 0.42;
    }
  } else if (style == 3) {
    vec4 it = texelFetch(base, ivec2(p), 0);
    glyph = int(it.r * 255.0 + 0.5);
    power = it.g;
    tint = int(it.b * 255.0 + 0.5);
  }
  float energy = 0.0;
  for (int n = 0; n < ${MAX_RIPPLES}; n++) {
    if (ripples[n].w <= 0.0) continue;
    float away = (length((p - ripples[n].xy) * cell) - ripples[n].z) / 34.0, e = exp(-away * away) * ripples[n].w;
    if (e > energy) {
      energy = e;
      if (e > 0.08) tint = tints[n];
    }
  }
  float near = max(0.0, 1.0 - length((p - mouse.xy) * cell) / 110.0) * mouse.z * 0.5;
  if (near > energy) {
    energy = near;
    tint = 1;
  }
  if (energy > 0.08) {
    if (glyph == 0) glyph = energy > 0.5 ? ${G['+']} : ${G['·']};
    power = max(power, energy * 0.9);
  }
  power *= strength * texelFetch(room, ivec2(p), 0).r;
  result = vec4(float(glyph) / 255.0, power < 0.06 ? 0.0 : min(1.0, power + 0.04), float(tint) / 255.0, 1);
}`

const LETTERS = `#version 300 es
precision highp float;
uniform vec2 screen, cell, stamp;
uniform vec3 colors[4];
uniform sampler2D cells, sheet;
out vec4 result;
void main() {
  vec2 at = vec2(gl_FragCoord.x, screen.y - gl_FragCoord.y) / cell;
  vec4 it = texelFetch(cells, ivec2(at), 0);
  vec2 inside = clamp(fract(at) * stamp, vec2(0.5), stamp - 0.5);
  float ink = texture(sheet, vec2(it.r * 255.0 * stamp.x + inside.x, inside.y) / vec2(textureSize(sheet, 0))).a * it.g;
  result = vec4(colors[int(it.b * 255.0 + 0.5)] * ink, ink);
}`

// Um risco que corre em volta de uma moldura
const HALO = `#version 300 es
uniform vec2 screen;
uniform vec4 box;
uniform float head;
out float ink;
vec2 on(float at) {
  float w = box.z, h = box.w, d = mod(at, 2.0 * (w + h));
  if (d < w) return box.xy + vec2(d, 0);
  if (d < w + h) return box.xy + vec2(w, d - w);
  if (d < 2.0 * w + h) return box.xy + vec2(w - (d - w - h), h);
  return box.xy + vec2(0, h - (d - 2.0 * w - h));
}
void main() {
  float k = float(gl_VertexID / 6);
  vec2 a = on(head - k * 8.0), b = on(head - (k + 1.0) * 8.0), thick = vec2(a.x == b.x, a.y == b.y), from = min(a, b) - thick, to = max(a, b) + thick;
  int n = gl_VertexID % 6;
  vec2 p = vec2(n == 1 || n == 2 || n == 4 ? to.x : from.x, n == 2 || n == 4 || n == 5 ? to.y : from.y);
  // O pedacinho que dobra a esquina fica de fora
  ink = thick.x + thick.y > 0.0 ? pow(1.0 - k / ${HALO_STEPS}.0, 2.0) : 0.0;
  gl_Position = vec4(p.x / screen.x * 2.0 - 1.0, 1.0 - p.y / screen.y * 2.0, 0, 1);
}`
const GLOW = `#version 300 es
precision highp float;
uniform vec3 color;
in float ink;
out vec4 result;
void main() { result = vec4(color * ink, ink); }`

const css = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

interface Program { id: WebGLProgram; at(name: string): WebGLUniformLocation | null }

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const id = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(id, shader)
  }
  gl.linkProgram(id)
  if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) {
    console.error('Fundo:', gl.getProgramInfoLog(id), ...(gl.getAttachedShaders(id) ?? []).map((shader) => gl.getShaderInfoLog(shader)))
  }
  const places = new Map<string, WebGLUniformLocation | null>()
  return {
    id,
    at(name) {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(id, name))
      return places.get(name)!
    }
  }
}

export class Backdrop {
  private gl: WebGL2RenderingContext | null
  private slow = false
  private programs: Record<'cells' | 'letters' | 'halo', Program> | null = null
  private textures: Record<'cells' | 'room' | 'base' | 'sheet', WebGLTexture> | null = null
  private target: WebGLFramebuffer | null = null
  private cols = 0
  private rows = 0
  private scale = 1
  // As quatro cores, em vermelho, verde e azul de 0 a 1
  private colors = new Float32Array(TINTS.length * 3)
  // Quanto do fundo aparece em cada célula, e para onde esse valor caminha
  private clear = new Float32Array(0)
  private goal = new Float32Array(0)
  private settled = false
  // Estilo "sinais": os trilhos parados, e o quadro com os pontos que correm por eles
  private rails = new Uint8Array(0)
  private board = new Uint8Array(0)
  private boxes: [x: number, y: number, w: number, h: number][] = []
  private tracks: Point[][] = []
  private packets: { track: number; at: number; speed: number }[] = []
  private ripples: Ripple[] = []
  private mouse = { x: -999, y: -999, power: 0 }
  private last = 0
  private lastText = 0
  private frame = 0
  private observer: ResizeObserver

  constructor(private canvas: HTMLCanvasElement, private options: BackdropOptions) {
    const wish: WebGLContextAttributes = { antialias: false, depth: false, powerPreference: 'low-power' }
    this.gl = canvas.getContext('webgl2', { ...wish, failIfMajorPerformanceCaveat: true })
    if (!this.gl) {
      this.slow = true
      this.gl = canvas.getContext('webgl2', wish)
    }
    canvas.addEventListener('webglcontextlost', this.onLost)
    canvas.addEventListener('webglcontextrestored', this.onRestored)
    this.prepare()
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
    this.canvas.removeEventListener('webglcontextlost', this.onLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored)
    this.host.removeEventListener('pointermove', this.onMove)
    this.host.removeEventListener('pointerdown', this.onDown)
  }

  set(options: BackdropOptions): void {
    this.options = options
    if (this.cols) this.paintSheet()
  }

  // A placa de vídeo pode reiniciar (driver, computador que dormiu)
  private onLost = (e: Event): void => {
    e.preventDefault()
    this.programs = null
  }

  private onRestored = (): void => {
    this.prepare()
    this.measure()
  }

  private prepare(): void {
    const { gl } = this
    if (!gl) return
    this.programs = { cells: program(gl, FULL, CELLS), letters: program(gl, FULL, LETTERS), halo: program(gl, HALO, GLOW) }
    const texture = (filter: number): WebGLTexture => {
      const made = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, made)
      for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, filter)
      for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
      return made
    }
    this.textures = { cells: texture(gl.NEAREST), room: texture(gl.NEAREST), base: texture(gl.NEAREST), sheet: texture(gl.LINEAR) }
    this.target = gl.createFramebuffer()
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  }

  private fill(name: 'cells' | 'room' | 'base', data: Uint8Array | null): void {
    const gl = this.gl!
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.textures![name])
    const one = name === 'room'
    gl.texImage2D(gl.TEXTURE_2D, 0, one ? gl.R8 : gl.RGBA8, this.cols, this.rows, 0, one ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, data)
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
    if (this.ripples.length > MAX_RIPPLES) this.ripples.shift()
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
    if (!w || !h || !this.gl || !this.programs) return
    this.scale = Math.min(2, window.devicePixelRatio || 1)
    this.canvas.width = Math.round(w * this.scale)
    this.canvas.height = Math.round(h * this.scale)
    this.cols = Math.ceil(w / CW)
    this.rows = Math.ceil(h / CH)
    this.clear = new Float32Array(this.cols * this.rows).fill(1)
    this.goal = new Float32Array(this.cols * this.rows).fill(1)
    this.settled = false
    this.fill('cells', null)
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.target)
    this.gl.framebufferTexture2D(this.gl.FRAMEBUFFER, this.gl.COLOR_ATTACHMENT0, this.gl.TEXTURE_2D, this.textures!.cells, 0)
    this.layTracks()
    this.fill('base', this.rails)
    this.paintSheet()
  }

  // As letras, uma do lado da outra, e as cores do tema
  private paintSheet(): void {
    const { gl, scale } = this
    if (!gl || !this.programs) return
    const [w, h] = [Math.ceil(CW * scale), Math.ceil(CH * scale)]
    const sheet = document.createElement('canvas')
    sheet.width = GLYPHS.length * w
    sheet.height = h
    const c = sheet.getContext('2d', { willReadFrequently: true })!
    TINTS.forEach((tint, n) => {
      c.fillStyle = css(`--cp-${tint}`)
      c.fillRect(0, 0, 1, 1)
      this.colors.set([...c.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v / 255), n * 3)
    })
    c.clearRect(0, 0, 1, 1)
    c.font = `400 ${14 * scale}px ${css('--cp-mono')}`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillStyle = '#fff'
    GLYPHS.forEach((glyph, k) => {
      // Cada letra fica presa na própria célula: as linhas de moldura passam um pouco do tamanho
      c.save()
      c.beginPath()
      c.rect(k * w, 0, w, h)
      c.clip()
      c.fillText(glyph, k * w + w / 2, h / 2)
      c.restore()
    })
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.textures!.sheet)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, sheet)
    this.findText()
    this.draw(performance.now(), 0)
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
    this.rails = new Uint8Array(this.cols * this.rows * 4)
    for (const track of this.tracks) for (const p of track) this.mark(this.rails, p, p[2], 0.3, 0)
    this.board = this.rails.slice()
    this.packets = this.tracks.map((track, n) => ({ track: n, at: (n * 37) % track.length, speed: 0.35 + ((n * 13) % 7) / 12 }))
  }

  private mark(cells: Uint8Array, [x, y]: Point, glyph: number, power: number, tint: number): void {
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return
    const at = (y * this.cols + x) * 4
    if (power * 255 > cells[at + 1]) cells.set([glyph, power * 255, tint], at)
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
    this.settled = false
    this.boxes = [...this.host.querySelectorAll('.cp-term[data-state="working"]')].map((el) => {
      const box = el.getBoundingClientRect()
      return [box.left - base.left - 3, box.top - base.top - 3, box.width + 6, box.height + 6]
    })
  }

  private signals(step: number): void {
    this.board.set(this.rails)
    for (const packet of this.packets) {
      const track = this.tracks[packet.track]
      packet.at = (packet.at + packet.speed * step) % (track.length + 14)
      for (let k = 0; k < 12; k++) {
        const p = track[Math.floor(packet.at) - k]
        if (p) this.mark(this.board, p, k ? p[2] : G['•'], (1 - k / 12) * 0.8, 1)
      }
    }
    this.fill('base', this.board)
  }

  // Abre ou fecha o espaço em volta do texto, aos poucos
  private makeRoom(part: number): void {
    if (this.settled) return
    const { clear, goal } = this
    let far = 0
    const room = new Uint8Array(clear.length)
    for (let k = 0; k < clear.length; k++) {
      const gap = goal[k] - clear[k]
      far = Math.max(far, Math.abs(gap))
      clear[k] += gap * part
      room[k] = clear[k] * 255
    }
    this.settled = far < 0.004
    this.fill('room', room)
  }

  // passed: milissegundos desde o quadro anterior. O ritmo é o mesmo em qualquer tela
  private draw(now: number, passed: number): void {
    const { gl, programs, textures, cols, rows, scale, options, canvas } = this
    if (!gl || !programs || !textures || !cols) return
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, canvas.width, canvas.height)
    if (options.style === 'nenhum') return gl.clear(gl.COLOR_BUFFER_BIT)
    const { motion } = options
    const steps = passed / 50
    const t = (motion ? now / 1000 : 8) * (options.style === 'relevo' ? 0.7 : 1)
    this.ripples = this.ripples.filter((ripple) => now - ripple.start < ripple.lasts)
    this.mouse.power *= 0.94 ** steps
    if (options.style === 'sinais' && motion) this.signals((1 + options.working * 0.5) * steps)
    this.makeRoom(motion && passed ? 1 - 0.8 ** steps : 1)
    const waves = new Float32Array(MAX_RIPPLES * 4)
    const tints = new Int32Array(MAX_RIPPLES)
    this.ripples.forEach((ripple, n) => {
      const life = Math.max(0, (now - ripple.start) / ripple.lasts)
      waves.set([ripple.x, ripple.y, life * ripple.reach, 1 - life], n * 4)
      tints[n] = TINTS.indexOf(ripple.color)
    })
    const bind = (unit: number, texture: WebGLTexture): void => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, texture)
    }
    gl.disable(gl.BLEND)
    let { at } = programs.cells
    gl.useProgram(programs.cells.id)
    bind(0, textures.room)
    bind(1, textures.base)
    gl.uniform1i(at('room'), 0)
    gl.uniform1i(at('base'), 1)
    gl.uniform2f(at('size'), cols, rows)
    gl.uniform2f(at('cell'), CW, CH)
    gl.uniform4f(at('phase'), ...([0.55, 0.42, 0.31, 0.6].map((speed) => (t * speed) % (Math.PI * 2)) as [number, number, number, number]))
    gl.uniform1i(at('style'), { mare: 1, relevo: 2, sinais: 3 }[options.style])
    gl.uniform1f(at('strength'), STRENGTH[options.strength] * (options.light ? 0.7 : 1))
    gl.uniform4fv(at('ripples'), waves)
    gl.uniform1iv(at('tints'), tints)
    gl.uniform3f(at('mouse'), this.mouse.x, this.mouse.y, this.mouse.power > 0.05 ? this.mouse.power : 0)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target)
    gl.viewport(0, 0, cols, rows)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, canvas.width, canvas.height)
    ;({ at } = programs.letters)
    gl.useProgram(programs.letters.id)
    bind(0, textures.cells)
    bind(1, textures.sheet)
    gl.uniform1i(at('cells'), 0)
    gl.uniform1i(at('sheet'), 1)
    gl.uniform2f(at('screen'), canvas.width, canvas.height)
    gl.uniform2f(at('cell'), CW * scale, CH * scale)
    gl.uniform2f(at('stamp'), Math.ceil(CW * scale), Math.ceil(CH * scale))
    gl.uniform3fv(at('colors'), this.colors)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (motion && this.boxes.length) this.halos(now, programs.halo)
  }

  // Um brilho corre em volta da moldura de quem está trabalhando, por fora do terminal
  private halos(now: number, { id, at }: Program): void {
    const gl = this.gl!
    gl.enable(gl.BLEND)
    gl.useProgram(id)
    gl.uniform2f(at('screen'), this.canvas.width / this.scale, this.canvas.height / this.scale)
    gl.uniform3fv(at('color'), this.colors.subarray(3, 6))
    this.boxes.forEach((box, n) => {
      gl.uniform4f(at('box'), ...box)
      gl.uniform1f(at('head'), ((now / 1000) * 260 + n * 400) % (2 * (box[2] + box[3])))
      gl.drawArrays(gl.TRIANGLES, 0, HALO_STEPS * 6)
    })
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
      if (this.goal.some((v, k) => v !== before[k])) this.draw(now, 0)
      return
    }
    const passed = now - this.last
    if (passed < (this.slow ? SLOW_FRAME_MS : document.hasFocus() ? FRAME_MS : AWAY_FRAME_MS)) return
    this.last = now
    if (now - this.lastText > 200) {
      this.lastText = now
      this.findText()
    }
    this.draw(now, Math.min(passed, 250))
  }
}

// O fundo que está na tela (há um só)
let current: Backdrop | null = null
export const setBackdrop = (backdrop: Backdrop | null): void => void (current = backdrop)
export const ripple: Backdrop['ripple'] = (...args) => current?.ripple(...args)
