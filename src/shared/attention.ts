import type { AttentionItem, BoardNodeData, BoardTask } from './ipc'
import { planTasks } from './execution-plan'

export const ATTENTION_GROUPS = {
  action: 'Precisa de você',
  blocked: 'Bloqueado',
  review: 'Pronto para revisar',
  progress: 'Em andamento',
  completed: 'Concluído ainda não visto'
} as const

export type AttentionGroup = keyof typeof ATTENTION_GROUPS

export const ATTENTION_GROUP: Record<AttentionItem['kind'], AttentionGroup> = {
  permission: 'action', waiting: 'action', draft: 'action',
  uncertain: 'blocked', returned: 'blocked', blocked: 'blocked',
  review: 'review', integration: 'review', progress: 'progress', completed: 'completed'
}

export function attentionHasNotice(item: AttentionItem): boolean {
  return item.kind !== 'progress' && item.kind !== 'blocked'
}

export function needsIntegration(workspaceId: string, board: BoardNodeData, task: BoardTask): boolean {
  return Boolean(task.execution?.mode === 'automatic' && !task.execution.integration?.landedAt &&
    planTasks(board, task.execution.id).some((step) =>
      step.checkout?.workspaceId === workspaceId && step.delivery?.review?.decision === 'approved'))
}

export function unseenCompletion(workspaceId: string, board: BoardNodeData, task: BoardTask): number | undefined {
  if (!task.execution || task.execution.control?.state === 'cancelled' || task.stage !== board.stages.at(-1)?.id ||
      needsIntegration(workspaceId, board, task)) return
  const at = task.execution.integration?.landedAt ?? task.completedAt ?? task.log.at(-1)?.at
  return at && task.seenCompletionAt !== at ? at : undefined
}
