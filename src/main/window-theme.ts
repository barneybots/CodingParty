import { nativeTheme } from 'electron'
import { ACCENTS, type Prefs } from '@shared/ipc'
import { PET_HEIGHT, PET_WIDTH, petPaths, petRows } from '@shared/pet'

// Cores das janelas que abrem antes da interface (tela de carregamento e de atualização). Elas não
// leem o CSS do app, então os valores repetem os de shell/shell.css e styles/theme.css: o tema escolhido
// (Grafite, Claro ou o do Windows) e a cor de destaque.

export interface WindowPalette {
  light: boolean
  bg: string
  card: string
  raised: string
  border: string
  text: string
  muted: string
  dim: string
  accent: string
  accentContrast: string
  danger: string
  logo: { body: string; shade: string; screen: string; face: string; stripe: string }
}

const GRAFITE = {
  bg: '#1a1a1d',
  card: '#1f1f22',
  raised: '#2d2d32',
  border: '#2c2c31',
  text: '#ececef',
  muted: '#a3a3ab',
  dim: '#74747d',
  danger: '#e5484d',
  logo: { body: '#ededef', shade: '#8a8a92', screen: '#0a0a0b', face: '#fafafa', stripe: '#77777f' }
}

const CLARO = {
  bg: '#f4f4f5',
  card: '#ffffff',
  raised: '#efeff1',
  border: '#e4e4e7',
  text: '#18181b',
  muted: '#52525b',
  dim: '#8d8d96',
  danger: '#d13438',
  logo: { body: '#27272a', shade: '#84848b', screen: '#fafafa', face: '#18181b', stripe: '#a1a1aa' }
}

// Texto em cima da cor de destaque no escuro (branco, verde e âmbar pedem texto preto)
const DARK_CONTRAST: Record<string, string> = { branco: '#000000', verde: '#000000', ambar: '#000000' }

export function windowPalette(prefs: Pick<Prefs, 'theme' | 'accent'>): WindowPalette {
  const light = prefs.theme === 'papel' || (prefs.theme === 'sistema' && !nativeTheme.shouldUseDarkColors)
  const base = light ? CLARO : GRAFITE
  const accent = ACCENTS.find((a) => a.id === prefs.accent) ?? ACCENTS[0]
  return {
    light,
    ...base,
    accent: light ? accent.onLight : accent.color,
    accentContrast: light ? '#ffffff' : (DARK_CONTRAST[accent.id] ?? '#ffffff')
  }
}

// Variáveis CSS para o <style> das janelas
export function paletteCss(p: WindowPalette): string {
  const vars: Record<string, string> = {
    bg: p.bg, card: p.card, raised: p.raised, border: p.border, text: p.text, muted: p.muted, dim: p.dim,
    accent: p.accent, 'accent-contrast': p.accentContrast, danger: p.danger,
    ...Object.fromEntries(Object.entries(p.logo).map(([k, v]) => [`logo-${k}`, v]))
  }
  return `:root { color-scheme: ${p.light ? 'light' : 'dark'}; ${Object.entries(vars).map(([k, v]) => `--${k}: ${v};`).join(' ')} }`
}

// O pet, com o mesmo desenho do app, nas cores --logo-* da janela
export const mascotSvg = (className = ''): string =>
  `<svg class="${className}" viewBox="0 0 ${PET_WIDTH} ${PET_HEIGHT}" shape-rendering="crispEdges" aria-hidden="true">${Object.entries(petPaths(petRows('joy'))).map(([color, d]) => `<path d="${d}" fill="var(--logo-${LOGO_COLORS[color]})"/>`).join('')}</svg>`
const LOGO_COLORS: Record<string, string> = { b: 'body', p: 'body', s: 'shade', k: 'screen', f: 'face', h: 'face', c: 'face', H: 'stripe' }
