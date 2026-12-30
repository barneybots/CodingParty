import { pendingDependencies, planTasks, taskExecution, awaitsPerson } from '@shared/execution-plan'
import { pendingGitDelivery, TASK_ATTEMPT_LABELS, type BoardAction, type BoardNodeData, type BoardTask, type FlowStage } from '@shared/ipc'
import { t } from '@shared/i18n'
import { needsIntegration } from '@shared/attention'
import { pushTopology, saveNow } from '../store/persistence'
import { useWorkspace, type BoardFlowNode } from '../store/workspace'
import { agentOf, goTo, stateNow, terminals } from './agents'
import { askText, choose, openTab, say, useShell } from './state'
import { share } from './teams'

// Tarefas: quem muda um quadro é o motor (agentes e tela passam pelas mesmas regras). Aqui a tela pede.

export const boards = (): BoardFlowNode[] => useWorkspace.getState().nodes.filter((node): node is BoardFlowNode => node.type === 'board')

export function useBoards(): BoardFlowNode[] {
  const nodes = useWorkspace((s) => s.nodes)
  return nodes.filter((node): node is BoardFlowNode => node.type === 'board')
}

export const act = (boardId: string, action: BoardAction): void => window.spacepart.bus.boardAction(useWorkspace.getState().workspaceId, boardId, action)

export function newBoard(): string {
  const id = useWorkspace.getState().addBoard()
  share(id)
  // O motor precisa conhecer o quadro antes da primeira tarefa
  saveNow()
  pushTopology()
  useShell.setState({ board: id, task: null })
  return id
}

export const lastStage = (board: BoardNodeData): FlowStage | undefined => board.stages.at(-1)
export const isDone = (board: BoardNodeData, task: BoardTask): boolean => task.stage === lastStage(board)?.id
export const holderOf = (board: BoardNodeData, task: BoardTask): string | undefined => task.assignee ?? board.stages.find((stage) => stage.id === task.stage)?.owner

export async function newTask(title = '', boardId?: string): Promise<void> {
  const text = title || (await askText(t('con.task.title'), '', { placeholder: t('con.task.placeholder') }))
  if (!text) return
  const agents = terminals().filter((agent) => agent.data.kind !== 'shell')
  const open = boards().filter((board) => !board.data.executionBoard)
  const chosen = open.find((board) => board.id === (boardId ?? useShell.getState().board)) ?? open[0]
  // Um quadro com responsáveis já sabe para quem a tarefa vai
  const owned = chosen?.data.stages.some((stage) => stage.owner)
  let assignee: string | null = ''
  if (agents.length && !owned) {
    assignee = await choose<string>(t('con.task.who'), [
      ...agents.map((agent) => ({ label: agent.data.title, hint: t('con.task.whoHint'), value: agent.id })),
      { label: t('con.task.nobody'), hint: t('con.task.nobodyHint'), value: '' }
    ])
    if (assignee === null) return
  }
  const target = chosen?.id ?? newBoard()
  act(target, { type: 'create', title: text.split('\n')[0].slice(0, 200), ...(text.includes('\n') ? { detail: text } : {}), ...(assignee ? { assignee } : {}) })
  useShell.setState({ board: target })
  openTab('board')
}

export function openTask(boardId: string, taskId: number): void {
  openTab('board')
  useShell.setState({ board: boardId, task: taskId, side: 'task', agent: null })
}

export async function giveBack(boardId: string, task: BoardTask): Promise<void> {
  const reason = await askText(t('con.task.backTitle', { title: task.title }), '', { placeholder: t('con.task.backPlaceholder'), long: true })
  if (reason) act(boardId, { type: 'return', taskId: task.id, reason })
}

export function approve(board: BoardFlowNode, task: BoardTask): void {
  const { stages } = board.data
  const next = stages[stages.findIndex((stage) => stage.id === task.stage) + 1]
  if (next) act(board.id, { type: 'move', taskId: task.id, stage: next.id })
}

export async function removeBoard(board: BoardFlowNode): Promise<void> {
  const sure = await choose(t('execution.board.deleteTitle', { title: board.data.title }), [
    { label: t('con.back'), hint: t('con.close.keep'), value: false },
    { label: t('execution.board.deleteConfirm'), hint: t('execution.board.deleteMessage'), value: true, danger: true }
  ])
  if (!sure) return
  useWorkspace.getState().removeNodes([board.id])
  useShell.setState({ board: null, task: null })
  say(t('con.board.removed', { name: board.data.title }))
}

export { awaitsPerson }

export interface TaskState {
  label: string
  tone: '' | 'ok' | 'warn' | 'error'
  // Andamento de um plano automático
  percent?: number
}

export function stateOfTask(board: BoardNodeData, task: BoardTask): TaskState {
  const { workspaceId } = useWorkspace.getState()
  const execution = task.execution
  const managed = taskExecution(board, task)
  const done = isDone(board, task)
  if (managed?.control?.state === 'cancelled' && !done) return { label: t(execution ? 'execution.task.runCancelled' : 'execution.task.cancelled'), tone: '' }
  if (needsIntegration(workspaceId, board, task)) return { label: t('execution.task.integrationPending'), tone: 'warn' }
  if (execution?.mode === 'automatic') {
    const steps = planTasks(board, execution.id)
    const ready = steps.filter((step) => isDone(board, step)).length
    const label = t('execution.task.stepsDone', { done: ready, total: steps.length })
    if (!execution.startedAt) return { label: t('execution.task.draft'), tone: 'warn' }
    return { label: execution.control?.state === 'paused' ? t('execution.task.pausedWith', { label }) : label, tone: done ? 'ok' : '', percent: steps.length ? (ready / steps.length) * 100 : 0 }
  }
  if (done) return { label: '', tone: 'ok' }
  if (pendingGitDelivery(task)) return { label: t('execution.task.awaitingGitReview'), tone: 'warn' }
  if (awaitsPerson(board, task)) return { label: t('con.task.review'), tone: 'warn' }
  if (execution && !execution.startedAt) return { label: t('execution.task.draft'), tone: 'warn' }
  if (managed?.control?.state === 'paused') return { label: t('execution.task.runPaused'), tone: '' }
  const waits = pendingDependencies(board, task)
  if (waits.length) return { label: t('execution.task.waitingFor', { list: waits.map((id) => `#${id}`).join(', ') }), tone: '' }
  if (task.attempt?.state === 'uncertain') return { label: TASK_ATTEMPT_LABELS.uncertain, tone: 'warn' }
  if (task.returned && task.attempt?.state !== 'accepted') return { label: `${t('execution.task.returnedPrefix')}${task.returned.reason}`, tone: 'warn' }
  if (task.handoff) return { label: t('execution.task.awaitingPrevious'), tone: '' }
  const holder = agentOf(task.attempt?.holder)
  if (task.attempt?.state === 'pending' && holder) {
    const state = stateNow(holder)
    if (state === 'off') return { label: t('execution.task.agentUnloaded'), tone: 'warn' }
    if (state === 'waiting') return { label: t('execution.task.agentWaiting'), tone: 'warn' }
    if (state === 'working') return { label: t('execution.task.agentBusy'), tone: '' }
  }
  if (task.attempt) return { label: TASK_ATTEMPT_LABELS[task.attempt.state], tone: '' }
  if (task.requiredDeliveryStage === task.stage) return { label: t('execution.task.requiresGit'), tone: '' }
  if (task.planStep) return { label: t(task.assignee ? 'execution.task.agentLeft' : 'execution.task.manualDelivery'), tone: 'warn' }
  return { label: '', tone: '' }
}

export const goToHolder = (id: string | undefined): void => void (id && goTo(id))
