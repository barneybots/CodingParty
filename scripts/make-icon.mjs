// Gera build/icon.png (512px) e build/icon.ico (16–256px) desenhando o logo SpacePart
// pixel a pixel, sem dependências. Mesma geometria de src/renderer/src/components/Logo.tsx
// (coordenadas num quadro de 64 unidades). Uso: npm run icon
//
// O logo é a própria ideia do app: o espaço repartido em painéis, um agente em cada um.
// Um painel alto em degradê (o agente em destaque, com o prompt), um claro e um vazado com
// o ponto de estado. Nada de anéis ou órbitas, para não lembrar o átomo do Electron.
import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'

const CYAN = [0x22, 0xe5, 0xff]
const VIOLET = [0x8b, 0x5c, 0xf6]
const PINK = [0xff, 0x2b, 0xd6]
const LIGHT = [0xec, 0xec, 0xf2]
const INK = [0x10, 0x10, 0x18]
const BG = [0x12, 0x12, 0x18]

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

const MAIN = [9, 11, 31, 53]
const TOP = [35, 11, 55, 29]
const BOTTOM = [35, 33, 55, 53]
const RADIUS = 4.5

// Cor do logo num ponto (ou null se não houver forma ali), respeitando a ordem das camadas.
function logoColor(x, y) {
  // Painel principal: degradê violeta → ciano, com o prompt ">_" escuro
  if (roundBox(x, y, ...MAIN, RADIUS) < 0) {
    const prompt = Math.min(segment(x, y, 15, 26, 21, 32), segment(x, y, 21, 32, 15, 38), segment(x, y, 23.5, 39, 27, 39))
    if (prompt < 1.7) return INK
    return lerp(VIOLET, CYAN, clamp01((x - MAIN[0] + (y - MAIN[1]) * 0.6) / 40))
  }
  // Painel de cima: claro
  if (roundBox(x, y, ...TOP, RADIUS) < 0) return LIGHT
  // Painel de baixo: só o contorno e o ponto de estado
  const d = roundBox(x, y, ...BOTTOM, RADIUS)
  if (Math.abs(d + 1.2) < 1.2) return lerp(CYAN, LIGHT, 0.25)
  if (Math.hypot(x - 45, y - 43) < 3.6) return PINK
  return null
}

// Brilho suave ao redor do painel em destaque e do ponto de estado.
function glow(x, y) {
  const dMain = Math.max(0, roundBox(x, y, ...MAIN, RADIUS))
  const dDot = Math.max(0, Math.hypot(x - 45, y - 43) - 3.6)
  const mainGlow = lerp(VIOLET, CYAN, clamp01((x - 9) / 30)).map((c) => c * 0.28 * Math.exp(-dMain / 3))
  const dotGlow = PINK.map((c) => c * 0.3 * Math.exp(-dDot / 2.5))
  return mainGlow.map((c, i) => c + dotGlow[i])
}

function insideRoundedSquare(px, py, size, radius) {
  const cx = Math.min(Math.max(px, radius), size - radius)
  const cy = Math.min(Math.max(py, radius), size - radius)
  return Math.hypot(px - cx, py - cy) <= radius
}

function render(size) {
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
      const bgVignette = 1 + 0.5 * Math.exp(-Math.hypot(lx - 32, ly - 18) / 26)
      const halo = glow(lx, ly)
      const base = BG.map((c, i) => Math.min(255, c * bgVignette + halo[i]))

      let r = 0, g = 0, b = 0, a = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const spx = px + (sx + 0.5) / SS
          const spy = py + (sy + 0.5) / SS
          if (!insideRoundedSquare(spx, spy, size, radius)) continue
          const c = logoColor(toLogo(spx), toLogo(spy)) ?? base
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
