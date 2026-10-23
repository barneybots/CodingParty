import { create } from 'zustand'
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type Viewport,
  type XYPosition
} from '@xyflow/react'
import {
  NEON_COLORS,
  type AgentKind,
  type GroupNodeData,
  type NoteNodeData,
  type Role,
  type SavedNode,
  type TerminalNodeData,
  type Topology,
  type WorkspaceFile,
  type WorkspaceMeta
} from '@shared/ipc'

export type TerminalFlowNode = Node<TerminalNodeData, 'terminal'>
export type NoteFlowNode = Node<NoteNodeData, 'note'>
export type GroupFlowNode = Node<GroupNodeData, 'frame'>
export type AppNode = TerminalFlowNode | NoteFlowNode | GroupFlowNode

export const TERMINAL_SIZE = { width: 640, height: 400 }
export const NOTE_SIZE = { width: 280, height: 220 }
export const GROUP_SIZE = { width: 760, height: 520 }
const GROUP_PADDING = 40
const GROUP_HEADER = 44
const PULSE_MS = 1400
const GAP = 40

interface Pulse {
  at: number
  from: string
}

interface DialogState {
  open: boolean
  // Centro do novo nó no canvas; sem valor, usa o centro da tela
  position?: XYPosition
}

export type AgentStatus = 'working' | 'idle'

interface WorkspaceState {
  workspaceId: string
  workspaces: WorkspaceMeta[]
  loaded: boolean
  name: string
  nodes: AppNode[]
  edges: Edge[]
  viewport: Viewport
  lastCwd?: string
  lastKind: AgentKind
  lastRoleId?: string
  drafts: Record<string, string>
  roles: Role[]

  // Estado de tela (não é salvo)
  pulses: Record<string, Pulse>
  status: Record<string, AgentStatus>
  attention: Record<string, true>
  newAgentDialog: DialogState
  composerTarget: string | null
  paletteOpen: boolean
  rolesDialogOpen: boolean

  hydrate(id: string, ws: WorkspaceFile | null, fallbackName: string): void
  toFile(): WorkspaceFile
  topology(): Topology
  setWorkspaces(list: WorkspaceMeta[]): void
  setName(name: string): void
  setRoles(roles: Role[]): void

  onNodesChange(changes: NodeChange<AppNode>[]): void
  onEdgesChange(changes: EdgeChange[]): void
  onConnect(c: Connection): void
  setViewport(v: Viewport): void
  setPositions(positions: Map<string, XYPosition>): void

  addTerminal(opts: { title: string; kind: AgentKind; cwd: string; roleId?: string; center: XYPosition }): string
  addNote(center: XYPosition): string
  addGroup(center: XYPosition): string
  groupSelection(): string | null
  removeNodes(ids: string[]): void
  renameNode(id: string, title: string): void
  setTerminalRole(id: string, roleId: string | undefined): void
  setGroupColor(id: string, color: string): void
  setNoteText(id: string, text: string): void
  appendNote(id: string, text: string): void
  setDraft(id: string, text: string): void

  pulse(from: string, to: string): void
  setStatus(id: string, status: AgentStatus, notify: boolean): void
  clearAttention(id: string): void

  openNewAgentDialog(position?: XYPosition): void
  closeNewAgentDialog(): void
  openComposer(targetId: string): void
  closeComposer(): void
  setPaletteOpen(open: boolean): void
  setRolesDialogOpen(open: boolean): void
}

const newId = (prefix: string): string => `${prefix}-${crypto.randomUUID().slice(0, 8)}`

export const nodeSize = (n: AppNode): { width: number; height: number } => ({
  width: n.width ?? n.measured?.width ?? 0,
  height: n.height ?? n.measured?.height ?? 0
})

// Nomes únicos: o nome é como os agentes se chamam na CLI.
function uniqueTitle(base: string, nodes: AppNode[], exceptId?: string): string {
  const taken = new Set(
    nodes.filter((n) => n.id !== exceptId).map((n) => n.data.title.trim().toLowerCase())
  )
  const clean = base.trim() || 'Sem nome'
  if (!taken.has(clean.toLowerCase())) return clean
  for (let i = 2; ; i++) {
    const candidate = `${clean} ${i}`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}

function nextDefaultTitle(prefix: string, nodes: AppNode[]): string {
  return uniqueTitle(`${prefix} ${nodes.filter((n) => n.data.title.startsWith(prefix)).length + 1}`, nodes)
}

export function defaultAgentTitle(nodes: AppNode[]): string {
  return nextDefaultTitle('Agente', nodes)
}

// Procura, em espiral a partir do centro pedido, um lugar onde o nó novo não cubra nenhum outro.
// Grupos não contam: um nó pode nascer dentro de um grupo. Devolve o canto superior esquerdo.
function freeSpot(center: XYPosition, size: { width: number; height: number }, nodes: AppNode[]): XYPosition {
  const rects = nodes
    .filter((n) => n.type !== 'frame')
    .map((n) => ({ ...n.position, ...nodeSize(n) }))
  const fits = (x: number, y: number): boolean =>
    rects.every(
      (r) =>
        x + size.width + GAP <= r.x ||
        r.x + r.width + GAP <= x ||
        y + size.height + GAP <= r.y ||
        r.y + r.height + GAP <= y
    )
  const origin = { x: center.x - size.width / 2, y: center.y - size.height / 2 }
  const stepX = (size.width + GAP) / 2
  const stepY = (size.height + GAP) / 2
  for (let ring = 0; ring <= 8; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue
        const x = origin.x + dx * stepX
        const y = origin.y + dy * stepY
        if (fits(x, y)) return { x, y }
      }
    }
  }
  return origin
}

// Grupos ficam atrás de tudo e só o cabeçalho arrasta.
function withNodeDefaults(n: SavedNode | AppNode): AppNode {
  return {
    ...n,
    dragHandle: '.node-drag',
    ...(n.type === 'frame' ? { zIndex: -1, className: 'group-wrapper' } : {})
  } as AppNode
}

function toSaved(n: AppNode): SavedNode {
  return { id: n.id, type: n.type, position: n.position, ...nodeSize(n), data: n.data }
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  workspaceId: '',
  workspaces: [],
  loaded: false,
  name: '',
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
  lastKind: 'claude',
  drafts: {},
  roles: [],
  pulses: {},
  status: {},
  attention: {},
  newAgentDialog: { open: false },
  composerTarget: null,
  paletteOpen: false,
  rolesDialogOpen: false,

  hydrate(id, ws, fallbackName) {
    set({
      loaded: true,
      workspaceId: id,
      name: ws?.name ?? fallbackName,
      viewport: ws?.viewport ?? { x: 0, y: 0, zoom: 1 },
      lastCwd: ws?.settings.lastCwd,
      lastKind: ws?.settings.lastKind ?? 'claude',
      lastRoleId: ws?.settings.lastRoleId,
      nodes: (ws?.nodes ?? []).map(withNodeDefaults),
      edges: (ws?.edges ?? []).map((e) => ({ ...e, type: 'neon' })),
      drafts: ws?.drafts ?? {},
      composerTarget: null,
      newAgentDialog: { open: false }
    })
  },

  toFile() {
    const s = get()
    return {
      version: 1,
      name: s.name,
      viewport: s.viewport,
      nodes: s.nodes.map(toSaved),
      edges: s.edges.map(({ id, source, target, sourceHandle, targetHandle }) => ({
        id,
        source,
        target,
        sourceHandle,
        targetHandle
      })),
      drafts: s.drafts,
      settings: { lastCwd: s.lastCwd, lastKind: s.lastKind, lastRoleId: s.lastRoleId }
    }
  },

  topology() {
    const { nodes, edges, roles } = get()
    const terminals: Topology['terminals'] = []
    const notes: Topology['notes'] = []
    for (const n of nodes) {
      if (n.type === 'terminal') {
        const role = roles.find((r) => r.id === n.data.roleId)?.name
        terminals.push({ id: n.id, title: n.data.title, kind: n.data.kind, role })
      } else if (n.type === 'note') {
        notes.push({ id: n.id, title: n.data.title, text: n.data.text })
      }
    }
    return { terminals, notes, edges: edges.map((e) => ({ a: e.source, b: e.target })) }
  },

  setWorkspaces(workspaces) {
    set({ workspaces })
  },

  setName(name) {
    const { workspaceId, workspaces } = get()
    set({ name, workspaces: workspaces.map((w) => (w.id === workspaceId ? { ...w, name } : w)) })
  },

  setRoles(roles) {
    set({ roles })
  },

  onNodesChange(changes) {
    const removed = changes.filter((c) => c.type === 'remove').map((c) => c.id)
    if (removed.length) get().removeNodes(removed)
    const rest = changes.filter((c) => c.type !== 'remove')
    if (rest.length) set({ nodes: applyNodeChanges(rest, get().nodes) })
  },

  onEdgesChange(changes) {
    set({ edges: applyEdgeChanges(changes, get().edges) })
  },

  onConnect(c) {
    if (!c.source || !c.target || c.source === c.target) return
    const already = get().edges.some(
      (e) =>
        (e.source === c.source && e.target === c.target) ||
        (e.source === c.target && e.target === c.source)
    )
    if (already) return
    set({ edges: addEdge({ ...c, id: newId('e'), type: 'neon' }, get().edges) })
  },

  setViewport(viewport) {
    set({ viewport })
  },

  setPositions(positions) {
    set({
      nodes: get().nodes.map((n) => {
        const p = positions.get(n.id)
        return p ? { ...n, position: p } : n
      })
    })
  },

  addTerminal({ title, kind, cwd, roleId, center }) {
    const id = newId('t')
    const node = withNodeDefaults({
      id,
      type: 'terminal',
      position: freeSpot(center, TERMINAL_SIZE, get().nodes),
      ...TERMINAL_SIZE,
      data: { title: uniqueTitle(title, get().nodes), kind, cwd, roleId }
    })
    set({ nodes: [...get().nodes, node], lastCwd: cwd, lastKind: kind, lastRoleId: roleId })
    return id
  },

  addNote(center) {
    const id = newId('n')
    const node = withNodeDefaults({
      id,
      type: 'note',
      position: freeSpot(center, NOTE_SIZE, get().nodes),
      ...NOTE_SIZE,
      data: { title: nextDefaultTitle('Nota', get().nodes), text: '' }
    })
    set({ nodes: [...get().nodes, node] })
    return id
  },

  addGroup(center) {
    const id = newId('g')
    const nodes = get().nodes
    const node = withNodeDefaults({
      id,
      type: 'frame',
      position: { x: center.x - GROUP_SIZE.width / 2, y: center.y - GROUP_SIZE.height / 2 },
      ...GROUP_SIZE,
      data: {
        title: nextDefaultTitle('Grupo', nodes),
        color: NEON_COLORS[nodes.filter((n) => n.type === 'frame').length % NEON_COLORS.length]
      }
    })
    // Grupos vão para o começo da lista para ficarem atrás dos outros nós
    set({ nodes: [node, ...nodes] })
    return id
  },

  // Cria um grupo em volta dos nós selecionados.
  groupSelection() {
    const nodes = get().nodes
    const selected = nodes.filter((n) => n.selected && n.type !== 'frame')
    if (selected.length === 0) return null
    const minX = Math.min(...selected.map((n) => n.position.x))
    const minY = Math.min(...selected.map((n) => n.position.y))
    const maxX = Math.max(...selected.map((n) => n.position.x + nodeSize(n).width))
    const maxY = Math.max(...selected.map((n) => n.position.y + nodeSize(n).height))
    const id = newId('g')
    const node = withNodeDefaults({
      id,
      type: 'frame',
      position: { x: minX - GROUP_PADDING, y: minY - GROUP_PADDING - GROUP_HEADER },
      width: maxX - minX + GROUP_PADDING * 2,
      height: maxY - minY + GROUP_PADDING * 2 + GROUP_HEADER,
      data: {
        title: nextDefaultTitle('Grupo', nodes),
        color: NEON_COLORS[nodes.filter((n) => n.type === 'frame').length % NEON_COLORS.length]
      }
    })
    set({ nodes: [node, ...nodes.map((n) => ({ ...n, selected: false }))] })
    return id
  },

  removeNodes(ids) {
    const gone = new Set(ids)
    const drafts = { ...get().drafts }
    for (const n of get().nodes) {
      if (!gone.has(n.id) || n.type !== 'terminal') continue
      window.spacepart.pty.kill(n.id)
      delete drafts[n.id]
    }
    set({
      nodes: get().nodes.filter((n) => !gone.has(n.id)),
      edges: get().edges.filter((e) => !gone.has(e.source) && !gone.has(e.target)),
      drafts,
      composerTarget: gone.has(get().composerTarget ?? '') ? null : get().composerTarget
    })
  },

  renameNode(id, title) {
    const nodes = get().nodes
    const unique = uniqueTitle(title, nodes, id)
    set({
      nodes: nodes.map((n) => (n.id === id ? ({ ...n, data: { ...n.data, title: unique } } as AppNode) : n))
    })
  },

  setTerminalRole(id, roleId) {
    set({
      nodes: get().nodes.map((n) =>
        n.id === id && n.type === 'terminal' ? { ...n, data: { ...n.data, roleId } } : n
      )
    })
  },

  setGroupColor(id, color) {
    set({
      nodes: get().nodes.map((n) => (n.id === id && n.type === 'frame' ? { ...n, data: { ...n.data, color } } : n))
    })
  },

  setNoteText(id, text) {
    set({
      nodes: get().nodes.map((n) => (n.id === id && n.type === 'note' ? { ...n, data: { ...n.data, text } } : n))
    })
  },

  appendNote(id, text) {
    const note = get().nodes.find((n): n is NoteFlowNode => n.id === id && n.type === 'note')
    if (!note) return
    get().setNoteText(id, note.data.text ? `${note.data.text}\n${text}` : text)
  },

  setDraft(id, text) {
    const drafts = { ...get().drafts }
    if (text) drafts[id] = text
    else delete drafts[id]
    set({ drafts })
  },

  pulse(from, to) {
    const edge = get().edges.find(
      (e) => (e.source === from && e.target === to) || (e.source === to && e.target === from)
    )
    if (!edge) return
    const at = Date.now()
    set({ pulses: { ...get().pulses, [edge.id]: { at, from } } })
    setTimeout(() => {
      if (get().pulses[edge.id]?.at !== at) return
      const { [edge.id]: _, ...rest } = get().pulses
      set({ pulses: rest })
    }, PULSE_MS)
  },

  setStatus(id, status, notify) {
    const attention = { ...get().attention }
    if (status === 'working') delete attention[id]
    // Pede atenção se parou depois de trabalhar e você não está olhando para ele
    const focusedNode = document.activeElement?.closest<HTMLElement>('.react-flow__node')?.dataset.id
    if (status === 'idle' && notify && (focusedNode !== id || !document.hasFocus())) attention[id] = true
    set({ status: { ...get().status, [id]: status }, attention })
  },

  clearAttention(id) {
    if (!get().attention[id]) return
    const { [id]: _, ...rest } = get().attention
    set({ attention: rest })
  },

  openNewAgentDialog(position) {
    set({ newAgentDialog: { open: true, position } })
  },

  closeNewAgentDialog() {
    set({ newAgentDialog: { open: false } })
  },

  openComposer(targetId) {
    set({ composerTarget: targetId })
  },

  closeComposer() {
    set({ composerTarget: null })
  },

  setPaletteOpen(paletteOpen) {
    set({ paletteOpen })
  },

  setRolesDialogOpen(rolesDialogOpen) {
    set({ rolesDialogOpen })
  }
}))
