import { useReactFlow, useViewport } from '@xyflow/react'
import { useWorkspace, type AppNode } from '../store/workspace'
import { fitAll, viewportCenter } from './actions'

export function Toolbar(): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
  const { zoom } = useViewport()
  const { openNewAgentDialog, addNote, addGroup, addPortal, groupSelection, setPaletteOpen } = useWorkspace.getState()
  const hasSelection = useWorkspace((s) => s.nodes.some((n) => n.selected && n.type !== 'frame'))

  return (
    <div className="toolbar">
      <button className="toolbar__button toolbar__button--primary" title="Ctrl+Shift+T" onClick={() => openNewAgentDialog()}>
        <span className="toolbar__plus">+</span> Agente
      </button>
      <button className="toolbar__button" title="Ctrl+Shift+N" onClick={() => addNote(viewportCenter(rf))}>
        <span className="toolbar__plus">+</span> Nota
      </button>
      <button
        className="toolbar__button"
        title={hasSelection ? 'Agrupar a seleção · Ctrl+Shift+G' : 'Novo grupo · Ctrl+Shift+G agrupa a seleção'}
        onClick={() => (hasSelection ? groupSelection() : addGroup(viewportCenter(rf)))}
      >
        <span className="toolbar__plus">+</span> Grupo
      </button>
      <button className="toolbar__button" title="Página web dentro do canvas" onClick={() => addPortal(viewportCenter(rf))}>
        <span className="toolbar__plus">+</span> Portal
      </button>
      <span className="toolbar__divider" />
      <button className="toolbar__button" title="Diminuir zoom" onClick={() => rf.zoomOut({ duration: 200 })}>
        −
      </button>
      <span className="toolbar__zoom">{Math.round(zoom * 100)}%</span>
      <button className="toolbar__button" title="Aumentar zoom" onClick={() => rf.zoomIn({ duration: 200 })}>
        +
      </button>
      <button className="toolbar__button" title="Ctrl+Shift+0" onClick={() => fitAll(rf)}>
        Visão geral
      </button>
      <span className="toolbar__divider" />
      <button className="toolbar__button" title="Paleta de comandos · Ctrl+Shift+P" onClick={() => setPaletteOpen(true)}>
        Comandos
      </button>
    </div>
  )
}
