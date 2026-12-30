import type { AgentKind } from '@shared/ipc'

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
