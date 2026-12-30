import { create } from 'zustand'
import type { TabId } from './state'

// A tela dividida: a coluna principal (o projeto aberto) e até três painéis ao lado, cada um com
// uma conversa de qualquer projeto ou uma ferramenta. Fica guardado neste computador.

export const MAIN = 'main'
export const MAX_PANES = 4
export const MIN_WIDTH = 330

export interface TalkRef {
  id: string
  workspaceId: string
}
export type TalkView = 'chat' | 'terminal' | 'changes' | 'files'
export interface Pane {
  id: string
  // Conversa, com o que se vê dela
  talk?: TalkRef
  view?: TalkView
  // Ou uma ferramenta do projeto aberto
  tool?: TabId
}

interface PanesState {
  panes: Pane[]
  focus: string
  // Largura de cada coluna, em partes (a principal é "main")
  sizes: Record<string, number>
  // Barra lateral: sem valor, o app decide
  rail?: boolean
  // Não cabem lado a lado: só o painel ativo aparece, com os outros em abas
  narrow: boolean
}

// Janela só de uma conversa: um painel, e nada do que muda aqui vale para a principal
export const ALONE = ((): TalkRef | undefined => {
  const match = /^#talk=([^/]+)\/(.+)$/.exec(location.hash)
  return match ? { workspaceId: decodeURIComponent(match[1]), id: decodeURIComponent(match[2]) } : undefined
})()

const STORE = 'cp-paineis'
function saved(): Partial<PanesState> {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<PanesState>
  } catch {
    return {}
  }
}

export const usePanes = create<PanesState>(() => (ALONE
  ? { panes: [{ id: 'alone', talk: ALONE, view: 'chat' }], sizes: {}, focus: 'alone', narrow: false }
  : { panes: [], sizes: {}, ...saved(), focus: MAIN, narrow: false }))
usePanes.subscribe(({ panes, sizes, rail }, before) => {
  if (ALONE) return
  if (panes !== before.panes || sizes !== before.sizes || rail !== before.rail) localStorage.setItem(STORE, JSON.stringify({ panes, sizes, rail }))
})

const sameTalk = (a: TalkRef | undefined, b: TalkRef): boolean => a?.id === b.id
export const paneOf = (id: string): Pane | undefined => usePanes.getState().panes.find((pane) => pane.talk?.id === id)
export const focusedPane = (): Pane | undefined => {
  const { panes, focus } = usePanes.getState()
  return panes.find((pane) => pane.id === focus)
}

export function focusPane(id: string): void {
  if (usePanes.getState().focus !== id) usePanes.setState({ focus: id })
}

export function patchPane(id: string, patch: Partial<Pane>): void {
  usePanes.setState((s) => ({ panes: s.panes.map((pane) => (pane.id === id ? { ...pane, ...patch } : pane)) }))
}

// Abre ao lado. A mesma conversa nunca aparece em dois painéis. Devolve undefined se não couber mais
export function addPane(content: Omit<Pane, 'id'>, at?: number): string | undefined {
  const { panes } = usePanes.getState()
  const known = panes.find((pane) => (content.talk ? sameTalk(pane.talk, content.talk) : pane.tool === content.tool))
  if (known) {
    patchPane(known.id, content)
    focusPane(known.id)
    return known.id
  }
  if (panes.length + 1 >= MAX_PANES) return undefined
  const id = `p-${crypto.randomUUID().slice(0, 8)}`
  const next = [...panes]
  next.splice(at ?? panes.length, 0, { id, ...(content.talk ? { view: 'chat' as const } : {}), ...content })
  usePanes.setState({ panes: next, focus: id })
  return id
}

export function closePane(id: string): void {
  usePanes.setState((s) => {
    const { [id]: _, ...sizes } = s.sizes
    const at = s.panes.findIndex((pane) => pane.id === id)
    return { panes: s.panes.filter((pane) => pane.id !== id), sizes, focus: s.focus === id ? (s.panes[at - 1]?.id ?? MAIN) : s.focus }
  })
}

export function stepPane(step: 1 | -1): string {
  const { panes, focus } = usePanes.getState()
  const all = [MAIN, ...panes.map((pane) => pane.id)]
  const next = all[(all.indexOf(focus) + step + all.length) % all.length]
  focusPane(next)
  return next
}
