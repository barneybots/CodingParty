import type { ReactFlowInstance, XYPosition } from '@xyflow/react'
import { bandOf, nodeSize, useWorkspace, type AppNode } from '../store/workspace'
import { motionOn, travelDuration } from '../motion'
import { askConfirm } from '../dialogs/ConfirmDialog'
import { t } from '@shared/i18n'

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
  useWorkspace.getState().setDashboardOpen(false)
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
  useWorkspace.getState().setDashboardOpen(false)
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

// Árvore de arquivos: pergunta a pasta, começando pela do último agente criado
export async function addTreeFromPicker(at: XYPosition): Promise<void> {
  const root = await window.spacepart.dialog.pickFolder(useWorkspace.getState().lastCwd)
  if (root) useWorkspace.getState().addTree(at, root)
}

// Pede confirmação antes de fechar terminais (fechar encerra o agente que está rodando).
// Sem terminais na lista responde na hora (true); com terminais, pergunta numa tela do app.
export function confirmRemove(ids: string[]): boolean | Promise<boolean> {
  const terminals = useWorkspace.getState().nodes.filter((n) => ids.includes(n.id) && n.type === 'terminal')
  if (terminals.length === 0) return true
  const names = terminals.map((n) => String(n.data.title))
  return askConfirm(
    terminals.length === 1
      ? { title: t('canvas.closeOne.title', { name: names[0] }), message: t('canvas.closeOne.message'), confirm: t('canvas.terminal.close'), danger: true, icon: 'terminal' }
      : { title: t('canvas.closeMany.title', { n: terminals.length }), message: t('canvas.closeMany.message', { names: names.join('\n') }), confirm: t('canvas.closeMany.confirm'), danger: true, icon: 'terminal' }
  )
}

// Muda posições com uma animação curta: os nós deslizam até o lugar novo, quadro a quadro
// (as ligações acompanham; o desfazer guarda tudo como um passo só, ver history.ts)
const ARRANGE_MS = 420
export function moveAnimated(positions: Map<string, XYPosition>): void {
  const ws = useWorkspace.getState()
  if (!motionOn()) return ws.setPositions(positions)
  const start = new Map(ws.nodes.filter((n) => positions.has(n.id)).map((n) => [n.id, n.position]))
  const began = performance.now()
  const step = (now: number): void => {
    const t = Math.min(1, (now - began) / ARRANGE_MS)
    const k = 1 - Math.pow(1 - t, 4)
    const frame = new Map<string, XYPosition>()
    for (const [id, to] of positions) {
      const from = start.get(id) ?? to
      frame.set(id, { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k })
    }
    useWorkspace.getState().setPositions(frame)
    if (t < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

// Espaço entre os nós arrumados
const TIDY_GAP = 40

// Arruma os nós em grade, na ordem de leitura, a partir do canto de cima à esquerda deles
export function tidySelection(ids: string[]): void {
  const nodes = useWorkspace.getState().nodes.filter((n) => ids.includes(n.id) && !n.hidden)
  if (nodes.length < 2) return
  const sorted = [...nodes].sort((a, b) => Math.round(a.position.y / 150) - Math.round(b.position.y / 150) || a.position.x - b.position.x)
  const cols = Math.ceil(Math.sqrt(sorted.length))
  const originX = Math.min(...nodes.map((n) => n.position.x))
  const originY = Math.min(...nodes.map((n) => n.position.y))
  const colWidth: number[] = []
  const rowHeight: number[] = []
  sorted.forEach((n, i) => {
    const { width, height } = nodeSize(n)
    colWidth[i % cols] = Math.max(colWidth[i % cols] ?? 0, width)
    rowHeight[Math.floor(i / cols)] = Math.max(rowHeight[Math.floor(i / cols)] ?? 0, height)
  })
  const positions = new Map<string, XYPosition>()
  sorted.forEach((n, i) => {
    const c = i % cols
    const r = Math.floor(i / cols)
    const x = originX + colWidth.slice(0, c).reduce((a, w) => a + w + TIDY_GAP, 0)
    const y = originY + rowHeight.slice(0, r).reduce((a, h) => a + h + TIDY_GAP, 0)
    positions.set(n.id, { x, y })
  })
  moveAnimated(positions)
}

// Alinha os nós pela borda de cima ou pela esquerda do primeiro
export function alignSelection(ids: string[], edge: 'top' | 'left'): void {
  const nodes = useWorkspace.getState().nodes.filter((n) => ids.includes(n.id) && !n.hidden)
  if (nodes.length < 2) return
  const value = Math.min(...nodes.map((n) => (edge === 'top' ? n.position.y : n.position.x)))
  moveAnimated(new Map(nodes.map((n) => [n.id, edge === 'top' ? { x: n.position.x, y: value } : { x: value, y: n.position.y }])))
}
