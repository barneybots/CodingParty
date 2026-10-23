import type { AgentKind } from '@shared/ipc'

// Identidade visual de cada tipo de agente: cor de destaque e símbolo.
export const AGENT_STYLE: Record<AgentKind, { color: string; glyph: string }> = {
  claude: { color: '#ff8a4c', glyph: '✳' },
  codex: { color: '#7fadff', glyph: '◇' },
  opencode: { color: '#c9c9de', glyph: '▣' },
  freebuff: { color: '#3dffa2', glyph: 'ϟ' },
  shell: { color: '#22e5ff', glyph: '›_' }
}
