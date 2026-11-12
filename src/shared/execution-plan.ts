import { pendingGitDelivery, type BoardExecution, type BoardNodeData, type BoardTask, type ExecutionPlanStep } from './ipc'

export const MAX_EXECUTION_STEPS = 20

// A validação é a mesma no formulário, no arquivo de partitura e no processo principal.
export function validateExecutionPlan(raw: unknown, assignees: ReadonlySet<string>): ExecutionPlanStep[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_EXECUTION_STEPS) {
    throw new Error('O plano precisa ter de 1 a ' + MAX_EXECUTION_STEPS + ' tarefas.')
  }
  const steps: ExecutionPlanStep[] = raw.map((step) => {
    if (!step || typeof step !== 'object' || typeof step.key !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(step.key) ||
        typeof step.title !== 'string' || !step.title.trim() || step.title.length > 140 ||
        (step.detail !== undefined && (typeof step.detail !== 'string' || step.detail.length > 2000)) ||
        (step.criteria !== undefined && (typeof step.criteria !== 'string' || step.criteria.length > 1000)) ||
        (step.requireGit !== undefined && typeof step.requireGit !== 'boolean') ||
        !Array.isArray(step.dependsOn) || step.dependsOn.length >= MAX_EXECUTION_STEPS ||
        !step.dependsOn.every((dependency: unknown) => typeof dependency === 'string')) {
      throw new Error('Preencha o nome e confira os dados de cada tarefa.')
    }
    if (typeof step.assignee !== 'string' || !assignees.has(step.assignee)) {
      throw new Error('Escolha um agente da equipe para cada tarefa.')
    }
    return { key: step.key, title: step.title.trim(), detail: step.detail?.trim() || undefined,
      assignee: step.assignee, dependsOn: [...new Set<string>(step.dependsOn)],
      ...(step.requireGit ? { requireGit: true } : {}),
      ...(step.criteria?.trim() ? { criteria: step.criteria.trim() } : {}) }
  })

  const byKey = new Map(steps.map((step) => [step.key, step]))
  if (byKey.size !== steps.length) throw new Error('Há tarefas com identificadores duplicados.')
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (key: string): void => {
    if (visited.has(key)) return
    if (visiting.has(key)) throw new Error('Há um ciclo nas dependências. Revise quais tarefas precisam terminar primeiro.')
    const step = byKey.get(key)
    if (!step) throw new Error('Uma dependência aponta para uma tarefa que não existe no plano.')
    visiting.add(key)
    for (const dependency of step.dependsOn) visit(dependency)
    visiting.delete(key)
    visited.add(key)
  }
  for (const step of steps) visit(step.key)
  return steps
}

export function isolatedPlanKeys(steps: ExecutionPlanStep[]): Set<string> {
  const byKey = new Map(steps.map((step) => [step.key, step]))
  const isolated = new Map<string, boolean>()
  const needsCheckout = (key: string): boolean => {
    if (!isolated.has(key)) {
      const step = byKey.get(key)!
      isolated.set(key, Boolean(step.requireGit || step.dependsOn.some(needsCheckout)))
    }
    return isolated.get(key)!
  }
  return new Set(steps.filter((step) => needsCheckout(step.key)).map((step) => step.key))
}

export function taskExecution(board: BoardNodeData, task: BoardTask): BoardExecution | undefined {
  if (task.execution) return task.execution
  const id = task.planStep?.executionId
  return id ? board.tasks.find((candidate) => candidate.execution?.id === id)?.execution : undefined
}

export function hasActiveDeliveryReview(board: BoardNodeData): boolean {
  return board.tasks.some((task) => pendingGitDelivery(task) && taskExecution(board, task)?.control?.state !== 'cancelled')
}

export function planTasks(board: BoardNodeData, executionId: string): BoardTask[] {
  return board.tasks.filter((task) => task.planStep?.executionId === executionId)
}

export function pendingDependencies(board: BoardNodeData, task: BoardTask): number[] {
  const plan = task.planStep
  if (!plan) return []
  const done = board.stages.at(-1)?.id
  return plan.dependsOn.filter((id) => !board.tasks.some((candidate) =>
    candidate.id === id && candidate.planStep?.executionId === plan.executionId && candidate.stage === done
  ))
}
