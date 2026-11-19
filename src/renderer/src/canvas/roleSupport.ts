import type { AgentKind } from '@shared/ipc'

// Até onde "só coordena" vale em cada agente (ver agentBriefing em src/main/pty-manager.ts):
// - Claude Code e OpenCode: o app bloqueia comandos e edição de verdade; coordenam pelas ferramentas spacepart_*.
// - Codex: tem as ferramentas spacepart_*, mas o bloqueio é só uma instrução.
// - Os outros: sem as ferramentas spacepart_*, coordenam pelo comando spacepart; o bloqueio é uma instrução.
export function coordinatorNote(kind: AgentKind): string | undefined {
  if (kind === 'claude' || kind === 'opencode' || kind === 'shell') return undefined
  if (kind === 'codex') {
    return 'No Codex, "só coordena" vale como instrução: ele coordena pelas ferramentas spacepart_*, mas o app não o impede de rodar comandos. Para a trava de verdade, use Claude Code ou OpenCode.'
  }
  return 'Neste agente, "só coordena" vale como instrução: ele coordena e propõe planos pelo comando spacepart (só esse comando é liberado no papel). Para a trava de verdade, use Claude Code ou OpenCode.'
}
