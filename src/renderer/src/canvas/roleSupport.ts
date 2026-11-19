import type { AgentKind } from '@shared/ipc'
import { t as globalT, type Key, type Vars } from '@shared/i18n'

// Até onde "só coordena" vale em cada agente (ver agentBriefing em src/main/pty-manager.ts):
// - Claude Code e OpenCode: o app bloqueia comandos e edição de verdade; coordenam pelas ferramentas spacepart_*.
// - Codex: tem as ferramentas spacepart_*, mas o bloqueio é só uma instrução.
// - Os outros: sem as ferramentas spacepart_*, coordenam pelo comando spacepart; o bloqueio é uma instrução.
// Nos componentes, passe o t de useT() para o aviso acompanhar a troca de idioma.
export function coordinatorNote(kind: AgentKind, t: (key: Key, vars?: Vars) => string = globalT): string | undefined {
  if (kind === 'claude' || kind === 'opencode' || kind === 'shell') return undefined
  if (kind === 'codex') {
    return t('agents.coordinatorNote.codex')
  }
  return t('agents.coordinatorNote.other')
}
