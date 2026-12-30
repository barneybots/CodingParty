// Gera build/icon.png (512 px) e build/icon.ico (16 a 256 px) com o rosto do pet do CodingParty, sem
// dependências. O desenho é o mesmo do app: src/shared/pet.ts. Uso: npm run icon
import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'
import { petHead, PET_TINY } from '../src/shared/pet.ts'

// Sem cor, como o visual do app desde a 1.0
const COLORS = { b: [0xed, 0xed, 0xef], s: [0x8a, 0x8a, 0x92], k: [0x0a, 0x0a, 0x0b], f: [0xff, 0xff, 0xff], h: [0x77, 0x77, 0x80], H: [0xdc, 0xdc, 0xe0], p: [0xff, 0xff, 0xff], d: [0x4a, 0x4a, 0x52] }
// Fundo do quadrado: o mesmo cinza das placas das barras de tarefas no estilo do macOS
const TILE = [0x33, 0x33, 0x33]

// Cabeça no meio de um quadro quadrado, com alguns confetes
function framed(rows, size, confetti) {
  const grid = Array.from({ length: size }, () => Array(size).fill('.'))
  const x0 = Math.floor((size - 21) / 2)
  const y0 = Math.floor((size - rows.length) / 2)
  rows.forEach((line, y) => [...line].forEach((cell, x) => cell !== '.' && (grid[y0 + y][x0 + x] = cell)))
  for (const [x, y] of confetti) grid[y][x] = 'd'
  return grid.map((line) => line.join(''))
}
// Um quadro por tamanho, para cada pixel do desenho cair inteiro na tela
const artFor = (size) => (size === 16 ? PET_TINY : size < 32 ? framed(petHead(), 24, []) : framed(petHead(), 32, size < 64 ? [] : [[7, 8], [11, 4], [25, 6], [5, 26], [26, 27], [4, 15]]))

function insideTile(px, py, size) {
  const radius = size * 0.22
  const cx = Math.min(Math.max(px, radius), size - radius)
  const cy = Math.min(Math.max(py, radius), size - radius)
  return Math.hypot(px - cx, py - cy) <= radius
}

const SAMPLES = 8 // por eixo: bordas suaves nos tamanhos que não são múltiplos do desenho

function render(size) {
  const art = artFor(size)
  const rgba = Buffer.alloc(size * size * 4)
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0]
      let hits = 0
      for (let i = 0; i < SAMPLES * SAMPLES; i++) {
        const x = px + ((i % SAMPLES) + 0.5) / SAMPLES
        const y = py + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES
        if (!insideTile(x, y, size)) continue
        const cell = art[Math.floor((y / size) * art.length)][Math.floor((x / size) * art.length)]
        const color = COLORS[cell] ?? TILE
        color.forEach((v, c) => (sum[c] += v))
        hits++
      }
      if (hits) rgba.set([...sum.map((v) => Math.round(v / hits)), Math.round((hits / SAMPLES ** 2) * 255)], (py * size + px) * 4)
    }
  }
  return rgba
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

// Formato clássico do .ico (de baixo para cima, com máscara). Barras e programas que leem o ícone por
// conta própria só entendem PNG no de 256.
function encodeBmp(size, rgba) {
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8) // imagem + máscara
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  const pixels = Buffer.alloc(size * size * 4)
  const maskRow = Math.ceil(size / 32) * 4
  const mask = Buffer.alloc(maskRow * size)
  for (let y = 0; y < size; y++) {
    const row = size - 1 - y
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * 4
      const to = (row * size + x) * 4
      pixels.set([rgba[from + 2], rgba[from + 1], rgba[from], rgba[from + 3]], to)
      if (!rgba[from + 3]) mask[row * maskRow + (x >> 3)] |= 0x80 >> (x & 7)
    }
  }
  return Buffer.concat([header, pixels, mask])
}

function encodeIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = 6 + images.length * 16
  const entries = images.map(({ size, data }) => {
    const e = Buffer.alloc(16)
    e[0] = size % 256 // 0 quer dizer 256
    e[1] = size % 256
    e.writeUInt16LE(1, 4)
    e.writeUInt16LE(32, 6)
    e.writeUInt32LE(data.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += data.length
    return e
  })
  return Buffer.concat([header, ...entries, ...images.map(({ data }) => data)])
}

mkdirSync('build', { recursive: true })
writeFileSync('build/icon.png', encodePng(512, render(512)))
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
writeFileSync('build/icon.ico', encodeIco(sizes.map((size) => ({ size, data: size === 256 ? encodePng(size, render(size)) : encodeBmp(size, render(size)) }))))
// O mesmo desenho com um pedaço do fundo um tom acima, que não se vê: para o Windows é outra imagem.
// É o que a janela entrega depois de aberta (ver src/main/index.ts).
const again = render(512)
for (let y = 8; y < 24; y++) for (let x = 240; x < 272; x++) again[(y * 512 + x) * 4] += 1
writeFileSync('build/window.png', encodePng(512, again))
console.log('build/icon.png, build/icon.ico e build/window.png gerados')
