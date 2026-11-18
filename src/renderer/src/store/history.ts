import type { Edge } from '@xyflow/react'
import { confirmRemove } from '../canvas/actions'
import { useWorkspace, type AppNode } from './workspace'

// Desfazer e refazer no canvas (Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z). Guarda como os nós e as ligações
// estavam antes de cada mudança da pessoa. Mudanças seguidas (arrastar, digitar numa nota) viram
// um passo só: o passo fecha depois de um instante sem mexer, e nunca no meio de um arraste.
//
// Fica de fora o que não é edição: seleção e medidas da tela, e o que os agentes e o ComfyUI
// escrevem enquanto trabalham (tarefas dos quadros, imagens dos geradores). Ao desfazer, isso
// continua como está agora, para não apagar o trabalho deles.

interface Snapshot {
  nodes: AppNode[]
  edges: Edge[]
}

const LIMIT = 100
const QUIET_MS = 400

// Campos de tela, que mudam sem a pessoa editar nada
const UI_KEYS = new Set(['selected', 'dragging', 'measured', 'resizing'])
// Campos que os agentes e o ComfyUI escrevem, por tipo de nó
const LIVE_KEYS: Partial<Record<string, string[]>> = {
  generator: ['images'],
  board: ['tasks', 'nextId']
}

let past: Snapshot[] = []
let future: Snapshot[] = []
let burstStart: Snapshot | null = null
let burstTimer: ReturnType<typeof setTimeout> | undefined
let applying = false

type Item = { id: string; type?: string; position?: { x: number; y: number }; data?: Record<string, unknown> } & Record<string, unknown>

function sameItem(a: Item, b: Item): boolean {
  if (a === b) return true
  const live = new Set(LIVE_KEYS[a.type ?? ''] ?? [])
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (UI_KEYS.has(k)) continue
    if (k === 'position') {
      if (a.position?.x !== b.position?.x || a.position?.y !== b.position?.y) return false
    } else if (k === 'data') {
      const [da, db] = [a.data ?? {}, b.data ?? {}]
      if (da === db) continue
      for (const dk of new Set([...Object.keys(da), ...Object.keys(db)])) if (!live.has(dk) && da[dk] !== db[dk]) return false
    } else if (a[k] !== b[k]) return false
  }
  return true
}

function sameList(a: Item[], b: Item[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  return a.every((item, i) => item.id === b[i].id && sameItem(item, b[i]))
}

function commit(): void {
  clearTimeout(burstTimer)
  burstTimer = undefined
  if (!burstStart) return
  past.push(burstStart)
  if (past.length > LIMIT) past.shift()
  future = []
  burstStart = null
}

export function clearHistory(): void {
  clearTimeout(burstTimer)
  burstTimer = undefined
  past = []
  future = []
  burstStart = null
}

// Nós que somem ao voltar para a cópia (terminais pedem confirmação, como ao apagar)
function goneIn(snap: Snapshot): string[] {
  const keep = new Set(snap.nodes.map((n) => n.id))
  return useWorkspace.getState().nodes.filter((n) => !keep.has(n.id)).map((n) => n.id)
}

// Põe o canvas como estava na cópia, mantendo o que os agentes escreveram nos nós que ficam.
// Nós que não existem na cópia saem como se a pessoa os apagasse (terminais são encerrados).
function apply(snap: Snapshot, gone: string[]): void {
  applying = true
  try {
    const ws = useWorkspace.getState()
    const now = new Map(ws.nodes.map((n) => [n.id, n]))
    if (gone.length) ws.removeNodes(gone)
    const nodes = snap.nodes.map((n) => {
      const current = now.get(n.id)
      const live = LIVE_KEYS[n.type ?? ''] ?? []
      if (!current || !live.length) return { ...n, selected: false }
      const data = { ...n.data } as Record<string, unknown>
      for (const k of live) data[k] = (current.data as Record<string, unknown>)[k]
      return { ...n, data, selected: false } as AppNode
    })
    useWorkspace.setState({ nodes, edges: snap.edges })
  } finally {
    applying = false
  }
}

function step(from: Snapshot[], to: Snapshot[]): boolean {
  commit()
  const snap = from.at(-1)
  if (!snap) return false
  const gone = goneIn(snap)
  const go = (): void => {
    from.pop()
    const { nodes, edges } = useWorkspace.getState()
    to.push({ nodes, edges })
    apply(snap, gone)
  }
  const ok = confirmRemove(gone)
  if (ok === true) {
    go()
    return true
  }
  if (ok === false) return false
  // Fecharia terminais: aplica depois da confirmação, se nada mudou nesse meio-tempo
  void ok.then((yes) => {
    if (yes && from.at(-1) === snap) go()
  })
  return false
}

export const undo = (): boolean => step(past, future)
export const redo = (): boolean => step(future, past)

export const canUndo = (): boolean => past.length > 0 || burstStart !== null
export const canRedo = (): boolean => future.length > 0

export function initHistory(): void {
  useWorkspace.subscribe((s, prev) => {
    if (s.workspaceId !== prev.workspaceId) {
      clearHistory()
      return
    }
    if (applying || (s.nodes === prev.nodes && s.edges === prev.edges)) return
    if (
      sameList(s.nodes as unknown as Item[], prev.nodes as unknown as Item[]) &&
      sameList(s.edges as unknown as Item[], prev.edges as unknown as Item[])
    ) {
      return
    }
    if (!burstStart) burstStart = { nodes: prev.nodes, edges: prev.edges }
    clearTimeout(burstTimer)
    const close = (): void => {
      // Ainda arrastando: espera soltar
      if (useWorkspace.getState().nodes.some((n) => n.dragging)) burstTimer = setTimeout(close, QUIET_MS)
      else commit()
    }
    burstTimer = setTimeout(close, QUIET_MS)
  })
}
