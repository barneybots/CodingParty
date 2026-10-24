import type { BoardNodeData, BoardTask, FlowStage } from '@shared/ipc'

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

function log(task: BoardTask, who: string, text: string): void {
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
  log(task, who, `criou em ${stage.name}`)
  board.tasks.push(task)
  return task
}

// Muda de etapa. Quem estava designado deixa de estar: na etapa nova vale o responsável dela.
export function moveTask(board: BoardNodeData, task: BoardTask, stage: FlowStage, who: string, note?: string): void {
  task.stage = stage.id
  delete task.assignee
  log(task, who, note ? `${stage.name}: ${note}` : `moveu para ${stage.name}`)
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

export function describeBoard(board: BoardNodeData, titleOf: (id: string) => string | undefined): string {
  const lines = [`Quadro ${board.title}`]
  for (const stage of board.stages) {
    const owner = stage.owner ? titleOf(stage.owner) : undefined
    const tasks = board.tasks.filter((t) => t.stage === stage.id)
    lines.push('', `## ${stage.name}${owner ? ` (responsável: ${owner})` : ''}${stage.done ? ` — pronto quando: ${stage.done}` : ''}`)
    if (tasks.length === 0) lines.push('  (vazia)')
    for (const t of tasks) {
      const assignee = t.assignee ? ` [com ${titleOf(t.assignee) ?? '?'}]` : ''
      lines.push(`  #${t.id} ${t.title}${assignee}`)
    }
  }
  return lines.join('\n')
}

export function describeTask(board: BoardNodeData, task: BoardTask, titleOf: (id: string) => string | undefined): string {
  const stage = board.stages.find((s) => s.id === task.stage)
  const holder = holderOf(board, task)
  const lines = [
    `#${task.id} ${task.title} (quadro ${board.title})`,
    `Etapa: ${stage?.name ?? '?'}${holder ? ` · com ${titleOf(holder) ?? '?'}` : ''}`
  ]
  if (task.detail) lines.push(`Detalhe: ${task.detail}`)
  if (stage?.done) lines.push(`Pronto quando: ${stage.done}`)
  lines.push('Histórico:')
  for (const l of task.log) {
    lines.push(`  ${new Date(l.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} ${l.who}: ${l.text}`)
  }
  return lines.join('\n')
}
