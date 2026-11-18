import { nativeTheme } from 'electron'
import { ACCENTS, type Prefs } from '@shared/ipc'

// Cores das janelas que abrem antes da interface (tela de carregamento e de atualização). Elas não
// leem o CSS do app, então os valores repetem os de styles/theme.css e themes.css: o tema escolhido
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
  logo: { body: string; stand: string; screen: string; face: string; hat: string; stripe: string; pom: string; dot: string }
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
  logo: { body: '#e4e4e7', stand: '#a1a1aa', screen: '#0a0a0b', face: '#fafafa', hat: '#d4d4d8', stripe: '#71717a', pom: '#fafafa', dot: '#3f3f46' }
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
  logo: { body: '#27272a', stand: '#52525b', screen: '#09090b', face: '#fafafa', hat: '#3f3f46', stripe: '#a1a1aa', pom: '#18181b', dot: '#d4d4d8' }
}

// Texto em cima da cor de destaque no escuro (branco, verde e âmbar pedem texto preto)
const DARK_CONTRAST: Record<string, string> = { branco: '#000000', verde: '#000000', ambar: '#000000' }

export function windowPalette(prefs: Pick<Prefs, 'theme' | 'accent'>): WindowPalette {
  const light = prefs.theme === 'claro' || (prefs.theme === 'sistema' && !nativeTheme.shouldUseDarkColors)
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

// Mascote (mesma geometria de Logo.tsx), nas cores --logo-* da janela
export const mascotSvg = (className = ''): string => `<svg class="${className}" viewBox="0 0 64 64" aria-hidden="true">
  <defs><clipPath id="hat"><path d="M43 3.5L31.5 25.5L50.5 22.8z"/></clipPath></defs>
  <g class="confetti" fill="var(--logo-dot)">
    <circle class="c c1" cx="8" cy="14" r="1.9"/><circle class="c c2" cx="57" cy="18" r="1.6"/>
    <circle class="c c3" cx="6" cy="37" r="1.4"/><circle class="c c4" cx="58.5" cy="43" r="1.9"/>
  </g>
  <g class="pc">
    <rect x="28" y="50" width="8" height="6" rx="1" fill="var(--logo-stand)"/><rect x="21" y="55" width="22" height="4" rx="2" fill="var(--logo-stand)"/>
    <rect x="9" y="23" width="46" height="28" rx="6" fill="var(--logo-body)"/><rect x="13.5" y="27" width="37" height="19.5" rx="3.5" fill="var(--logo-screen)"/>
    <g fill="none" stroke="var(--logo-face)" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round">
      <path class="eyes" d="M20.5 36.5l3-3.3 3 3.3M37.5 36.5l3-3.3 3 3.3"/><path d="M27.4 38.4a4.6 4.6 0 0 0 9.2 0"/>
    </g>
  </g>
  <g class="hat">
    <g clip-path="url(#hat)"><path d="M43 3.5L31.5 25.5L50.5 22.8z" fill="var(--logo-hat)"/>
      <g transform="rotate(5.53 43 3.5)" fill="var(--logo-stripe)"><rect x="20" y="8.1" width="46" height="4.6"/><rect x="20" y="17.3" width="46" height="4.6"/></g></g>
    <circle cx="43" cy="3.5" r="3.4" fill="var(--logo-pom)"/>
  </g>
</svg>`
