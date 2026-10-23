import { useEffect, useRef, useState } from 'react'
import { useReactFlow, type XYPosition } from '@xyflow/react'
import { useWorkspace, type AppNode } from '../store/workspace'

const MIN_SIZE = 16
const CLICK_SIZE = { rect: { width: 180, height: 110 }, ellipse: { width: 160, height: 110 }, text: { width: 240, height: 64 } }

interface Stroke {
  start: XYPosition
  current: XYPosition
  // Caneta: todos os pontos, na tela
  points: XYPosition[]
}

// Camada por cima do canvas enquanto uma ferramenta de desenho está ativa: captura o mouse,
// mostra uma prévia e, ao soltar, cria o desenho em coordenadas do canvas.
export function DrawLayer(): React.JSX.Element | null {
  const rf = useReactFlow<AppNode>()
  const tool = useWorkspace((s) => s.drawTool)
  const color = useWorkspace((s) => s.drawColor)
  const { addShape, setDrawTool } = useWorkspace.getState()
  const [stroke, setStroke] = useState<Stroke | null>(null)
  const layerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (tool === 'select') return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setDrawTool('select')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tool, setDrawTool])

  if (tool === 'select') return null

  // Coordenadas relativas à camada (a prévia é desenhada nela)
  const local = (e: React.PointerEvent): XYPosition => {
    const r = layerRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const toFlow = (p: XYPosition): XYPosition => {
    const r = layerRef.current!.getBoundingClientRect()
    return rf.screenToFlowPosition({ x: p.x + r.left, y: p.y + r.top })
  }

  const finish = (s: Stroke): void => {
    const a = toFlow(s.start)
    const b = toFlow(s.current)
    const dragged = Math.hypot(s.current.x - s.start.x, s.current.y - s.start.y) > 6

    if (tool === 'text' || (!dragged && (tool === 'rect' || tool === 'ellipse'))) {
      const size = CLICK_SIZE[tool]
      addShape(tool, { x: a.x, y: a.y, ...size })
    } else if (tool === 'rect' || tool === 'ellipse') {
      addShape(tool, {
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        width: Math.max(Math.abs(b.x - a.x), MIN_SIZE),
        height: Math.max(Math.abs(b.y - a.y), MIN_SIZE)
      })
    } else if (dragged) {
      // Seta e caneta: caixa em volta dos pontos, com os pontos guardados de 0 a 1 dentro dela
      const flowPoints = tool === 'arrow' ? [a, b] : s.points.map(toFlow)
      const xs = flowPoints.map((p) => p.x)
      const ys = flowPoints.map((p) => p.y)
      let [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      if (maxX - minX < MIN_SIZE) [minX, maxX] = [(minX + maxX) / 2 - MIN_SIZE / 2, (minX + maxX) / 2 + MIN_SIZE / 2]
      if (maxY - minY < MIN_SIZE) [minY, maxY] = [(minY + maxY) / 2 - MIN_SIZE / 2, (minY + maxY) / 2 + MIN_SIZE / 2]
      const points = flowPoints.map((p): [number, number] => [(p.x - minX) / (maxX - minX), (p.y - minY) / (maxY - minY)])
      addShape(tool, { x: minX, y: minY, width: maxX - minX, height: maxY - minY }, points)
    }
    // A caneta continua ativa para vários traços; as outras ferramentas voltam para a seleção
    if (tool !== 'pen') setDrawTool('select')
  }

  const preview = stroke && (() => {
    const { start: a, current: b } = stroke
    const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) }
    switch (tool) {
      case 'rect':
        return <rect {...box} rx={10} />
      case 'ellipse':
        return <ellipse cx={box.x + box.width / 2} cy={box.y + box.height / 2} rx={box.width / 2} ry={box.height / 2} />
      case 'arrow':
        return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      case 'pen':
        return <polyline points={stroke.points.map((p) => `${p.x},${p.y}`).join(' ')} />
      default:
        return null
    }
  })()

  return (
    <div
      ref={layerRef}
      className={`draw-layer draw-layer--${tool}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        const p = local(e)
        setStroke({ start: p, current: p, points: [p] })
      }}
      onPointerMove={(e) => {
        if (!stroke) return
        const p = local(e)
        setStroke({ ...stroke, current: p, points: tool === 'pen' ? [...stroke.points, p] : stroke.points })
      }}
      onPointerUp={() => {
        if (stroke) finish(stroke)
        setStroke(null)
      }}
    >
      <svg className="draw-layer__preview" style={{ '--shape-color': color } as React.CSSProperties}>
        {preview}
      </svg>
    </div>
  )
}
