import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type IsValidConnection,
  type OnNodeDrag,
  type XYPosition,
  useOnViewportChange
} from '@xyflow/react'
import { Composer } from '../composer/Composer'
import { Icon } from '../components/Icon'
import { Logo } from '../components/Logo'
import { useThemeColors } from '../components/theme'
import { useWorkspace, type AppNode } from '../store/workspace'
import { ActivityPanel } from './ActivityPanel'
import { BandNode } from './BandNode'
import { BoardNode } from './BoardNode'
import { FlowEditor } from './FlowEditor'
import { SaveTeamDialog } from './SaveTeamDialog'
import { CommandPalette } from './CommandPalette'
import { BrainPanel } from './BrainPanel'
import { EconomyPanel } from './EconomyPanel'
import { TeamPanel } from './TeamPanel'
import { TeamsDialog } from './TeamsDialog'
import { DrawLayer } from './DrawLayer'
import { DrawTools } from './DrawTools'
import { FileNode } from './FileNode'
import { FocusView } from './FocusView'
import { GuardPrompt } from './GuardPrompt'
import { PartituraExportDialog, PartituraImportDialog, startImport } from './PartituraDialogs'
import { PortalNode } from './PortalNode'
import { ShapeNode } from './ShapeNode'
import { confirmRemove, focusTerminal, nodesInsideGroup } from './actions'
import { GroupNode } from './GroupNode'
import { NeonEdge } from './NeonEdge'
import { NewAgentDialog } from './NewAgentDialog'
import { NoteNode } from './NoteNode'
import { TerminalNode } from './TerminalNode'
import { Toolbar } from './Toolbar'
import { useShortcuts } from './useShortcuts'

// "frame" e não "group": o React Flow já tem um tipo "group" com estilo próprio
const nodeTypes = {
  terminal: TerminalNode,
  note: NoteNode,
  frame: GroupNode,
  portal: PortalNode,
  shape: ShapeNode,
  board: BoardNode,
  band: BandNode,
  file: FileNode
}

// Quem pode ser ligado a quem: terminais com terminais, notas, portals e quadros
const CONNECTABLE = new Set([
  'terminal-terminal',
  'note-terminal',
  'portal-terminal',
  'board-terminal',
  // Banda: ligar a ela é ligar a todos os membros
  'band-terminal',
  'band-note',
  'band-portal',
  'band-board',
  // Arquivo: o agente ligado vê o caminho no spacepart list
  'file-terminal',
  'band-file'
])
const edgeTypes = { neon: NeonEdge }

// Cor com transparência (as cores do tema vêm como #rrggbb)
const alpha = (hex: string, a: number): string => `color-mix(in srgb, ${hex} ${Math.round(a * 100)}%, transparent)`

interface PaneMenu {
  screen: XYPosition
  flow: XYPosition
}

// Ao arrastar um grupo: posição inicial do grupo e dos nós que estavam dentro dele
interface GroupDrag {
  groupId: string
  origin: XYPosition
  children: Map<string, XYPosition>
}

export function Canvas(): React.JSX.Element {
  return (
    <ReactFlowProvider>
      <CanvasInner />
    </ReactFlowProvider>
  )
}

function CanvasInner(): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
  const { nodes, edges, viewport, onNodesChange, onEdgesChange, onConnect, setViewport, setPositions } = useWorkspace()
  const colors = useThemeColors(useWorkspace((s) => s.prefs.theme))

  // Membros de uma banda ficam escondidos: as ligações deles são desenhadas a partir da banda
  // (mesmo id, então selecionar e apagar continuam valendo); as de dentro da banda não aparecem.
  const displayEdges = useMemo(() => {
    const bandOfMember = new Map<string, string>()
    for (const n of nodes) if (n.type === 'band') for (const m of n.data.members) bandOfMember.set(m, n.id)
    if (bandOfMember.size === 0) return edges
    return edges.flatMap((e) => {
      const source = bandOfMember.get(e.source) ?? e.source
      const target = bandOfMember.get(e.target) ?? e.target
      if (source === target) return []
      return source === e.source && target === e.target ? [e] : [{ ...e, source, target }]
    })
  }, [nodes, edges])
  const [menu, setMenu] = useState<PaneMenu | null>(null)
  const groupDrag = useRef<GroupDrag | null>(null)
  const spaceRef = useRef<HTMLDivElement>(null)

  // Zoom atual como variável CSS: textos que devem ter tamanho fixo na tela (cartões dos
  // agentes no zoom baixo) se dividem por ele.
  const setZoomVar = useCallback((zoom: number) => {
    spaceRef.current?.style.setProperty('--canvas-zoom', String(zoom))
  }, [])
  useEffect(() => setZoomVar(viewport.zoom), [setZoomVar]) // eslint-disable-line react-hooks/exhaustive-deps
  useOnViewportChange({ onChange: (vp) => setZoomVar(vp.zoom) })
  useShortcuts()

  // Clique na notificação do Windows: vai até o terminal que parou
  useEffect(
    () =>
      window.spacepart.app.onFocusNode((id) => {
        if (useWorkspace.getState().nodes.some((n) => n.id === id)) focusTerminal(rf, id)
      }),
    [rf]
  )

  const isValidConnection: IsValidConnection<Edge> = useCallback((c: Connection | Edge) => {
    if (c.source === c.target) return false
    const byId = new Map(useWorkspace.getState().nodes.map((n) => [n.id, n.type]))
    const pair = [byId.get(c.source), byId.get(c.target)].sort().join('-')
    return CONNECTABLE.has(pair)
  }, [])

  const onNodeDragStart: OnNodeDrag<AppNode> = useCallback((_e, node) => {
    if (node.type !== 'frame') return
    const all = useWorkspace.getState().nodes
    // Nós selecionados já são arrastados pelo React Flow
    const inside = nodesInsideGroup(node, all).filter((n) => !n.selected)
    groupDrag.current = {
      groupId: node.id,
      origin: node.position,
      children: new Map(inside.map((n) => [n.id, n.position]))
    }
  }, [])

  const onNodeDrag: OnNodeDrag<AppNode> = useCallback(
    (_e, node) => {
      const drag = groupDrag.current
      if (!drag || drag.groupId !== node.id) return
      const dx = node.position.x - drag.origin.x
      const dy = node.position.y - drag.origin.y
      const moved = new Map<string, XYPosition>()
      for (const [id, p] of drag.children) moved.set(id, { x: p.x + dx, y: p.y + dy })
      setPositions(moved)
    },
    [setPositions]
  )

  // Arquivos arrastados do Explorador: em cima de um terminal, o caminho é digitado nele;
  // no canvas, viram nós de arquivo onde foram soltos.
  const onDrop = (e: React.DragEvent): void => {
    if (!e.dataTransfer.files.length) return
    e.preventDefault()
    const paths = [...e.dataTransfer.files].map((f) => window.spacepart.files.pathOf(f)).filter(Boolean)
    if (!paths.length) return
    // Partitura solta no canvas: abre para importar
    const partitura = paths.find((p) => p.toLowerCase().endsWith('.spacepart'))
    if (partitura) {
      void window.spacepart.partituras.read(partitura).then((text) => text && startImport(text, partitura))
      return
    }
    // Em cima do terminal, do cartão dele (canvas afastado) ou de uma banda (vai para quem está à vista)
    const target = e.target as HTMLElement
    const nodeId = target.closest<HTMLElement>('.react-flow__node')?.dataset.id
    const node = useWorkspace.getState().nodes.find((n) => n.id === nodeId)
    const terminalId =
      target.closest<HTMLElement>('[data-terminal-id]')?.dataset.terminalId ??
      (node?.type === 'terminal' ? node.id : node?.type === 'band' ? (node.data.active ?? node.data.members[0]) : undefined)
    if (terminalId) {
      window.spacepart.pty.write(terminalId, paths.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(' ') + ' ')
      return
    }
    useWorkspace.getState().addFiles(paths, rf.screenToFlowPosition({ x: e.clientX, y: e.clientY }))
  }

  const openMenu = (e: React.MouseEvent | MouseEvent): void => {
    e.preventDefault()
    const screen = { x: e.clientX, y: e.clientY }
    setMenu({ screen, flow: rf.screenToFlowPosition(screen) })
  }

  const menuAction = (action: (flow: XYPosition) => void) => () => {
    if (menu) action(menu.flow)
    setMenu(null)
  }

  return (
    <div
      className="space"
      ref={spaceRef}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'copy'
        }
      }}
      onDrop={onDrop}
    >
      <ReactFlow<AppNode>
        nodes={nodes}
        edges={displayEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={() => (groupDrag.current = null)}
        onBeforeDelete={async ({ nodes: doomed }) => confirmRemove(doomed.map((n) => n.id))}
        isValidConnection={isValidConnection}
        connectionMode={ConnectionMode.Loose}
        connectionLineStyle={{ stroke: colors.line, strokeWidth: 2 }}
        defaultViewport={viewport}
        onMoveEnd={(_, vp) => setViewport(vp)}
        onPaneContextMenu={openMenu}
        onPaneClick={() => setMenu(null)}
        onMoveStart={() => setMenu(null)}
        minZoom={0.15}
        maxZoom={1.5}
        deleteKeyCode={['Delete']}
        colorMode={colors.light ? 'light' : 'dark'}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color={colors.grid} />
        <StateMiniMap colors={colors} />
      </ReactFlow>

      <DrawLayer />
      {nodes.length === 0 && <EmptyState />}
      <DrawTools />
      <Toolbar />
      <FocusView />
      <FlowEditor />
      <GuardPrompt />
      <PartituraExportDialog />
      <PartituraImportDialog />
      <SaveTeamDialog />
      <Composer />
      <ActivityPanel />
      <TeamPanel />
      <EconomyPanel />
      <BrainPanel />
      <TeamsDialog />
      <NewAgentDialog />
      <CommandPalette />

      {menu && (
        <div className="menu context-menu" style={{ left: menu.screen.x, top: menu.screen.y }}>
          <button className="menu__item" onClick={menuAction((p) => useWorkspace.getState().openNewAgentDialog(p))}>
            Novo agente aqui
          </button>
          <button className="menu__item" onClick={menuAction((p) => useWorkspace.getState().addNote(p))}>
            Nova nota aqui
          </button>
          <button className="menu__item" onClick={menuAction((p) => useWorkspace.getState().addPortal(p))}>
            Novo portal aqui
          </button>
          <button className="menu__item" onClick={menuAction((p) => useWorkspace.getState().addBoard(p))}>
            Novo quadro de tarefas aqui
          </button>
          <button className="menu__item" onClick={menuAction((p) => useWorkspace.getState().addGroup(p))}>
            Novo grupo aqui
          </button>
          <div className="menu__divider" />
          <button className="menu__item" onClick={menuAction(() => useWorkspace.getState().setPaletteOpen(true))}>
            Paleta de comandos <span className="menu__hint">Ctrl+Shift+P</span>
          </button>
        </div>
      )}
    </div>
  )
}

// Minimapa colorido pelo estado de cada agente: trabalhando, esperando você ou parado
function StateMiniMap({ colors }: { colors: ReturnType<typeof useThemeColors> }): React.JSX.Element {
  const status = useWorkspace((s) => s.status)
  const attention = useWorkspace((s) => s.attention)
  const colorOf = (n: AppNode): string => {
    switch (n.type) {
      case 'terminal':
        return attention[n.id] ? colors.amber : status[n.id] === 'working' ? colors.cyan : colors.green
      case 'note':
        return colors.amber
      case 'frame':
        return colors.violet
      case 'portal':
        return colors.green
      case 'board':
        return colors.cyan
      case 'band':
        return colors.violet
      case 'file':
        return colors.dim
      default:
        return colors.dim
    }
  }
  const fill = (n: AppNode): string => {
    if (n.type === 'frame') return alpha(colors.violet, 0.08)
    if (n.type === 'shape') return alpha(colors.dim, 0.15)
    // Parado fica apagado; quem trabalha ou espera você aparece forte
    const strong = n.type === 'terminal' && (attention[n.id] || status[n.id] === 'working')
    return alpha(colorOf(n), strong ? 0.75 : 0.3)
  }
  return (
    <MiniMap
      pannable
      zoomable
      className="minimap"
      nodeColor={fill}
      nodeStrokeColor={(n) => (n.type === 'frame' ? alpha(colors.violet, 0.5) : colorOf(n))}
      nodeStrokeWidth={2}
      nodeBorderRadius={8}
      maskColor={colors.mask}
    />
  )
}

function EmptyState(): React.JSX.Element {
  const { openNewAgentDialog, setTeamsDialogOpen } = useWorkspace.getState()
  return (
    <div className="empty-state">
      <Logo className="empty-state__logo" />
      <h1 className="empty-state__title">Monte sua equipe de agentes</h1>
      <p className="empty-state__text">
        Cada agente roda no seu terminal. Ligue um ao outro e eles conversam, dividem tarefas e registram o
        progresso em notas.
      </p>
      <div className="empty-state__choices">
        <button className="choice choice--primary" onClick={() => setTeamsDialogOpen(true)}>
          <Icon name="team" size={26} />
          <span className="choice__title">Equipe pronta</span>
          <span className="choice__text">Líder, programador, revisor… já ligados e com papéis.</span>
        </button>
        <button className="choice" onClick={() => openNewAgentDialog()}>
          <Icon name="plus" size={26} />
          <span className="choice__title">Agente avulso</span>
          <span className="choice__text">Um Claude Code, OpenCode, Freebuff, Codex ou shell.</span>
        </button>
      </div>
      <p className="empty-state__keys">
        <kbd>Ctrl+Shift+T</kbd> novo agente · <kbd>Ctrl+Shift+N</kbd> nova nota · <kbd>Ctrl+Shift+P</kbd> todos os
        comandos
      </p>
    </div>
  )
}
