import type { AgentKind, TerminalSizePref } from '@shared/ipc'

// Identidade visual de cada tipo de agente: cor de destaque (token do tema) e símbolo em texto
// (o desenhado fica em components/AgentGlyph; o texto serve onde não cabe SVG, como em <option>).
export const AGENT_STYLE: Record<AgentKind, { color: string; glyph: string }> = {
  claude: { color: 'var(--agent-claude)', glyph: '✳' },
  codex: { color: 'var(--agent-codex)', glyph: '◇' },
  opencode: { color: 'var(--agent-opencode)', glyph: '▣' },
  freebuff: { color: 'var(--agent-freebuff)', glyph: 'ϟ' },
  zcode: { color: 'var(--agent-zcode)', glyph: 'Z' },
  kilo: { color: 'var(--agent-kilo)', glyph: 'K' },
  qwen: { color: 'var(--agent-qwen)', glyph: 'Q' },
  kimi: { color: 'var(--agent-kimi)', glyph: '☾' },
  pi: { color: 'var(--agent-pi)', glyph: 'π' },
  grok: { color: 'var(--agent-grok)', glyph: '⊘' },
  agy: { color: 'var(--agent-agy)', glyph: '▲' },
  shell: { color: 'var(--agent-shell)', glyph: '›_' }
}

// Colunas de que cada agente precisa para a interface dele não se embaralhar
// (OpenCode, Freebuff e ZCode desenham painéis que quebram abaixo de ~80 colunas).
export const MIN_COLS: Record<AgentKind, number> = {
  claude: 60,
  codex: 70,
  opencode: 80,
  freebuff: 80,
  zcode: 80,
  kilo: 80,
  qwen: 70,
  kimi: 70,
  pi: 70,
  grok: 70,
  agy: 70,
  shell: 0
}

// Largura de um caractere do terminal em relação ao tamanho da fonte (fontes mono do Windows)
const CHAR_WIDTH = 0.55
// Margens internas do corpo do terminal mais a barra de rolagem
const BODY_PADDING = 30

export function minWidthFor(kind: AgentKind, fontSize: number): number {
  return Math.ceil(MIN_COLS[kind] * fontSize * CHAR_WIDTH + BODY_PADDING)
}

export const TERMINAL_SIZES: Record<TerminalSizePref, { width: number; height: number }> = {
  compacto: { width: 560, height: 340 },
  normal: { width: 680, height: 420 },
  grande: { width: 860, height: 540 }
}

// Tamanho de um terminal novo: o padrão escolhido nas Configurações, alargado se o agente precisar
export function terminalSizeFor(kind: AgentKind, size: TerminalSizePref, fontSize: number): { width: number; height: number } {
  const base = TERMINAL_SIZES[size] ?? TERMINAL_SIZES.normal
  return { width: Math.max(base.width, minWidthFor(kind, fontSize)), height: base.height }
}
