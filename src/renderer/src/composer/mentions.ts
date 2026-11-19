import type { AgentKind } from '@shared/ipc'
import { t } from '@shared/i18n'
import type { AppNode } from '../store/workspace'

// Normaliza para comparar sem acento e sem diferença de maiúsculas.
export const fold = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

// Nós que podem ser citados com @ (terminais, notas e portals).
export function mentionables(nodes: AppNode[]): AppNode[] {
  return nodes.filter((n) => n.type === 'terminal' || n.type === 'note' || n.type === 'portal')
}

// Acrescenta ao prompt o conteúdo das notas citadas e como falar com os agentes citados.
// Num shell, o texto vai como está (seria executado como comando).
export function expandMentions(text: string, nodes: AppNode[], targetKind: AgentKind): string {
  if (targetKind === 'shell') return text
  // Títulos mais longos primeiro, para "@Dev Front" não ser lido como "@Dev"
  const candidates = mentionables(nodes).sort((a, b) => b.data.title.length - a.data.title.length)
  const cited: AppNode[] = []
  let remaining = text
  for (const n of candidates) {
    const tag = `@${n.data.title}`
    if (remaining.includes(tag)) {
      cited.push(n)
      remaining = remaining.split(tag).join('')
    }
  }

  const notes = cited.filter((n) => n.type === 'note')
  const agents = cited.filter((n) => n.type === 'terminal')
  let out = text
  for (const note of notes) {
    const body = (note.data.text as string) || t('agenttext.mention.emptyNote')
    out += `\n\n${t('agenttext.mention.note', { title: note.data.title })}\n${body}`
  }
  if (agents.length) {
    out += `\n\n${t('agenttext.mention.agents', { names: agents.map((a) => a.data.title).join(', ') })}`
  }
  for (const portal of cited.filter((n) => n.type === 'portal')) {
    const url = (portal.data.url as string) || t('agenttext.mention.noUrl')
    out += `\n\n${t('agenttext.mention.portal', { title: portal.data.title, url })}`
  }
  return out
}
