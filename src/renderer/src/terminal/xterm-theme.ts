import type { ITheme } from '@xterm/xterm'

// Paleta ANSI neon, alinhada aos tokens de styles/theme.css
export const neonTerminalTheme: ITheme = {
  background: '#11111f',
  foreground: '#e8e8f4',
  cursor: '#22e5ff',
  cursorAccent: '#11111f',
  selectionBackground: 'rgba(168, 85, 247, 0.35)',

  black: '#1b1b2e',
  red: '#ff4d7e',
  green: '#3dffa2',
  yellow: '#ffc93d',
  blue: '#4d8bff',
  magenta: '#ff2bd6',
  cyan: '#22e5ff',
  white: '#c9c9de',

  brightBlack: '#5a5a78',
  brightRed: '#ff7aa0',
  brightGreen: '#7bffc1',
  brightYellow: '#ffdc7a',
  brightBlue: '#7fadff',
  brightMagenta: '#ff6be3',
  brightCyan: '#7ff0ff',
  brightWhite: '#ffffff'
}
