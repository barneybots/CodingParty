import { useMemo } from 'react'
import type { ThemeId } from '@shared/ipc'

// Aplica o tema na página (os tokens de cor mudam em styles/themes.css). Chamado antes de
// o estado mudar, para quem lê as cores logo em seguida já pegar as novas.
export function applyTheme(theme: ThemeId): void {
  document.documentElement.dataset.theme = theme
}

const token = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

// Cores do tema para quem desenha por código (minimapa, pontos do fundo, linha de ligação),
// onde var(--...) não funciona.
export function useThemeColors(theme: ThemeId): Record<
  'grid' | 'mask' | 'cyan' | 'violet' | 'green' | 'amber' | 'dim' | 'line',
  string
> & { light: boolean } {
  return useMemo(
    () => ({
      light: theme === 'claro',
      grid: token('--grid-dot'),
      mask: token('--minimap-mask'),
      cyan: token('--neon-cyan'),
      violet: token('--neon-violet'),
      green: token('--neon-green'),
      amber: token('--neon-amber'),
      dim: token('--text-dim'),
      line: token('--edge-from')
    }),
    [theme]
  )
}
