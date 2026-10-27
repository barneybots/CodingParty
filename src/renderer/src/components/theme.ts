import { useMemo } from 'react'
import type { AccentId, ThemeId } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'

// Aplica o tema e a cor de destaque na página (os tokens de cor mudam em styles/themes.css).
// Chamado antes de o estado mudar, para quem lê as cores logo em seguida já pegar as novas.
export function applyTheme(theme: ThemeId, accent: AccentId): void {
  document.documentElement.dataset.theme = theme
  document.documentElement.dataset.accent = accent
}

export const token = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

// Muda quando o tema ou o destaque mudam (para quem lê cores por código se atualizar)
export const useThemeKey = (): string => useWorkspace((s) => `${s.prefs.theme}/${s.prefs.accent}`)

// Cores do tema para quem desenha por código (minimapa, grade do fundo, linha de ligação),
// onde var(--...) não funciona.
export function useThemeColors(): Record<
  'grid' | 'mask' | 'accent' | 'success' | 'warning' | 'dim' | 'muted' | 'line',
  string
> & { light: boolean } {
  const key = useThemeKey()
  return useMemo(
    () => ({
      light: key.startsWith('claro/'),
      grid: token('--grid-line'),
      mask: token('--minimap-mask'),
      accent: token('--accent'),
      success: token('--success'),
      warning: token('--warning'),
      dim: token('--text-dim'),
      muted: token('--text-muted'),
      line: token('--edge-color')
    }),
    [key]
  )
}
