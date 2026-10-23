import { NEON_COLORS } from '@shared/ipc'
import { useWorkspace, type DrawTool } from '../store/workspace'

const TOOLS: { tool: DrawTool; icon: string; label: string }[] = [
  { tool: 'select', icon: '↖', label: 'Selecionar e mover (Esc)' },
  { tool: 'rect', icon: '▭', label: 'Retângulo' },
  { tool: 'ellipse', icon: '◯', label: 'Elipse' },
  { tool: 'arrow', icon: '↗', label: 'Seta' },
  { tool: 'pen', icon: '✎', label: 'Caneta' },
  { tool: 'text', icon: 'T', label: 'Texto' }
]

// Barra lateral com as ferramentas de desenho e a cor dos próximos desenhos.
export function DrawTools(): React.JSX.Element {
  const tool = useWorkspace((s) => s.drawTool)
  const color = useWorkspace((s) => s.drawColor)
  const { setDrawTool, setDrawColor } = useWorkspace.getState()

  return (
    <div className="draw-tools">
      {TOOLS.map((t) => (
        <button
          key={t.tool}
          className={`draw-tools__button${tool === t.tool ? ' is-active' : ''}`}
          title={t.label}
          onClick={() => setDrawTool(t.tool)}
        >
          {t.icon}
        </button>
      ))}
      <span className="draw-tools__divider" />
      {NEON_COLORS.map((c) => (
        <button
          key={c}
          className={`draw-tools__color${c === color ? ' is-active' : ''}`}
          style={{ background: c }}
          title="Cor dos próximos desenhos"
          onClick={() => setDrawColor(c)}
        />
      ))}
    </div>
  )
}
