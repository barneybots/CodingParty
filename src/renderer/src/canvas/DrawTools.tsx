import { useState } from 'react'
import { NODE_COLORS } from '@shared/ipc'
import { Icon, type IconName } from '../components/Icon'
import { useWorkspace, type DrawTool } from '../store/workspace'

const TOOLS: { tool: DrawTool; icon: IconName; label: string }[] = [
  { tool: 'select', icon: 'cursor', label: 'Selecionar e mover (Esc)' },
  { tool: 'rect', icon: 'rect', label: 'Retângulo' },
  { tool: 'ellipse', icon: 'ellipse', label: 'Elipse' },
  { tool: 'arrow', icon: 'arrow', label: 'Seta' },
  { tool: 'pen', icon: 'pencil', label: 'Caneta' },
  { tool: 'text', icon: 'text', label: 'Texto' }
]

// Ferramentas de desenho, recolhidas num botão até serem usadas.
export function DrawTools(): React.JSX.Element {
  const tool = useWorkspace((s) => s.drawTool)
  const color = useWorkspace((s) => s.drawColor)
  const { setDrawTool, setDrawColor } = useWorkspace.getState()
  const [open, setOpen] = useState(false)
  // Com uma ferramenta ativa a barra fica aberta, para dar para trocar ou voltar à seleção
  const expanded = open || tool !== 'select'

  if (!expanded) {
    return (
      <div className="draw-tools draw-tools--collapsed">
        <button className="draw-tools__button" title="Desenhar" onClick={() => setOpen(true)}>
          <Icon name="pencil" size={17} />
        </button>
      </div>
    )
  }

  return (
    <div className="draw-tools">
      {TOOLS.map((t) => (
        <button
          key={t.tool}
          className={`draw-tools__button${tool === t.tool ? ' is-active' : ''}`}
          title={t.label}
          onClick={() => setDrawTool(t.tool)}
        >
          <Icon name={t.icon} size={17} />
        </button>
      ))}
      <span className="draw-tools__divider" />
      {NODE_COLORS.map((c) => (
        <button
          key={c}
          className={`draw-tools__color${c === color ? ' is-active' : ''}`}
          style={{ background: c }}
          title="Cor dos próximos desenhos"
          onClick={() => setDrawColor(c)}
        />
      ))}
      <span className="draw-tools__divider" />
      <button
        className="draw-tools__button"
        title="Recolher"
        onClick={() => {
          setDrawTool('select')
          setOpen(false)
        }}
      >
        <Icon name="chevronLeft" size={17} />
      </button>
    </div>
  )
}
