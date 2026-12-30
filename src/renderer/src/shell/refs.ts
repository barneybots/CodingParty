import type { AgentKind } from '@shared/ipc'
import { t } from '@shared/i18n'
import type { AppNode, BoardFlowNode, NoteFlowNode } from '../store/workspace'

// Sem acento e sem diferença de maiúsculas, para comparar e buscar
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

// Um pedido pode citar agentes (@Bia) e coisas do projeto (#nota, #12 de uma tarefa, #src/app.js).
// O agente recebe o texto como foi escrito, mais o conteúdo do que foi citado. Num terminal comum
// o texto vai puro (seria executado como comando).
export function expandRefs(text: string, nodes: AppNode[], kind: AgentKind): string {
  if (kind === 'shell') return text
  // Títulos mais longos primeiro, para "#Plano da loja" não ser lido como "#Plano"
  let left = text
  const cited = [...nodes].sort((a, b) => b.data.title.length - a.data.title.length).filter((node) => {
    const marks = node.type === 'terminal' ? ['@'] : ['#', '@']
    const mark = marks.find((m) => left.includes(m + node.data.title))
    if (!mark) return false
    left = left.split(mark + node.data.title).join(' ')
    return true
  })
  const parts = [text]
  for (const node of cited.filter((n): n is NoteFlowNode => n.type === 'note')) {
    parts.push(`${t('agenttext.mention.note', { title: node.data.title })}\n${node.data.text || t('agenttext.mention.emptyNote')}`)
  }
  const agents = cited.filter((node) => node.type === 'terminal')
  if (agents.length) parts.push(t('agenttext.mention.agents', { names: agents.map((node) => node.data.title).join(', ') }))
  for (const node of cited) {
    if (node.type === 'portal') parts.push(t('agenttext.mention.portal', { title: node.data.title, url: node.data.url || t('agenttext.mention.noUrl') }))
  }
  const boards = nodes.filter((node): node is BoardFlowNode => node.type === 'board')
  for (const [, number] of left.matchAll(/#(\d+)\b/g)) {
    for (const board of boards) {
      const task = board.data.tasks.find((item) => item.id === Number(number))
      if (task) parts.push(t('agenttext.mention.task', { id: task.id, title: task.title, board: board.data.title, details: task.detail ?? '' }).trim())
    }
  }
  return parts.join('\n\n')
}
