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
