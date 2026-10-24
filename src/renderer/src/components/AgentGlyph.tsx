import type { AgentKind } from '@shared/ipc'
import { Icon } from './Icon'

// Símbolo desenhado de cada tipo de agente (herda a cor do texto)
export function AgentGlyph({ kind, size = 14, className }: { kind: AgentKind; size?: number; className?: string }): React.JSX.Element {
  return <Icon name={`agent-${kind}`} size={size} className={className} />
}
