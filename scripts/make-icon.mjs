// Gera build/icon.png (512px) e build/icon.ico (16–256px) desenhando o logo CodingParty
// pixel a pixel, sem dependências. Mesma geometria de src/renderer/src/components/Logo.tsx
// (coordenadas num quadro de 64 unidades). Uso: npm run icon
//
// O logo: um computador sorridente (desde a 1.0 em tons de grafite, sem cor) de chapéu de festa, com confetes em volta. A tela é o
// terminal onde os agentes trabalham; a festa é a equipe toda junta.
import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'

// Versão monocromática (1.0): grafite e tons de cinza, no visual do app
const BG_TOP = [0x1f, 0x1f, 0x23]
const BG_BOTTOM = [0x13, 0x13, 0x15]
const EDGE = [0x2e, 0x2e, 0x33]
const BODY = [0xe4, 0xe4, 0xe7]
const BODY_SHADE = [0xa1, 0xa1, 0xaa]
const SCREEN_TOP = [0x0f, 0x0f, 0x11]
const SCREEN_BOTTOM = [0x09, 0x09, 0x0b]
const FACE = [0xfa, 0xfa, 0xfa]
const HAT_A = [0xd4, 0xd4, 0xd8]
const HAT_B = [0x71, 0x71, 0x7a]
const POM = [0xfa, 0xfa, 0xfa]
const DOT = [0x46, 0x46, 0x4d]
const CONFETTI = [
  { x: 8, y: 14, r: 1.9, c: DOT },
  { x: 57, y: 18, r: 1.6, c: DOT },
  { x: 6, y: 37, r: 1.4, c: DOT },
  { x: 58.5, y: 43, r: 1.9, c: DOT }
]
// Nos tamanhos pequenos os confetes viram borrão
let withConfetti = true

const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
const clamp01 = (t) => Math.min(1, Math.max(0, t))

// Distância assinada até um retângulo de cantos arredondados (negativa dentro)
function roundBox(x, y, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const qx = Math.abs(x - cx) - (x1 - x0) / 2 + r
  const qy = Math.abs(y - cy) - (y1 - y0) / 2 + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

// Distância até um segmento de reta
function segment(x, y, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const t = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))
  return Math.hypot(x - ax - dx * t, y - ay - dy * t)
}

// Ponto dentro do triângulo (a, b, c)
function inTriangle(x, y, [ax, ay], [bx, by], [cx, cy]) {
  const s = (px, py, qx, qy, rx, ry) => (px - rx) * (qy - ry) - (qx - rx) * (py - ry)
  const d1 = s(x, y, ax, ay, bx, by)
  const d2 = s(x, y, bx, by, cx, cy)
  const d3 = s(x, y, cx, cy, ax, ay)
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
}

const MONITOR = [9, 23, 55, 51]
const SCREEN = [13.5, 27, 50.5, 46.5]
// Chapéu inclinado para a direita, apoiado no alto do monitor
const HAT_APEX = [43, 3.5]
const HAT_LEFT = [31.5, 25.5]
const HAT_RIGHT = [50.5, 22.8]
const SMILE = { x: 32, y: 38.4, r: 4.6 }

// Cor do logo num ponto (ou null se não houver forma ali), respeitando a ordem das camadas.
function logoColor(x, y) {
  // Confetes
  if (withConfetti) for (const c of CONFETTI) if (Math.hypot(x - c.x, y - c.y) < c.r) return c.c

  // Chapéu de festa (na frente do monitor): listras e o pompom
  if (Math.hypot(x - HAT_APEX[0], y - HAT_APEX[1]) < 3.4) return POM
  if (inTriangle(x, y, HAT_APEX, HAT_LEFT, HAT_RIGHT)) {
    const baseMid = [(HAT_LEFT[0] + HAT_RIGHT[0]) / 2, (HAT_LEFT[1] + HAT_RIGHT[1]) / 2]
    const ax = baseMid[0] - HAT_APEX[0]
    const ay = baseMid[1] - HAT_APEX[1]
    const t = ((x - HAT_APEX[0]) * ax + (y - HAT_APEX[1]) * ay) / (ax * ax + ay * ay)
    return Math.floor(t * 4.5) % 2 === 0 ? HAT_A : HAT_B
  }

  // Pé do monitor
  if (roundBox(x, y, 28, 50, 36, 56, 1) < 0) return BODY_SHADE
  if (roundBox(x, y, 21, 55, 43, 59, 2) < 0) return BODY_SHADE

  const body = roundBox(x, y, ...MONITOR, 6)
  if (body < 0) {
    const screen = roundBox(x, y, ...SCREEN, 3.5)
    if (screen >= 0) return y > 48 ? lerp(BODY, BODY_SHADE, 0.35) : BODY
    // Rosto na tela: olhos felizes, sorriso e bochechas
    const eyes = Math.min(
      segment(x, y, 20.5, 36.5, 23.5, 33.2),
      segment(x, y, 23.5, 33.2, 26.5, 36.5),
      segment(x, y, 37.5, 36.5, 40.5, 33.2),
      segment(x, y, 40.5, 33.2, 43.5, 36.5)
    )
    if (eyes < 1.35) return FACE
    const fromSmile = Math.hypot(x - SMILE.x, y - SMILE.y)
    if (y > SMILE.y && Math.abs(fromSmile - SMILE.r) < 1.35) return FACE
    return lerp(SCREEN_TOP, SCREEN_BOTTOM, clamp01((y - SCREEN[1]) / (SCREEN[3] - SCREEN[1])))
  }
  return null
}

// Brilho bem leve em volta do monitor
function glow(x, y) {
  const d = Math.max(0, roundBox(x, y, ...MONITOR, 6))
  return FACE.map((c) => c * 0.035 * Math.exp(-d / 6))
}

// Fundo do ícone: grafite, um pouco mais claro no alto
function background(x, y) {
  return lerp(BG_TOP, BG_BOTTOM, clamp01(y / 64))
}

// inset: encolhe o quadrado (para desenhar a borda fina por dentro)
function insideRoundedSquare(px, py, size, radius, inset = 0) {
  const lo = radius
  const hi = size - radius
  const cx = Math.min(Math.max(px, lo), hi)
  const cy = Math.min(Math.max(py, lo), hi)
  return Math.hypot(px - cx, py - cy) <= radius - inset
}

function render(size) {
  withConfetti = size >= 64
  const SS = size <= 64 ? 6 : 4 // amostras por eixo (anti-aliasing)
  const radius = size * 0.22
  const logoBox = size * 0.84
  const offset = (size - logoBox) / 2
  const toLogo = (p) => ((p - offset) / logoBox) * 64
  const rgba = Buffer.alloc(size * size * 4)

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const lx = toLogo(px + 0.5)
      const ly = toLogo(py + 0.5)
      const halo = glow(lx, ly)
      const base = background(lx, ly).map((c, i) => Math.min(255, c + halo[i]))

      let r = 0, g = 0, b = 0, a = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const spx = px + (sx + 0.5) / SS
          const spy = py + (sy + 0.5) / SS
          if (!insideRoundedSquare(spx, spy, size, radius)) continue
          const nearEdge = !insideRoundedSquare(spx, spy, size, radius, Math.max(1, size / 96))
          const c = logoColor(toLogo(spx), toLogo(spy)) ?? (nearEdge ? EDGE : base)
          r += c[0]
          g += c[1]
          b += c[2]
          a += 1
        }
      }
      const i = (py * size + px) * 4
      if (a > 0) {
        rgba[i] = Math.round(r / a)
        rgba[i + 1] = Math.round(g / a)
        rgba[i + 2] = Math.round(b / a)
      }
      rgba[i + 3] = Math.round((a / (SS * SS)) * 255)
    }
  }
  return encodePng(size, rgba)
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bits por canal
  ihdr[9] = 6 // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0 // filtro "none"
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

// ICO com as imagens PNG embutidas (formato aceito desde o Windows Vista).
function encodeIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = 6 + images.length * 16
  const entries = images.map(({ size, png }) => {
    const e = Buffer.alloc(16)
    e[0] = size >= 256 ? 0 : size
    e[1] = size >= 256 ? 0 : size
    e.writeUInt16LE(1, 4)
    e.writeUInt16LE(32, 6)
    e.writeUInt32LE(png.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += png.length
    return e
  })
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)])
}

mkdirSync('build', { recursive: true })
writeFileSync('build/icon.png', render(512))
const icoSizes = [16, 24, 32, 48, 64, 128, 256]
writeFileSync('build/icon.ico', encodeIco(icoSizes.map((size) => ({ size, png: render(size) }))))
console.log('build/icon.png e build/icon.ico gerados')
