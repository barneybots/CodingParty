import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  type Connection,
  type Edge,
  type IsValidConnection,
  type NodePositionChange,
  type OnNodesChange,
  type OnNodeDrag,
  type XYPosition,
  useOnViewportChange,
  ViewportPortal
} from '@xyflow/react'
import { Composer } from '../composer/Composer'
import { Icon } from '../components/Icon'
import { Logo } from '../components/Logo'
import { useThemeColors } from '../components/theme'
import { MOTION, motionOn, seatNodes } from '../motion'
import { nodeSize, useWorkspace, type AppNode } from '../store/workspace'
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
import { Dashboard } from './Dashboard'
import { FloorsOverview } from './FloorsOverview'
import { FocusView } from './FocusView'
import { MesaView } from './MesaView'
import { GeneratorNode } from './GeneratorNode'
import { GuardPrompt } from './GuardPrompt'
import { PartituraExportDialog, PartituraImportDialog, startImport } from './PartituraDialogs'
import { PortalNode } from './PortalNode'
import { ShapeNode } from './ShapeNode'
import { snapBox, unionBox, type Guide } from './snap'
import { addTreeFromPicker, confirmRemove, focusNode, focusTerminal, nodesInsideGroup, registerFlow } from './actions'
import { GroupNode } from './GroupNode'
import { NeonEdge, RopeConnectionLine } from './NeonEdge'
import { NewAgentDialog } from './NewAgentDialog'
import { NoteNode } from './NoteNode'
import { TerminalNode } from './TerminalNode'
import { TreeNode } from './TreeNode'
import { SelectionBar, Toolbar, ZoomBar } from './Toolbar'
import { useShortcuts } from './useShortcuts'
import { useT } from '../i18n'

// "frame" e não "group": o React Flow já tem um tipo "group" com estilo próprio
const nodeTypes = {
  terminal: TerminalNode,
  note: NoteNode,
  frame: GroupNode,
  portal: PortalNode,
  shape: ShapeNode,
  board: BoardNode,
  band: BandNode,
  file: FileNode,
  generator: GeneratorNode,
  tree: TreeNode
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
  'band-file',
  // Gerador de imagens: o agente ligado gera com spacepart gerar
  'generator-terminal',
  'band-generator',
  // Árvore de arquivos: o agente ligado vê a pasta no spacepart list; os arquivos postos no canvas
  // a partir dela ficam ligados a ela
  'terminal-tree',
  'band-tree',
  'file-tree'
])
const edgeTypes = { neon: NeonEdge }

// Distância (em pixels na tela) em que um nó arrastado encaixa no alinhamento de outro
const SNAP_DISTANCE = 8
// Camada das ligações: abaixo dos grupos (zIndex -1, ver withNodeDefaults) e dos outros nós
const EDGE_Z = -2
// Abaixo deste zoom os nós ganham etiquetas legíveis (ver .node-tag)
const FAR_ZOOM = 0.75
// Perto de 100% o zoom encaixa em 100%, onde a letra do terminal fica nítida
const ZOOM_SNAP = 0.06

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
  const colors = useThemeColors()
  const minimapOpen = useWorkspace((s) => s.prefs.minimapOpen)
  const { t } = useT()

  // Membros de uma banda ficam escondidos: as ligações deles são desenhadas a partir da banda
  // (mesmo id, então selecionar e apagar continuam valendo); as de dentro da banda não aparecem.
  //
  // As ligações ficam numa camada abaixo dos grupos (EDGE_Z): os cabos pendem e passavam por
  // cima do cabeçalho do grupo, roubando o clique de arrastar. O corpo do grupo deixa o clique
  // passar, então os cabos continuam clicáveis por dentro dele.
  const displayEdges = useMemo(() => {
    const bandOfMember = new Map<string, string>()
    for (const n of nodes) if (n.type === 'band') for (const m of n.data.members) bandOfMember.set(m, n.id)
    const shown =
      bandOfMember.size === 0
        ? edges
        : edges.flatMap((e) => {
            const source = bandOfMember.get(e.source) ?? e.source
            const target = bandOfMember.get(e.target) ?? e.target
            if (source === target) return []
            return source === e.source && target === e.target ? [e] : [{ ...e, source, target }]
          })
    return shown.map((e) => ({ ...e, zIndex: EDGE_Z }))
  }, [nodes, edges])
  const [menu, setMenu] = useState<PaneMenu | null>(null)
  const groupDrag = useRef<GroupDrag | null>(null)
  const spaceRef = useRef<HTMLDivElement>(null)

  // Zoom atual como variável CSS: textos que devem ter tamanho fixo na tela (as etiquetas dos
  // nós e dos grupos com o mapa afastado) se dividem por ele.
  const setZoomVar = useCallback((zoom: number) => {
    spaceRef.current?.style.setProperty('--canvas-zoom', String(zoom))
    // Abaixo de 75% a letra dos terminais fica pequena: aparecem as etiquetas em tamanho de tela
    spaceRef.current?.classList.toggle('is-far', zoom < FAR_ZOOM)
  }, [])
  useEffect(() => setZoomVar(viewport.zoom), [setZoomVar]) // eslint-disable-line react-hooks/exhaustive-deps
  useOnViewportChange({ onChange: (vp) => setZoomVar(vp.zoom) })
  useShortcuts()
  const inertia = useInertia(rf)
  useEffect(() => {
    registerFlow(rf)
    return () => registerFlow(null)
  }, [rf])

  const attentionTarget = useWorkspace((s) => s.attentionTarget)
  const lastAttentionTarget = useRef<typeof attentionTarget>(null)
  const nodesReady = useNodesInitialized()
  useEffect(() => {
    if (!attentionTarget || !nodesReady || lastAttentionTarget.current === attentionTarget ||
      useWorkspace.getState().workspaceId !== attentionTarget.workspaceId) return
    if (!rf.getNode(attentionTarget.nodeId)) return
    lastAttentionTarget.current = attentionTarget
    if (attentionTarget.taskId === undefined) {
      focusTerminal(rf, attentionTarget.nodeId)
    } else {
      const state = useWorkspace.getState()
      if (state.mesa) state.closeMesa()
      if (state.focused) state.setFocused(null)
      focusNode(rf, attentionTarget.nodeId)
    }
  }, [attentionTarget, nodesReady, rf])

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

  // Encaixe ao arrastar (ver snap.ts). Segurando Ctrl o movimento fica livre: o estado do Ctrl
  // vem do próprio evento do mouse e do teclado.
  const ctrlHeld = useRef(false)
  const dragging = useRef(false)
  const [guides, setGuides] = useState<Guide[]>([])
  // O que está sendo arrastado e se está encaixado: ao soltar num encaixe, o nó assenta
  const snapped = useRef(false)
  const moved = useRef<string[]>([])
  useEffect(() => {
    const track = (e: KeyboardEvent | MouseEvent): void => {
      ctrlHeld.current = e.ctrlKey
    }
    const types = ['keydown', 'keyup', 'pointerdown', 'pointermove', 'mousemove'] as const
    for (const type of types) window.addEventListener(type, track, true)
    return () => {
      for (const type of types) window.removeEventListener(type, track, true)
    }
  }, [])

  // Só durante um arraste com o mouse (mover com as setas não encaixa). O React Flow manda
  // a posição de novo ao soltar, sem o encaixe: ela passa por aqui também.
  const handleNodesChange: OnNodesChange<AppNode> = useCallback(
    (changes) => {
      const moves = changes.filter((c): c is NodePositionChange => c.type === 'position' && Boolean(c.position))
      if (!dragging.current || !moves.length) return onNodesChange(changes)
      const all = useWorkspace.getState().nodes
      const byId = new Map(all.map((n) => [n.id, n]))
      const moving = new Set([...moves.map((c) => c.id), ...(groupDrag.current?.children.keys() ?? [])])
      const boxes = moves.flatMap((c) => {
        const n = byId.get(c.id)
        return n ? [{ ...c.position!, ...nodeSize(n) }] : []
      })
      const others = all
        .filter((n) => !moving.has(n.id) && !n.hidden && n.type !== 'shape')
        .map((n) => ({ ...n.position, ...nodeSize(n) }))
        .filter((b) => b.width > 0 && b.height > 0)
      moved.current = moves.map((c) => c.id)
      if (ctrlHeld.current || !boxes.length || !others.length) {
        snapped.current = false
        setGuides((g) => (g.length ? [] : g))
        return onNodesChange(changes)
      }
      const snap = snapBox(unionBox(boxes), others, SNAP_DISTANCE / rf.getViewport().zoom)
      snapped.current = snap.guides.length > 0
      setGuides((g) => (JSON.stringify(g) === JSON.stringify(snap.guides) ? g : snap.guides))
      onNodesChange(
        changes.map((c) =>
          c.type === 'position' && c.position ? { ...c, position: { x: c.position.x + snap.dx, y: c.position.y + snap.dy } } : c
        )
      )
    },
    [onNodesChange, rf]
  )

  const onNodeDragStart: OnNodeDrag<AppNode> = useCallback((_e, node) => {
    dragging.current = true
    if (node?.type !== 'frame') return
    const all = useWorkspace.getState().nodes
    // Nós selecionados já são arrastados pelo React Flow
    const inside = nodesInsideGroup(node, all).filter((n) => !n.selected)
    groupDrag.current = {
      groupId: node.id,
      origin: node.position,
      children: new Map(inside.map((n) => [n.id, n.position]))
    }
  }, [])

  const onDragStop = useCallback(() => {
    if (snapped.current) seatNodes(moved.current)
    snapped.current = false
    dragging.current = false
    groupDrag.current = null
    setGuides([])
  }, [])

  const onNodeDrag: OnNodeDrag<AppNode> = useCallback(
    (_e, node) => {
      const drag = groupDrag.current
      if (!drag || drag.groupId !== node.id) return
      // Posição já encaixada (a que o React Flow passa aqui ainda é a de antes do encaixe)
      const position = useWorkspace.getState().nodes.find((n) => n.id === node.id)?.position ?? node.position
      const dx = position.x - drag.origin.x
      const dy = position.y - drag.origin.y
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
        onNodesChange={handleNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onDragStop}
        onSelectionDragStart={() => (dragging.current = true)}
        onSelectionDragStop={onDragStop}
        onBeforeDelete={async ({ nodes: doomed }) => confirmRemove(doomed.map((n) => n.id))}
        isValidConnection={isValidConnection}
        connectionMode={ConnectionMode.Loose}
        connectionLineComponent={RopeConnectionLine}
        defaultViewport={viewport}
        onMove={(event, vp) => inertia.track(event, vp)}
        onMoveEnd={(event, vp) => {
          setViewport(vp)
          inertia.release(event)
          // Só depois de um zoom da pessoa (os movimentos do app já vão para o lugar certo)
          if (event && vp.zoom !== 1 && Math.abs(vp.zoom - 1) < ZOOM_SNAP) {
            const pane = spaceRef.current?.getBoundingClientRect()
            if (!pane) return
            const center = rf.screenToFlowPosition({ x: pane.left + pane.width / 2, y: pane.top + pane.height / 2 })
            rf.setCenter(center.x, center.y, { zoom: 1, duration: motionOn() ? MOTION.fast : 0 })
          }
        }}
        onPaneContextMenu={openMenu}
        onPaneClick={() => setMenu(null)}
        onMoveStart={(event) => {
          setMenu(null)
          inertia.stop(event)
        }}
        minZoom={0.15}
        maxZoom={1.5}
        deleteKeyCode={['Delete']}
        colorMode={colors.light ? 'light' : 'dark'}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Lines} gap={28} lineWidth={1} color={colors.grid} />
        {minimapOpen && <StateMiniMap colors={colors} />}
        <SnapGuides guides={guides} />
      </ReactFlow>

      <DrawLayer />
      {nodes.length === 0 && <EmptyState />}
      <DrawTools />
      <Toolbar />
      <SelectionBar />
      <ZoomBar />
      <FocusView />
      <MesaView />
      <FloorsOverview />
      <Dashboard />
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
            {t('canvas.menu.newAgent')}
          </button>
          <button className="menu__item" onClick={menuAction((p) => useWorkspace.getState().addNote(p))}>
            {t('canvas.menu.newNote')}
          </button>
          <button className="menu__item" onClick={menuAction((p) => useWorkspace.getState().addPortal(p))}>
            {t('canvas.menu.newPortal')}
          </button>
          <button className="menu__item" onClick={menuAction((p) => useWorkspace.getState().addBoard(p))}>
            {t('canvas.menu.newBoard')}
          </button>
          <button className="menu__item" onClick={menuAction((p) => useWorkspace.getState().addGenerator(p))}>
            {t('canvas.menu.newGenerator')}
          </button>
          <button className="menu__item" onClick={menuAction((p) => void addTreeFromPicker(p))}>
            {t('canvas.menu.newTree')}
          </button>
          <button className="menu__item" onClick={menuAction((p) => useWorkspace.getState().addGroup(p))}>
            {t('canvas.menu.newGroup')}
          </button>
          <div className="menu__divider" />
          <button className="menu__item" onClick={menuAction(() => useWorkspace.getState().setPaletteOpen(true))}>
            {t('canvas.menu.palette')} <span className="menu__hint">Ctrl+Shift+P</span>
          </button>
        </div>
      )}
    </div>
  )
}

// Inércia ao arrastar o canvas: soltando com o mouse em movimento, a câmera continua deslizando
// e para devagar. Só para o arraste com o mouse (não para a roda, o zoom ou os movimentos do app).
const INERTIA_FRICTION = 0.92
const INERTIA_MIN_SPEED = 0.03
function useInertia(rf: ReturnType<typeof useReactFlow<AppNode>>): {
  track(event: MouseEvent | TouchEvent | null, vp: { x: number; y: number; zoom: number }): void
  release(event: MouseEvent | TouchEvent | null): void
  stop(event: MouseEvent | TouchEvent | null): void
} {
  const samples = useRef<{ x: number; y: number; t: number }[]>([])
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  return useMemo(() => {
    const dragging = (event: MouseEvent | TouchEvent | null): boolean =>
      Boolean(event && !(event instanceof WheelEvent) && /^(mouse|pointer|touch)/.test(event.type))
    return {
      track(event, vp) {
        if (!dragging(event)) return
        const now = performance.now()
        samples.current = [...samples.current.filter((p) => now - p.t < 90), { x: vp.x, y: vp.y, t: now }]
      },
      stop(event) {
        // Um novo arraste (ou um zoom da pessoa) segura a câmera onde está
        if (event) cancelAnimationFrame(frame.current)
        samples.current = []
      },
      release(event) {
        const pts = samples.current
        samples.current = []
        if (!dragging(event) || !motionOn() || pts.length < 2) return
        const a = pts[0]
        const b = pts[pts.length - 1]
        const dt = b.t - a.t
        if (dt <= 0 || performance.now() - b.t > 60) return
        let vx = (b.x - a.x) / dt
        let vy = (b.y - a.y) / dt
        let last = performance.now()
        const step = (now: number): void => {
          const elapsed = Math.min(40, now - last)
          last = now
          const vp = rf.getViewport()
          rf.setViewport({ x: vp.x + vx * elapsed, y: vp.y + vy * elapsed, zoom: vp.zoom })
          const decay = Math.pow(INERTIA_FRICTION, elapsed / 16)
          vx *= decay
          vy *= decay
          if (Math.hypot(vx, vy) > INERTIA_MIN_SPEED) frame.current = requestAnimationFrame(step)
          else useWorkspace.getState().setViewport(rf.getViewport())
        }
        frame.current = requestAnimationFrame(step)
      }
    }
  }, [rf])
}

// Minimapa colorido pelo estado de cada agente: quem trabalha aparece no destaque, quem espera
// você em âmbar; o resto fica em cinza.
function StateMiniMap({ colors }: { colors: ReturnType<typeof useThemeColors> }): React.JSX.Element {
  const status = useWorkspace((s) => s.status)
  const attention = useWorkspace((s) => s.attention)
  const { t } = useT()
  const colorOf = (n: AppNode): string => {
    if (n.type === 'terminal') return attention[n.id] ? colors.warning : status[n.id] === 'working' ? colors.accent : colors.muted
    return colors.dim
  }
  const fill = (n: AppNode): string => {
    if (n.type === 'frame' || n.type === 'band') return alpha(colors.dim, 0.08)
    if (n.type === 'shape') return alpha(colors.dim, 0.12)
    const strong = n.type === 'terminal' && (attention[n.id] || status[n.id] === 'working')
    return alpha(colorOf(n), strong ? 0.7 : 0.22)
  }
  return (
    <MiniMap
      pannable
      zoomable
      className="minimap"
      nodeColor={fill}
      nodeStrokeColor={(n) => (n.type === 'frame' || n.type === 'band' ? alpha(colors.dim, 0.5) : alpha(colorOf(n), 0.8))}
      nodeStrokeWidth={2}
      nodeBorderRadius={6}
      maskColor={colors.mask}
      ariaLabel={t('canvas.minimap')}
    />
  )
}

// Guias de alinhamento enquanto um nó é arrastado (em coordenadas do canvas)
function SnapGuides({ guides }: { guides: Guide[] }): React.JSX.Element | null {
  if (!guides.length) return null
  return (
    <ViewportPortal>
      {guides.map((g) => (
        <div
          key={`${g.axis}${g.pos}`}
          className={`snap-guide snap-guide--${g.axis}`}
          style={
            g.axis === 'x'
              ? { left: g.pos, top: g.from, height: g.to - g.from, transform: 'translateX(-50%)' }
              : { top: g.pos, left: g.from, width: g.to - g.from, transform: 'translateY(-50%)' }
          }
        />
      ))}
    </ViewportPortal>
  )
}

function EmptyState(): React.JSX.Element {
  const { openNewAgentDialog, setTeamsDialogOpen } = useWorkspace.getState()
  const { t } = useT()
  return (
    <div className="empty-state">
      <Logo className="empty-state__logo" />
      <h1 className="empty-state__title">{t('canvas.empty.title')}</h1>
      <p className="empty-state__text">{t('canvas.empty.text')}</p>
      <div className="empty-state__choices">
        <button className="choice choice--primary" onClick={() => setTeamsDialogOpen(true)}>
          <Icon name="team" size={26} />
          <span className="choice__title">{t('canvas.empty.teamTitle')}</span>
          <span className="choice__text">{t('canvas.empty.teamText')}</span>
        </button>
        <button className="choice" onClick={() => openNewAgentDialog()}>
          <Icon name="plus" size={26} />
          <span className="choice__title">{t('canvas.empty.agentTitle')}</span>
          <span className="choice__text">{t('canvas.empty.agentText')}</span>
        </button>
      </div>
      <p className="empty-state__keys">
        <kbd>Ctrl+Shift+T</kbd> {t('canvas.empty.keyAgent')} · <kbd>Ctrl+Shift+N</kbd> {t('canvas.empty.keyNote')} ·{' '}
        <kbd>Ctrl+Shift+P</kbd> {t('canvas.empty.keyCommands')}
      </p>
    </div>
  )
}
