// Encaixe ao arrastar, como no Obsidian Canvas: a caixa (ou a seleção inteira) encaixa nas
// bordas e nos centros dos outros nós quando chega perto, e guias mostram o alinhamento.

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

// Guia vertical (axis x, na posição x = pos, de y = from até y = to) ou horizontal (axis y)
export interface Guide {
  axis: 'x' | 'y'
  pos: number
  from: number
  to: number
}

// Esquerda, centro e direita (ou topo, meio e base) de uma caixa num eixo
const anchors = (start: number, size: number): number[] => [start, start + size / 2, start + size]

// Menor deslocamento (até o limite) que alinha alguma âncora da caixa com alguma dos outros
function bestShift(mine: number[], others: number[][], threshold: number): number | null {
  let best: number | null = null
  for (const theirs of others)
    for (const a of mine)
      for (const b of theirs) {
        const d = b - a
        if (Math.abs(d) <= threshold && (best === null || Math.abs(d) < Math.abs(best))) best = d
      }
  return best
}

// Linhas onde a caixa já encaixada coincide com outros nós, cobrindo do primeiro ao último alinhado
function guidesFor(box: Box, others: Box[], axis: 'x' | 'y'): Guide[] {
  const along = axis === 'x' ? (b: Box) => anchors(b.x, b.width) : (b: Box) => anchors(b.y, b.height)
  const span = axis === 'x' ? (b: Box): [number, number] => [b.y, b.y + b.height] : (b: Box): [number, number] => [b.x, b.x + b.width]
  const byPos = new Map<number, [number, number]>()
  for (const pos of along(box)) {
    for (const other of others) {
      if (!along(other).some((p) => Math.abs(p - pos) < 0.5)) continue
      const [a1, a2] = span(box)
      const [b1, b2] = span(other)
      const prev = byPos.get(pos) ?? [a1, a2]
      byPos.set(pos, [Math.min(prev[0], b1), Math.max(prev[1], b2)])
    }
  }
  return [...byPos].map(([pos, [from, to]]) => ({ axis, pos, from, to }))
}

// Onde a caixa vai parar e quais guias mostrar. threshold em unidades do canvas.
export function snapBox(box: Box, others: Box[], threshold: number): { dx: number; dy: number; guides: Guide[] } {
  const dx = bestShift(anchors(box.x, box.width), others.map((o) => anchors(o.x, o.width)), threshold) ?? 0
  const dy = bestShift(anchors(box.y, box.height), others.map((o) => anchors(o.y, o.height)), threshold) ?? 0
  const snapped = { ...box, x: box.x + dx, y: box.y + dy }
  return { dx, dy, guides: [...guidesFor(snapped, others, 'x'), ...guidesFor(snapped, others, 'y')] }
}

// Caixa que envolve várias (seleção arrastada junto)
export function unionBox(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  const right = Math.max(...boxes.map((b) => b.x + b.width))
  const bottom = Math.max(...boxes.map((b) => b.y + b.height))
  return { x, y, width: right - x, height: bottom - y }
}
