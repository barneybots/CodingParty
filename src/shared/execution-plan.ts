import { getLanguage, translate, type Lang } from './i18n'
import { pendingGitDelivery, type BoardExecution, type BoardNodeData, type BoardTask, type ExecutionPlanStep } from './ipc'

export const MAX_EXECUTION_STEPS = 20

// A validação é a mesma no formulário, no arquivo de partitura e no processo principal.
// As mensagens saem no idioma atual; quem responde a um agente pode pedir outro idioma em lang.
export function validateExecutionPlan(raw: unknown, assignees: ReadonlySet<string>, lang: Lang = getLanguage()): ExecutionPlanStep[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_EXECUTION_STEPS) {
    throw new Error(translate(lang, 'execution.plan.stepCount', { max: MAX_EXECUTION_STEPS }))
  }
  const steps: ExecutionPlanStep[] = raw.map((step) => {
    if (!step || typeof step !== 'object' || typeof step.key !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(step.key) ||
        typeof step.title !== 'string' || !step.title.trim() || step.title.length > 140 ||
        (step.detail !== undefined && (typeof step.detail !== 'string' || step.detail.length > 2000)) ||
        (step.criteria !== undefined && (typeof step.criteria !== 'string' || step.criteria.length > 1000)) ||
        (step.requireGit !== undefined && typeof step.requireGit !== 'boolean') ||
        !Array.isArray(step.dependsOn) || step.dependsOn.length >= MAX_EXECUTION_STEPS ||
        !step.dependsOn.every((dependency: unknown) => typeof dependency === 'string')) {
      throw new Error(translate(lang, 'execution.plan.checkTask'))
    }
    if (typeof step.assignee !== 'string' || !assignees.has(step.assignee)) {
      throw new Error(translate(lang, 'execution.plan.pickAgent'))
    }
    return { key: step.key, title: step.title.trim(), detail: step.detail?.trim() || undefined,
      assignee: step.assignee, dependsOn: [...new Set<string>(step.dependsOn)],
      ...(step.requireGit ? { requireGit: true } : {}),
      ...(step.criteria?.trim() ? { criteria: step.criteria.trim() } : {}) }
  })

  const byKey = new Map(steps.map((step) => [step.key, step]))
  if (byKey.size !== steps.length) throw new Error(translate(lang, 'execution.plan.duplicateKeys'))
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (key: string): void => {
    if (visited.has(key)) return
    if (visiting.has(key)) throw new Error(translate(lang, 'execution.plan.cycle'))
    const step = byKey.get(key)
    if (!step) throw new Error(translate(lang, 'execution.plan.missingDependency'))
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

// Um agente terminou e a etapa seguinte não tem ninguém: quem confere é a pessoa
export function awaitsPerson(board: BoardNodeData, task: BoardTask): boolean {
  const index = board.stages.findIndex((stage) => stage.id === task.stage)
  return index > 0 && index < board.stages.length - 1 && !task.execution && !task.planStep && !task.assignee &&
    !board.stages[index].owner && !pendingGitDelivery(task) && Boolean(task.lastHolder)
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
