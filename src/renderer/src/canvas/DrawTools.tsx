import { useState } from 'react'
import { NODE_COLORS } from '@shared/ipc'
import { Icon, type IconName } from '../components/Icon'
import type { Key } from '@shared/i18n'
import { useWorkspace, type DrawTool } from '../store/workspace'
import { useT } from '../i18n'

const TOOLS: { tool: DrawTool; icon: IconName; labelKey: Key }[] = [
  { tool: 'select', icon: 'cursor', labelKey: 'shell.draw.select' },
  { tool: 'rect', icon: 'rect', labelKey: 'shell.draw.rect' },
  { tool: 'ellipse', icon: 'ellipse', labelKey: 'shell.draw.ellipse' },
  { tool: 'arrow', icon: 'arrow', labelKey: 'shell.draw.arrow' },
  { tool: 'pen', icon: 'pencil', labelKey: 'shell.draw.pen' },
  { tool: 'text', icon: 'text', labelKey: 'shell.draw.text' }
]

// Ferramentas de desenho, recolhidas num botão até serem usadas.
export function DrawTools(): React.JSX.Element {
  const { t } = useT()
  const tool = useWorkspace((s) => s.drawTool)
  const color = useWorkspace((s) => s.drawColor)
  const { setDrawTool, setDrawColor } = useWorkspace.getState()
  const [open, setOpen] = useState(false)
  // Com uma ferramenta ativa a barra fica aberta, para dar para trocar ou voltar à seleção
  const expanded = open || tool !== 'select'

  if (!expanded) {
    return (
      <div className="draw-tools draw-tools--collapsed">
        <button className="draw-tools__button" title={t('shell.palette.group.draw')} onClick={() => setOpen(true)}>
          <Icon name="pencil" size={17} />
        </button>
      </div>
    )
  }

  return (
    <div className="draw-tools">
      {TOOLS.map((item) => (
        <button
          key={item.tool}
          className={`draw-tools__button${tool === item.tool ? ' is-active' : ''}`}
          title={t(item.labelKey)}
          onClick={() => setDrawTool(item.tool)}
        >
          <Icon name={item.icon} size={17} />
        </button>
      ))}
      <span className="draw-tools__divider" />
      {NODE_COLORS.map((c) => (
        <button
          key={c}
          className={`draw-tools__color${c === color ? ' is-active' : ''}`}
          style={{ background: c }}
          title={t('shell.draw.color')}
          onClick={() => setDrawColor(c)}
        />
      ))}
      <span className="draw-tools__divider" />
      <button
        className="draw-tools__button"
        title={t('shell.draw.collapse')}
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
