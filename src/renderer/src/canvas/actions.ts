import type { ReactFlowInstance, XYPosition } from '@xyflow/react'
import { bandOf, nodeSize, useWorkspace, type AppNode } from '../store/workspace'

const ZOOM_DURATION_MS = 300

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
  rf.setCenter(node.position.x + w / 2, node.position.y + h / 2, { zoom: 1, duration: ZOOM_DURATION_MS })
}

// Aproxima e põe o cursor no terminal, pronto para digitar.
export function focusTerminal(rf: ReactFlowInstance<AppNode>, id: string): void {
  // Com o modo foco aberto, troca o terminal mostrado nele
  if (useWorkspace.getState().focused) {
    openFocus(id)
    return
  }
  focusNode(rf, id)
  setTimeout(() => {
    // Se nesse meio-tempo a pessoa abriu a paleta, um diálogo ou outro campo, não rouba o foco
    const active = document.activeElement
    if (active && active !== document.body && !active.closest('.react-flow__node')) return
    document.querySelector<HTMLTextAreaElement>(`[data-terminal-id="${id}"] .xterm-helper-textarea`)?.focus()
  }, ZOOM_DURATION_MS + 20)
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
  rf.fitView({ padding: 0.22, duration: ZOOM_DURATION_MS, maxZoom: 1 })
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
