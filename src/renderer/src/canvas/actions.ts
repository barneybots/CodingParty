import type { ReactFlowInstance, XYPosition } from '@xyflow/react'
import { bandOf, nodeSize, useWorkspace, type AppNode } from '../store/workspace'
import { motionOn, travelDuration } from '../motion'

const ZOOM_DURATION_MS = 300

// O canvas aberto (para quem fica fora dele, como as barras do topo, poder levar até um agente)
let flow: ReactFlowInstance<AppNode> | null = null
export function registerFlow(rf: ReactFlowInstance<AppNode> | null): void {
  flow = rf
}
export function goToAgent(id: string): void {
  if (flow) focusTerminal(flow, id)
}

// Centro da área visível, em coordenadas do canvas.
export function viewportCenter(rf: ReactFlowInstance<AppNode>): XYPosition {
  const pane = document.querySelector('.react-flow')?.getBoundingClientRect()
  if (!pane) return { x: 0, y: 0 }
  return rf.screenToFlowPosition({ x: pane.left + pane.width / 2, y: pane.top + pane.height / 2 })
}

// Aproxima a câmera para o nó em 100%, onde o terminal fica nítido e a seleção de texto é precisa.
export function focusNode(rf: ReactFlowInstance<AppNode>, id: string): void {
  const band = bandOf(useWorkspace.getState().nodes, id)
  if (band) {
    useWorkspace.getState().setBandActive(band.id, id)
    id = band.id
  }
  const node = rf.getNode(id)
  if (!node) return
  const w = node.width ?? node.measured?.width ?? 0
  const h = node.height ?? node.measured?.height ?? 0
  // A viagem demora conforme a distância na tela (perto é rápido, longe assenta devagar)
  const cx = node.position.x + w / 2
  const cy = node.position.y + h / 2
  const here = viewportCenter(rf)
  const { zoom } = rf.getViewport()
  rf.setCenter(cx, cy, { zoom: 1, duration: travelDuration(Math.hypot(cx - here.x, cy - here.y) * zoom) })
}

// Aproxima e põe o cursor no terminal, pronto para digitar.
export function focusTerminal(rf: ReactFlowInstance<AppNode>, id: string): void {
  // Na mesa: põe o cursor no painel dele (se estiver sozinho outro painel, mostra este)
  const { mesa } = useWorkspace.getState()
  if (mesa?.ids.includes(id)) {
    if (mesa.max && mesa.max !== id) useWorkspace.getState().setMesa({ max: id })
    setTimeout(() => document.querySelector<HTMLTextAreaElement>(`.mesa [data-pane-id="${id}"] .xterm-helper-textarea`)?.focus({ preventScroll: true }), 30)
    return
  }
  // Fora da mesa: volta ao mapa para chegar até ele
  if (mesa) useWorkspace.getState().closeMesa()
  // Com o modo foco aberto, troca o terminal mostrado nele
  if (useWorkspace.getState().focused) {
    openFocus(id)
    return
  }
  focusNode(rf, id)
  // O cursor entra já, sem esperar a câmera chegar (preventScroll: o foco não arrasta o canvas)
  setTimeout(() => {
    // Se nesse meio-tempo a pessoa abriu a paleta, um diálogo ou outro campo, não rouba o foco
    const active = document.activeElement
    if (active && active !== document.body && !active.closest('.react-flow__node')) return
    document.querySelector<HTMLTextAreaElement>(`[data-terminal-id="${id}"] .xterm-helper-textarea`)?.focus({ preventScroll: true })
  }, 60)
}

// Terminal "atual": o que tem o cursor (no canvas ou no modo foco), o aberto no modo foco ou o selecionado.
export function currentTerminalId(): string | undefined {
  const { nodes, focused } = useWorkspace.getState()
  const withCursor = document.activeElement?.closest<HTMLElement>('[data-terminal-id]')?.dataset.terminalId
  const isTerminal = (id?: string | null): boolean => nodes.some((n) => n.id === id && n.type === 'terminal')
  if (isTerminal(withCursor)) return withCursor
  if (isTerminal(focused)) return focused!
  return nodes.find((n) => n.selected && n.type === 'terminal')?.id
}

// Abre o terminal grande, fora do canvas, já pronto para digitar.
export function openFocus(id: string): void {
  useWorkspace.getState().setFocused(id)
  setTimeout(() => document.querySelector<HTMLTextAreaElement>(`.focus-view .xterm-helper-textarea`)?.focus(), 80)
}

// Nós que estão inteiramente dentro do grupo.
export function nodesInsideGroup(group: AppNode, nodes: AppNode[]): AppNode[] {
  const g = { ...group.position, ...nodeSize(group) }
  return nodes.filter((n) => {
    if (n.id === group.id) return false
    const s = nodeSize(n)
    return (
      n.position.x >= g.x &&
      n.position.y >= g.y &&
      n.position.x + s.width <= g.x + g.width &&
      n.position.y + s.height <= g.y + g.height
    )
  })
}

export function fitAll(rf: ReactFlowInstance<AppNode>): void {
  // Folga extra para os nós não ficarem atrás da barra de ferramentas e do minimapa
  rf.fitView({ padding: 0.22, duration: motionOn() ? ZOOM_DURATION_MS + 120 : 0, maxZoom: 1 })
}

// Pede confirmação antes de fechar terminais (fechar encerra o agente que está rodando).
export function confirmRemove(ids: string[]): boolean {
  const terminals = useWorkspace.getState().nodes.filter((n) => ids.includes(n.id) && n.type === 'terminal')
  if (terminals.length === 0) return true
  const names = terminals.map((t) => t.data.title).join(', ')
  return window.confirm(
    terminals.length === 1
      ? `Fechar o terminal "${names}"? O processo que está rodando nele será encerrado.`
      : `Fechar ${terminals.length} terminais (${names})? Os processos serão encerrados.`
  )
}
