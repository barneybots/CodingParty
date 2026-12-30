import { useWorkspace } from './store/workspace'

const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null

// Animações ligadas: a preferência do app e a do Windows ("efeitos de animação")
export const motionOn = (): boolean => useWorkspace.getState().prefs.animations !== false && !reducedQuery?.matches

// Liga a classe que desliga as animações em CSS, acompanhando as duas preferências
export function syncMotionClass(): void {
  const apply = (): void => void document.documentElement.classList.toggle('no-motion', !motionOn())
  apply()
  useWorkspace.subscribe((s, prev) => void (s.prefs.animations !== prev.prefs.animations && apply()))
  reducedQuery?.addEventListener('change', apply)
}
