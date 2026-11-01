import { useReactFlow, useViewport } from '@xyflow/react'
import { Icon, type IconName } from '../components/Icon'
import { motionOn } from '../motion'
import { useWorkspace, type AppNode } from '../store/workspace'
import { currentTerminalId, fitAll, viewportCenter } from './actions'
import { openMesaSmart } from './MesaView'

// A dica aparece logo abaixo (ou acima, nas barras de baixo) com o nome e o atalho
function ToolButton({ icon, title, onClick, tipAbove }: { icon: IconName; title: string; onClick(): void; tipAbove?: boolean }): React.JSX.Element {
  return (
    <button className="toolbar__icon" data-tip={title} data-tip-pos={tipAbove ? 'top' : undefined} aria-label={title} onClick={onClick}>
      <Icon name={icon} size={17} />
    </button>
  )
}

// Criar coisas no canvas: no alto, no meio
export function Toolbar(): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
  const ws = useWorkspace.getState()
  const hasSelection = useWorkspace((s) => s.nodes.some((n) => n.selected && n.type !== 'frame'))

  return (
    <div className="toolbar">
      <button className="toolbar__button toolbar__button--primary" data-tip="Novo agente · Ctrl+Shift+T" onClick={() => ws.openNewAgentDialog()}>
        <Icon name="plus" size={16} /> Agente
      </button>
      <ToolButton icon="team" title="Equipe pronta" onClick={() => ws.setTeamsDialogOpen(true)} />
      <ToolButton icon="note" title="Nova nota · Ctrl+Shift+N" onClick={() => ws.addNote(viewportCenter(rf))} />
      <ToolButton
        icon="group"
        title={hasSelection ? 'Agrupar a seleção · Ctrl+Shift+G' : 'Novo grupo (Ctrl+Shift+G agrupa a seleção)'}
        onClick={() => (hasSelection ? ws.groupSelection() : ws.addGroup(viewportCenter(rf)))}
      />
      <ToolButton icon="globe" title="Novo portal (página web)" onClick={() => ws.addPortal(viewportCenter(rf))} />
      <ToolButton icon="board" title="Novo quadro de tarefas (fluxo)" onClick={() => ws.addBoard(viewportCenter(rf))} />
      <ToolButton icon="image" title="Novo gerador de imagens (ComfyUI)" onClick={() => ws.addGenerator(viewportCenter(rf))} />
      <span className="toolbar__divider" />
      <ToolButton icon="mesa" title="Abrir na Mesa: agentes em grade, tamanho real · Ctrl+Shift+M" onClick={() => openMesaSmart(currentTerminalId())} />
      <ToolButton icon="search" title="Paleta de comandos · Ctrl+Shift+P" onClick={() => ws.setPaletteOpen(true)} />
    </div>
  )
}

// Zoom no canto inferior direito, logo abaixo do minimapa
export function ZoomBar(): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
  const { zoom } = useViewport()

  return (
    <div className="toolbar zoombar">
      <ToolButton icon="minus" title="Diminuir zoom" tipAbove onClick={() => rf.zoomOut({ duration: motionOn() ? 200 : 0 })} />
      <button className="toolbar__zoom" data-tip="Zoom 100%" data-tip-pos="top" onClick={() => rf.zoomTo(1, { duration: motionOn() ? 200 : 0 })}>
        {Math.round(zoom * 100)}%
      </button>
      <ToolButton icon="plus" title="Aumentar zoom" tipAbove onClick={() => rf.zoomIn({ duration: motionOn() ? 200 : 0 })} />
      <ToolButton icon="fit" title="Visão geral · Ctrl+Shift+0" tipAbove onClick={() => fitAll(rf)} />
    </div>
  )
}
