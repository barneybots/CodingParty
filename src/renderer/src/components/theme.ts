import { useMemo } from 'react'
import type { AccentId, ThemeId } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'

const systemDark = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null

// Tema que vale de fato: "Do Windows" vira o Grafite ou o Claro, conforme o modo do Windows
export function resolveTheme(theme: ThemeId): Exclude<ThemeId, 'sistema'> {
  if (theme !== 'sistema') return theme
  return systemDark?.matches === false ? 'claro' : 'grafite'
}

// Aplica o tema e a cor de destaque na página (os tokens de cor mudam em styles/themes.css).
// Chamado antes de o estado mudar, para quem lê as cores logo em seguida já pegar as novas.
export function applyTheme(theme: ThemeId, accent: AccentId): void {
  document.documentElement.dataset.theme = resolveTheme(theme)
  document.documentElement.dataset.accent = accent
}

// Com o tema "Do Windows", trocar o modo do Windows troca o tema na hora
systemDark?.addEventListener('change', () => {
  const { prefs } = useWorkspace.getState()
  if (prefs.theme !== 'sistema') return
  applyTheme(prefs.theme, prefs.accent)
  // Objeto novo: quem lê as cores por código (useThemeKey) se atualiza
  useWorkspace.setState({ prefs: { ...prefs } })
})

export const token = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

// Muda quando o tema ou o destaque mudam (para quem lê cores por código se atualizar)
export const useThemeKey = (): string => useWorkspace((s) => `${resolveTheme(s.prefs.theme)}/${s.prefs.accent}`)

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
