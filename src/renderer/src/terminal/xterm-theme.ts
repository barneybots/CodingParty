import type { ITheme } from '@xterm/xterm'
import { token } from '../components/theme'

// Paleta ANSI sóbria (cores legíveis no fundo escuro, sem neon). Fundo, texto, cursor e seleção
// vêm dos tokens do tema (styles/theme.css), então acompanham o tema e o destaque escolhidos.
const ANSI: ITheme = {
  black: '#1c1c1f',
  red: '#e5484d',
  green: '#46b37f',
  yellow: '#e2b340',
  blue: '#5b8def',
  magenta: '#b68cf0',
  cyan: '#4fb3c4',
  white: '#c8c8cc',

  brightBlack: '#6b6b73',
  brightRed: '#f2777b',
  brightGreen: '#6fcf9f',
  brightYellow: '#f0cc6b',
  brightBlue: '#86aaf5',
  brightMagenta: '#cdaef5',
  brightCyan: '#7fcbd8',
  brightWhite: '#f4f4f5'
}

// #rrggbb com transparência, num formato que o xterm entende
function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  return m ? `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})` : 'rgba(255, 255, 255, 0.25)'
}

export function terminalTheme(): ITheme {
  const bg = token('--term-bg') || '#0a0a0b'
  const accent = token('--term-cursor') || '#f2f2f3'
  return {
    ...ANSI,
    background: bg,
    foreground: token('--term-text') || '#e4e4e7',
    cursor: accent,
    cursorAccent: bg,
    selectionBackground: withAlpha(accent, 0.3)
  }
}
