import { useReactFlow, useViewport } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { NODE_COLORS } from '@shared/ipc'
import { Icon, type IconName } from '../components/Icon'
import { motionOn } from '../motion'
import { useWorkspace, type AppNode } from '../store/workspace'
import { addTreeFromPicker, alignSelection, confirmRemove, currentTerminalId, fitAll, focusNode, openFocus, tidySelection, viewportCenter } from './actions'
import { openMesaForGroup, openMesaSmart } from './MesaView'
import { UsageButton } from './UsagePanel'
import { useT } from '../i18n'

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
  const { t } = useT()
  const rf = useReactFlow<AppNode>()
  const ws = useWorkspace.getState()
  const hasSelection = useWorkspace((s) => s.nodes.some((n) => n.selected && n.type !== 'frame'))

  return (
    <div className="toolbar">
      <button className="toolbar__button toolbar__button--primary" data-tip={`${t('shell.toolbar.newAgent')} · Ctrl+Shift+T`} onClick={() => ws.openNewAgentDialog()}>
        <Icon name="plus" size={16} /> {t('common.agent')}
      </button>
      <ToolButton icon="team" title={t('shell.toolbar.readyTeam')} onClick={() => ws.setTeamsDialogOpen(true)} />
      <ToolButton icon="note" title={`${t('shell.toolbar.newNote')} · Ctrl+Shift+N`} onClick={() => ws.addNote(viewportCenter(rf))} />
      <ToolButton
        icon="group"
        title={hasSelection ? `${t('shell.toolbar.groupSelection')} · Ctrl+Shift+G` : t('shell.toolbar.newGroupHint')}
        onClick={() => (hasSelection ? ws.groupSelection() : ws.addGroup(viewportCenter(rf)))}
      />
      <ToolButton icon="globe" title={t('shell.toolbar.newPortal')} onClick={() => ws.addPortal(viewportCenter(rf))} />
      <ToolButton icon="board" title={t('shell.toolbar.newBoard')} onClick={() => ws.addBoard(viewportCenter(rf))} />
      <ToolButton icon="image" title={t('shell.toolbar.newGenerator')} onClick={() => ws.addGenerator(viewportCenter(rf))} />
      <ToolButton icon="tree" title={t('shell.toolbar.newTree')} onClick={() => void addTreeFromPicker(viewportCenter(rf))} />
      <span className="toolbar__divider" />
      <ToolButton icon="mesa" title={`${t('shell.toolbar.openMesaGrid')} · Ctrl+Shift+M`} onClick={() => openMesaSmart(currentTerminalId())} />
      <ToolButton icon="search" title={`${t('shell.toolbar.palette')} · Ctrl+Shift+P`} onClick={() => ws.setPaletteOpen(true)} />
    </div>
  )
}

// Zoom no canto inferior direito, logo abaixo do minimapa
export function ZoomBar(): React.JSX.Element {
  const { t } = useT()
  const rf = useReactFlow<AppNode>()
  const { zoom } = useViewport()
  const minimapOpen = useWorkspace((s) => s.prefs.minimapOpen)

  return (
    <div className="toolbar zoombar">
      <ToolButton icon="minus" title={t('shell.zoom.out')} tipAbove onClick={() => rf.zoomOut({ duration: motionOn() ? 200 : 0 })} />
      <button className="toolbar__zoom" data-tip={t('shell.zoom.reset')} data-tip-pos="top" onClick={() => rf.zoomTo(1, { duration: motionOn() ? 200 : 0 })}>
        {Math.round(zoom * 100)}%
      </button>
      <ToolButton icon="plus" title={t('shell.zoom.in')} tipAbove onClick={() => rf.zoomIn({ duration: motionOn() ? 200 : 0 })} />
      <ToolButton icon="fit" title={`${t('shell.zoom.overview')} · Ctrl+Shift+0`} tipAbove onClick={() => fitAll(rf)} />
      <span className="toolbar__divider" />
      <button
        className={`toolbar__icon${minimapOpen ? ' is-active' : ''}`}
        data-tip={minimapOpen ? t('shell.zoom.hideMinimap') : t('shell.zoom.showMinimap')}
        data-tip-pos="top"
        aria-label={t('shell.zoom.minimap')}
        aria-pressed={minimapOpen}
        onClick={() => useWorkspace.getState().setPrefs({ minimapOpen: !minimapOpen })}
      >
        <Icon name="map" size={17} />
      </button>
      <ToolButton icon="layers" title={t('shell.floors3d')} tipAbove onClick={() => useWorkspace.getState().setFloorsOverviewOpen(true)} />
      <span className="toolbar__divider" />
      <UsageButton />
    </div>
  )
}

// Segunda linha da barra de cima, só com algo selecionado: as ações daquela seleção
// (escrever, abrir na Mesa, arrumar, alinhar, agrupar, cor e apagar)
export function SelectionBar(): React.JSX.Element | null {
  const { t } = useT()
  const rf = useReactFlow<AppNode>()
  const selected = useWorkspace(useShallow((s) => s.nodes.filter((n) => n.selected && !n.hidden)))
  const mesaOpen = useWorkspace((s) => Boolean(s.mesa))
  if (!selected.length || mesaOpen) return null
  const ws = useWorkspace.getState()
  const ids = selected.map((n) => n.id)
  const terminals = selected.filter((n) => n.type === 'terminal')
  const groups = selected.filter((n) => n.type === 'frame')
  const colorable = selected.filter((n) => n.type === 'frame' || n.type === 'note')
  const single = selected.length === 1 ? selected[0] : null
  const loose = selected.filter((n) => n.type !== 'frame')
  const remove = async (): Promise<void> => {
    if (await confirmRemove(ids)) ws.removeNodes(ids)
  }
  const label =
    selected.length === 1
      ? String(single?.data.title ?? '')
      : t('shell.selection.count', { n: selected.length })

  return (
    <div className="selection-bar" role="toolbar" aria-label={t('shell.selection.actions')}>
      <span className="selection-bar__label">{label}</span>
      <span className="toolbar__divider" />
      {(terminals.length === 1 || (single?.type === 'frame' && groups.length === 1)) && (
        <ToolButton icon="pencil" title={t('shell.selection.compose')} onClick={() => ws.openComposer(single?.id ?? terminals[0].id)} />
      )}
      {terminals.length === 1 && single?.type === 'terminal' && (
        <ToolButton icon="focus" title={`${t('shell.selection.openLarge')} · Ctrl+Shift+F`} onClick={() => openFocus(single.id)} />
      )}
      {(terminals.length > 1 || groups.length === 1) && (
        <ToolButton
          icon="mesa"
          title={`${t('shell.openInMesa')} · Ctrl+Shift+M`}
          onClick={() => (groups.length === 1 && terminals.length < 2 ? openMesaForGroup(groups[0].id) : openMesaSmart())}
        />
      )}
      {single && <ToolButton icon="target" title={`${t('shell.selection.goTo')} · Ctrl+Shift+1`} onClick={() => focusNode(rf, single.id)} />}
      {loose.length > 1 && (
        <>
          <ToolButton icon="tidy" title={t('shell.selection.tidy')} onClick={() => tidySelection(loose.map((n) => n.id))} />
          <ToolButton icon="align-top" title={t('shell.selection.alignTop')} onClick={() => alignSelection(loose.map((n) => n.id), 'top')} />
          <ToolButton icon="align-left" title={t('shell.selection.alignLeft')} onClick={() => alignSelection(loose.map((n) => n.id), 'left')} />
          <ToolButton icon="group" title={`${t('shell.selection.group')} · Ctrl+Shift+G`} onClick={() => ws.groupSelection()} />
        </>
      )}
      {terminals.length > 1 && (
        <ToolButton icon="team" title={`${t('shell.selection.band')} · Ctrl+Shift+B`} onClick={() => ws.createBand(terminals.map((n) => n.id))} />
      )}
      {colorable.length > 0 && (
        <span className="selection-bar__colors">
          {NODE_COLORS.map((c) => (
            <button
              key={c}
              className="selection-bar__swatch"
              style={{ background: c }}
              aria-label={t('shell.selection.color')}
              onClick={() => colorable.forEach((n) => ws.setGroupColor(n.id, c))}
            />
          ))}
        </span>
      )}
      <span className="toolbar__divider" />
      <ToolButton icon="trash" title={`${t('shell.delete')} · Delete`} onClick={remove} />
    </div>
  )
}
