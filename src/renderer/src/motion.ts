import { NODE_COLORS } from '@shared/ipc'
import { useWorkspace } from './store/workspace'

// Movimento da interface: as mesmas durações e curvas em todo lugar (iguais aos tokens
// --motion-* em styles/movimento.css).
export const MOTION = {
  fast: 120,
  base: 220,
  slow: 380,
  // Sai rápido e assenta devagar: o padrão para coisas que chegam
  out: 'cubic-bezier(0.16, 1, 0.3, 1)',
  // Para coisas que mudam de lugar na tela
  inOut: 'cubic-bezier(0.65, 0, 0.35, 1)'
} as const

const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null

// Animações ligadas: a preferência do app e a do Windows ("efeitos de animação")
export function motionOn(): boolean {
  return useWorkspace.getState().prefs.animations !== false && !reducedQuery?.matches
}

// Liga a classe que desliga as animações em CSS (ver movimento.css), acompanhando as duas preferências
export function syncMotionClass(): () => void {
  const apply = (): void => {
    document.documentElement.classList.toggle('no-motion', !motionOn())
  }
  apply()
  const offStore = useWorkspace.subscribe((s, prev) => {
    if (s.prefs.animations !== prev.prefs.animations) apply()
  })
  reducedQuery?.addEventListener('change', apply)
  return () => {
    offStore()
    reducedQuery?.removeEventListener('change', apply)
  }
}

// Duração de uma viagem da câmera: mais longe, um pouco mais demorada (sem passar do lento)
export function travelDuration(distance: number): number {
  if (!motionOn()) return 0
  return Math.round(Math.min(MOTION.slow + 140, MOTION.base + distance / 6))
}

const nodeElement = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`)

export function flashTaskCard(boardId: string, taskId: number, signal: 'transfer' | 'accepted' | 'attention'): void {
  if (!motionOn()) return
  const card = nodeElement(boardId)?.querySelector<HTMLElement>(`[data-task-id="${taskId}"]`)
  const color = signal === 'attention' ? 'var(--state-attention)' : signal === 'accepted' ? 'var(--state-working)' : 'var(--accent)'
  card?.animate([
    { boxShadow: `inset 0 0 0 2px color-mix(in srgb, ${color} 75%, transparent)` },
    { boxShadow: 'inset 0 0 0 2px transparent' }
  ], { duration: MOTION.slow + 180, easing: MOTION.out })
}

// O nó sai aos poucos: uma cópia dele some no lugar, porque o nó de verdade já foi removido.
// Terminais e portals ficam sem o conteúdo na cópia (um webview copiado carregaria a página de novo).
export function ghostOut(id: string): void {
  if (!motionOn()) return
  const el = nodeElement(id)
  if (!el?.parentElement || el.getBoundingClientRect().width === 0) return
  const ghost = el.cloneNode(true) as HTMLElement
  ghost.querySelectorAll('webview, canvas, .xterm').forEach((inner) => inner.remove())
  ghost.querySelectorAll('[data-terminal-id]').forEach((inner) => inner.removeAttribute('data-terminal-id'))
  ghost.removeAttribute('data-id')
  ghost.classList.add('node-ghost')
  el.parentElement.appendChild(ghost)
  const out = ghost.animate(
    [
      { opacity: 1, scale: '1' },
      { opacity: 0, scale: '0.94' }
    ],
    { duration: MOTION.base, easing: MOTION.out, fill: 'forwards' }
  )
  out.finished.catch(() => undefined).finally(() => ghost.remove())
}

// Luz na borda do nó quando chega uma mensagem (depois da viagem dela pela ligação)
export function flashNode(id: string, delay = 0): void {
  if (!motionOn()) return
  const inner = nodeElement(id)?.querySelector<HTMLElement>(':scope > :not(.node-tag):not(.react-flow__handle)')
  inner?.animate(
    [
      { boxShadow: '0 0 0 0 color-mix(in srgb, var(--accent) 65%, transparent)' },
      { boxShadow: '0 0 0 7px color-mix(in srgb, var(--accent) 0%, transparent)' }
    ],
    { duration: MOTION.slow + 240, delay, easing: MOTION.out }
  )
}

// O nó assenta ao soltar num encaixe: um toque rápido para baixo e de volta
export function seatNodes(ids: Iterable<string>): void {
  if (!motionOn()) return
  for (const id of ids) {
    nodeElement(id)
      ?.querySelector<HTMLElement>(':scope > :not(.node-tag):not(.react-flow__handle)')
      ?.animate([{ scale: '1' }, { scale: '0.986', offset: 0.35 }, { scale: '1' }], { duration: MOTION.base + 60, easing: MOTION.out })
  }
}

const CONFETTI_PIECES = 16

// Confete pequeno saindo da coluna final de um quadro, quando uma tarefa chega ao fim. Fica fora do
// canvas para ter o mesmo tamanho em qualquer zoom.
export function celebrateBoard(boardId: string): void {
  if (!motionOn()) return
  const column = nodeElement(boardId)?.querySelector<HTMLElement>('.board-col--last')
  const box = column?.getBoundingClientRect()
  if (!box?.width) return
  const [x, y] = [box.left + box.width / 2, box.top + 26]
  for (let i = 0; i < CONFETTI_PIECES; i++) {
    const piece = document.createElement('i')
    piece.className = 'confetti-piece'
    piece.style.left = `${x}px`
    piece.style.top = `${y}px`
    piece.style.background = NODE_COLORS[i % NODE_COLORS.length]
    document.body.appendChild(piece)
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9
    const reach = 40 + Math.random() * 70
    const [dx, dy] = [Math.cos(angle) * reach, Math.sin(angle) * reach]
    const spin = (Math.random() - 0.5) * 720
    const fly = piece.animate(
      [
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.45, easing: 'cubic-bezier(0.5, 0, 0.8, 0.6)' },
        { transform: `translate(${dx * 1.35}px, ${dy + 90}px) rotate(${spin}deg)`, opacity: 0 }
      ],
      { duration: 760 + Math.random() * 300, easing: 'cubic-bezier(0.15, 0.7, 0.3, 1)' }
    )
    fly.finished.catch(() => undefined).finally(() => piece.remove())
  }
}

export type TravelKind = 'up' | 'down' | 'land'
const TRAVEL_MS = 720

// Elevador: trocar de andar leva o canvas para cima ou para baixo, com a laje passando na tela e o
// nome do andar nela. Aterrissar desce e assenta no térreo.
export function travel(kind: TravelKind, name: string): void {
  if (!motionOn()) return
  const root = document.documentElement
  const main = document.querySelector('.app__main')
  root.dataset.travel = kind
  const slab = document.createElement('div')
  slab.className = `travel-slab travel-slab--${kind}`
  const label = document.createElement('span')
  label.className = 'travel-slab__label'
  label.textContent = name
  slab.appendChild(label)
  main?.appendChild(slab)
  setTimeout(() => {
    slab.remove()
    if (root.dataset.travel === kind) delete root.dataset.travel
  }, TRAVEL_MS)
}

// Anima um elemento de um retângulo de origem até onde ele está (técnica FLIP)
export function flipFrom(el: HTMLElement, from: DOMRect, options: { duration?: number; delay?: number; fade?: boolean } = {}): Animation | null {
  if (!motionOn()) return null
  const to = el.getBoundingClientRect()
  if (!to.width || !to.height || !from.width || !from.height) return null
  const dx = from.left - to.left
  const dy = from.top - to.top
  const sx = from.width / to.width
  const sy = from.height / to.height
  return el.animate(
    [
      { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: options.fade ? 0 : 1 },
      { transformOrigin: '0 0', transform: 'none', opacity: 1 }
    ],
    { duration: options.duration ?? MOTION.slow, delay: options.delay ?? 0, easing: MOTION.out, fill: 'backwards' }
  )
}
