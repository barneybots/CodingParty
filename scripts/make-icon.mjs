// Gera build/icon.png (512px) e build/icon.ico (16–256px) desenhando o logo SpacePart
// pixel a pixel, sem dependências. Mesma geometria de src/renderer/src/components/Logo.tsx
// (coordenadas num quadro de 64 unidades). Uso: npm run icon
import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'

const CYAN = [0x22, 0xe5, 0xff]
const VIOLET = [0xa8, 0x55, 0xf7]
const PINK = [0xff, 0x2b, 0xd6]
const BG = [0x0b, 0x0b, 0x16]

const RING_A = 24
const RING_B = 7.5
const RING_HALF_WIDTH = 1.6
const PLANET_R = 14
const DOT_R = 3.4
const ANGLE = (25 * Math.PI) / 180

const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
const clamp01 = (t) => Math.min(1, Math.max(0, t))

// Converte coordenadas do logo para o referencial do anel (que está girado -25°).
function toRing(x, y) {
  const dx = x - 32
  const dy = y - 32
  return [Math.cos(ANGLE) * dx - Math.sin(ANGLE) * dy, Math.sin(ANGLE) * dx + Math.cos(ANGLE) * dy]
}

// Distância aproximada até a elipse do anel.
function ringDistance(rx, ry) {
  const f = (rx * rx) / (RING_A * RING_A) + (ry * ry) / (RING_B * RING_B) - 1
  const g = 2 * Math.hypot(rx / (RING_A * RING_A), ry / (RING_B * RING_B))
  return Math.abs(f / (g || 1e-6))
}

// Cor do logo num ponto (ou null se não houver forma ali), respeitando a ordem das camadas.
function logoColor(x, y) {
  const [rx, ry] = toRing(x, y)
  const ringColor = lerp(PINK, CYAN, clamp01((rx + RING_A) / (2 * RING_A)))
  const onRing = ringDistance(rx, ry) < RING_HALF_WIDTH

  let color = null
  if (onRing && ry < 0) color = ringColor // metade de trás
  if (Math.hypot(x - 32, y - 32) < PLANET_R) {
    color = lerp(CYAN, VIOLET, clamp01((x - 18 + (y - 18)) / 56))
  }
  if (onRing && ry >= 0) color = ringColor // metade da frente
  if (Math.hypot(rx + RING_A, ry) < DOT_R) color = PINK
  if (Math.hypot(rx - RING_A, ry) < DOT_R) color = CYAN
  return color
}

// Brilho neon ao redor das formas.
function glow(x, y) {
  const [rx, ry] = toRing(x, y)
  const dRing = Math.max(0, ringDistance(rx, ry) - RING_HALF_WIDTH)
  const dPlanet = Math.max(0, Math.hypot(x - 32, y - 32) - PLANET_R)
  const ringGlow = lerp(PINK, CYAN, clamp01((rx + RING_A) / (2 * RING_A))).map((c) => c * 0.45 * Math.exp(-dRing / 2.2))
  const planetGlow = VIOLET.map((c) => c * 0.35 * Math.exp(-dPlanet / 3.5))
  return ringGlow.map((c, i) => c + planetGlow[i])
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
      const bgVignette = 1 + 0.6 * Math.exp(-Math.hypot(lx - 32, ly - 26) / 22)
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
