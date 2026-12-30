import { needsIntegration, unseenCompletion } from '@shared/attention'
import { awaitsPerson, pendingDependencies, planTasks, taskExecution } from '@shared/execution-plan'
import { pendingGitDelivery, TASK_ATTEMPT_LABELS, type AttentionItem, type BoardNodeData, type BoardTask, type FlowStage } from '@shared/ipc'
import { localeOf, t } from '@shared/i18n'

// Quadro de tarefas: as colunas são as etapas do fluxo. Funções puras sobre os dados do quadro;
// quem entrega as tarefas aos responsáveis é o AgentBus.

const LOG_LIMIT = 30

export const stageIndex = (board: BoardNodeData, stageId: string): number =>
  board.stages.findIndex((s) => s.id === stageId)

export function findStage(board: BoardNodeData, nameOrId: string): FlowStage | undefined {
  const wanted = nameOrId.trim().toLowerCase()
  return board.stages.find((s) => s.id === nameOrId || s.name.toLowerCase() === wanted)
}

export const findTask = (board: BoardNodeData, id: number): BoardTask | undefined => board.tasks.find((t) => t.id === id)

export const isLastStage = (board: BoardNodeData, stageId: string): boolean =>
  stageIndex(board, stageId) === board.stages.length - 1

// Quem está com a tarefa agora: alguém designado para ela ou o responsável da etapa
export function holderOf(board: BoardNodeData, task: BoardTask): string | undefined {
  return task.assignee ?? board.stages.find((s) => s.id === task.stage)?.owner
}

export function recordTaskEvent(task: BoardTask, who: string, text: string): void {
  task.log.push({ at: Date.now(), who, text })
  if (task.log.length > LOG_LIMIT) task.log.splice(0, task.log.length - LOG_LIMIT)
}

// Tarefa nova começa na etapa pedida ou, sem pedido, na primeira etapa que tem responsável
// (ela já sai andando); sem nenhum responsável, na primeira coluna.
export function createTask(
  board: BoardNodeData,
  opts: { title: string; detail?: string; stage?: FlowStage; createdBy?: string },
  who: string
): BoardTask {
  const stage = opts.stage ?? board.stages.find((s) => s.owner) ?? board.stages[0]
  const task: BoardTask = {
    id: board.nextId,
    title: opts.title,
    ...(opts.detail ? { detail: opts.detail } : {}),
    stage: stage.id,
    ...(opts.createdBy ? { createdBy: opts.createdBy } : {}),
    log: []
  }
  board.nextId += 1
  recordTaskEvent(task, who, t('agentsetup.task.log.created', { stage: stage.name }))
  board.tasks.push(task)
  return task
}

// Em quadros de fluxo, a etapa nova assume a responsabilidade. Cada tarefa de plano mantém seu agente.
export function moveTask(board: BoardNodeData, task: BoardTask, stage: FlowStage, who: string, note?: string): void {
  task.stage = stage.id
  delete task.handoff
  if (task.execution?.control?.state === 'paused' && isLastStage(board, stage.id)) delete task.execution.control
  if (!task.planStep) delete task.assignee
  delete task.returned
  recordTaskEvent(task, who, note ? `${stage.name}: ${note}` : t('agentsetup.task.log.moved', { stage: stage.name }))
  if (isLastStage(board, stage.id)) task.completedAt = task.log.at(-1)?.at
  else {
    delete task.completedAt
    delete task.seenCompletionAt
  }
}

// Próxima etapa (undefined se já está na última)
export function nextStage(board: BoardNodeData, task: BoardTask): FlowStage | undefined {
  return board.stages[stageIndex(board, task.stage) + 1]
}

// Para onde volta quando não passa: a etapa configurada ou a anterior
export function failStage(board: BoardNodeData, task: BoardTask): FlowStage {
  const current = board.stages.find((s) => s.id === task.stage)
  const configured = current?.onFail ? board.stages.find((s) => s.id === current.onFail) : undefined
  return configured ?? board.stages[Math.max(0, stageIndex(board, task.stage) - 1)]
}

// O último resumo deixado na tarefa, para quem a recebe saber o que já foi feito
export function lastNote(task: BoardTask): string | undefined {
  for (let i = task.log.length - 1; i >= 0; i--) {
    const text = task.log[i].text
    const colon = text.indexOf(': ')
    if (colon > 0) return `${task.log[i].who} — ${text.slice(colon + 2)}`
  }
  return undefined
}

export function boardAttention(workspaceId: string, boardId: string, board: BoardNodeData): AttentionItem[] {
  const knownTasks = new Map(board.tasks.map((task) => [task.id, task]))
  return board.tasks.flatMap((task): AttentionItem[] => {
    const execution = taskExecution(board, task)
    if (execution?.control?.state === 'cancelled') return []
    const stage = board.stages.find((step) => step.id === task.stage)?.name ?? t('backend.board.currentStage')
    const since = task.log.at(-1)?.at ?? execution?.startedAt ?? 0
    const entry = (kind: AttentionItem['kind'], detail: string, at = since): AttentionItem => ({
      id: `${workspaceId}:${boardId}:${task.id}`, workspaceId, nodeId: boardId, taskId: task.id, stage,
      kind, title: `#${task.id} ${task.title}`, detail, since: at
    })
    const review = pendingGitDelivery(task)
    if (review) return [{
      ...entry('review', t('backend.board.reviewCommit', { commit: review.commit.slice(0, 12) }), review.at),
      deliveryId: review.id, commit: review.commit
    }]
    if (task.attempt?.state === 'uncertain') return [entry('uncertain',
      task.checkout?.error ?? t('backend.board.checkLastSend'))]
    if (task.returned && task.attempt?.state !== 'accepted') return [entry('returned', task.returned.reason, task.returned.at)]
    if (awaitsPerson(board, task)) return [entry('review', t('backend.board.awaitsPerson'))]
    if (!execution) return []
    if (isLastStage(board, task.stage)) {
      const unseen = unseenCompletion(workspaceId, board, task)
      if (task.execution && needsIntegration(workspaceId, board, task)) return [entry('integration', t('backend.board.awaitingIntegration'))]
      return unseen ? [entry('completed', t('backend.board.resultReady'), unseen)] : []
    }
    if (!execution.startedAt) return task.execution ? [entry('draft', t('backend.board.draftReady'))] : []
    if (execution.control?.state === 'paused') return task.execution ? [entry('blocked', t('backend.board.paused'), execution.control.at)] : []
    const dependencies = pendingDependencies(board, task)
    if (dependencies.length) return [entry('blocked', t('backend.board.waitsFor', { tasks: dependencies.map((id) => `#${id} ${knownTasks.get(id)?.title ?? ''}`).join(', ') }))]
    if (task.handoff) return [entry('blocked', t('backend.board.waitsHandoff'))]
    if (task.attempt?.state === 'manual' || (task.execution && task.execution.mode !== 'automatic' && !task.attempt)) return [entry('blocked', t('backend.board.needsAgent'))]
    if (task.execution || task.attempt) return [entry('progress', task.attempt ? TASK_ATTEMPT_LABELS[task.attempt.state] : t('backend.board.following'))]
    return []
  })
}

export function describeBoard(board: BoardNodeData, titleOf: (id: string) => string | undefined): string {
  const lines = [t('agentsetup.board.title', { title: board.title })]
  for (const stage of board.stages) {
    const owner = stage.owner ? titleOf(stage.owner) : undefined
    const tasks = board.tasks.filter((t) => t.stage === stage.id)
    const ownerText = owner ? t('agentsetup.board.owner', { owner }) : ''
    const doneText = stage.done ? t('agentsetup.board.stageDone', { done: stage.done }) : ''
    lines.push('', `## ${stage.name}${ownerText}${doneText}`)
    if (tasks.length === 0) lines.push(t('agentsetup.board.empty'))
    for (const task of tasks) {
      const assignee = task.assignee ? t('agentsetup.board.with', { name: titleOf(task.assignee) ?? '?' }) : ''
      const status = task.attempt ? ` · ${TASK_ATTEMPT_LABELS[task.attempt.state]}` : ''
      lines.push(`  #${task.id} ${task.title}${assignee}${status}`)
    }
  }
  return lines.join('\n')
}

export function describeTask(board: BoardNodeData, task: BoardTask, titleOf: (id: string) => string | undefined): string {
  const stage = board.stages.find((s) => s.id === task.stage)
  const holder = holderOf(board, task)
  const lines = [
    t('agentsetup.task.header', { id: task.id, title: task.title, board: board.title }),
    t('agentsetup.task.stage', { stage: stage?.name ?? '?' }) + (holder ? t('agentsetup.task.holder', { name: titleOf(holder) ?? '?' }) : '')
  ]
  const control = taskExecution(board, task)?.control?.state
  if (control) lines.push(control === 'paused' ? t('agentsetup.task.paused') : t('agentsetup.task.cancelled'))
  if (task.handoff) lines.push(t('agentsetup.task.handoff'))
  if (task.attempt) lines.push(t('agentsetup.task.attempt', { state: TASK_ATTEMPT_LABELS[task.attempt.state] }))
  if (task.execution && !task.execution.startedAt) lines.push(t('agentsetup.task.draft'))
  if (task.detail) lines.push(t('agentsetup.task.detail', { detail: task.detail }))
  if (task.execution?.criteria) lines.push(t('agentsetup.task.criteria', { criteria: task.execution.criteria }))
  if (task.planStep?.criteria) lines.push(t('agentsetup.task.stepCriteria', { criteria: task.planStep.criteria }))
  if (task.requiredDeliveryStage === task.stage) lines.push(t('agentsetup.task.requiresGit'))
  if (task.delivery) {
    const delivery = task.delivery
    const decision = delivery.review?.decision
    const status = t(decision === 'approved' ? 'agentsetup.task.delivery.approved' : decision === 'rejected' ? 'agentsetup.task.delivery.rejected' : 'agentsetup.task.delivery.review')
    lines.push(t('agentsetup.task.delivery', { commit: delivery.commit, status }))
  }
  if (task.execution?.mode === 'automatic') {
    const steps = planTasks(board, task.execution.id)
    lines.push(t('agentsetup.task.steps', { list: steps.map((step) => '#' + step.id + ' ' + step.title).join(', ') }))
  }
  const pending = pendingDependencies(board, task)
  if (pending.length) lines.push(t('agentsetup.task.waits', { list: pending.map((id) => '#' + id).join(', ') }))
  if (stage?.done) lines.push(t('agentsetup.task.done', { done: stage.done }))
  lines.push(t('agentsetup.task.history'))
  for (const l of task.log) {
    lines.push(`  ${new Date(l.at).toLocaleTimeString(localeOf(), { hour: '2-digit', minute: '2-digit' })} ${l.who}: ${l.text}`)
  }
  return lines.join('\n')
}
