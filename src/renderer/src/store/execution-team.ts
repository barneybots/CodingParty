import { isolatedPlanKeys, validateExecutionPlan } from '@shared/execution-plan'
import { t } from '@shared/i18n'
import type { ExecutionLocation, ExecutionRequest, TerminalNodeData } from '@shared/ipc'
import { applyRolePlan, planRoles } from '../canvas/partituras'
import { buildTeam, savedTemplate, type TeamItem } from '../canvas/teams'
import type { AutomaticSetup } from '../dialogs/AutomaticPlanFields'
import { ensureRole, saveNow } from './persistence'
import { useWorkspace } from './workspace'

export async function createAutomaticExecution(
  workspaceId: string,
  setup: AutomaticSetup,
  request: Omit<ExecutionRequest, 'stage' | 'agentId' | 'plan'>
): Promise<ExecutionLocation> {
  const current = useWorkspace.getState()
  for (const node of current.nodes) {
    if (node.type !== 'board') continue
    const task = node.data.tasks.find((item) => item.execution?.id === request.id)
    if (task) return { boardId: node.id, taskId: task.id }
  }
  const steps = validateExecutionPlan(setup.steps, new Set(setup.team.members.filter((member) => member.kind !== 'shell').map((member) => member.key)))
  const cwd = setup.cwd.trim()
  if (!cwd || !(await window.spacepart.files.info(cwd)).folder) throw new Error(t('execution.auto.pickFolder'))

  const roles = useWorkspace.getState().roles
  const rolePlan = planRoles({
    formato: 'spacepart-partitura', versao: 1, nome: setup.team.name, descricao: setup.team.description,
    equipe: setup.team, papeis: setup.roles
  }, roles)
  const addedRoles = rolePlan.filter((item) => item.status !== 'igual').map((item) => item.role)
  if (addedRoles.length) {
    const next = [...roles, ...addedRoles]
    await window.spacepart.roles.save(next)
    useWorkspace.getState().setRoles(next)
  }
  const team = applyRolePlan(setup.team, rolePlan)
  for (const member of team.members) if (member.roleId) await ensureRole(member.roleId)

  const state = useWorkspace.getState()
  if (state.workspaceId !== workspaceId) throw new Error(t('execution.auto.workspaceChanged'))
  const blueprint = buildTeam(savedTemplate(team), [], cwd)
  const originalBoard = blueprint.items.find((item) => item.type === 'board')
  const board: TeamItem = {
    key: originalBoard?.key ?? crypto.randomUUID(), type: 'board',
    x: originalBoard?.x ?? 0, y: originalBoard?.y ?? Math.max(...blueprint.items.map((item) => item.y + item.height)) + 60,
    width: originalBoard?.width ?? 1060, height: Math.max(originalBoard?.height ?? 0, 460),
    data: {
      title: t('agenttext.execution.planBoard', { title: request.title.trim() }),
      executionBoard: true, tasks: [], nextId: 1,
      stages: [{ id: 'work', name: t('agenttext.stage.execute') }, { id: 'done', name: t('agenttext.stage.done') }]
    }
  }
  blueprint.items = [...blueprint.items.filter((item) => item !== originalBoard), board].map((item) =>
    item.type === 'terminal' ? { ...item, data: { ...(item.data as TerminalNodeData), unloaded: true } } : item
  )

  const templateLinks = [...blueprint.links]
  const isolated = isolatedPlanKeys(steps)
  const assigned = new Map<string, string>()
  const occupied = new Set(steps.filter((step) => !isolated.has(step.key)).map((step) => step.assignee))
  const bottom = Math.max(...blueprint.items.map((item) => item.y + item.height))
  for (const [index, step] of steps.entries()) {
    assigned.set(step.key, step.assignee)
    if (!isolated.has(step.key)) continue
    const template = blueprint.items.find((item) => item.key === step.assignee && item.type === 'terminal')!
    const data = { ...(template.data as TerminalNodeData), title: t('agenttext.execution.taskTitle', { title: template.data.title, n: index + 1 }) }
    if (!occupied.has(step.assignee)) {
      occupied.add(step.assignee)
      blueprint.items = blueprint.items.map((item) => item === template ? { ...item, data } : item)
      continue
    }
    const original = team.members.find((member) => member.key === step.assignee)!
    const key = crypto.randomUUID()
    blueprint.items.push({ ...template, key, x: (index % 3) * (template.width + 60),
      y: bottom + 60 + Math.floor(index / 3) * (template.height + 60), data: { ...data, title: t('agenttext.execution.taskTitle', { title: original.title, n: index + 1 }) } })
    const links = templateLinks.filter(([a, b]) => a === template.key || b === template.key)
    for (const [a, b, edge] of links) blueprint.links.push([a === template.key ? key : a, b === template.key ? key : b, edge])
    assigned.set(step.key, key)
  }
  const assignees = [...new Set(assigned.values())]
  for (const member of assignees) {
    const linked = blueprint.links.some(([a, b]) => (a === board.key && b === member) || (b === board.key && a === member))
    if (!linked) blueprint.links.push([board.key, member, { readOnly: true }])
  }

  const { x, y, zoom } = state.viewport
  const { groupId, ids } = state.addTeam(blueprint, { x: (window.innerWidth / 2 - x) / zoom, y: (window.innerHeight / 2 - y) / zoom })
  const updated = useWorkspace.getState()
  let location: ExecutionLocation
  try {
    location = await window.spacepart.bus.createExecution(workspaceId, ids.get(board.key)!, {
      ...request, stage: 'work',
      plan: { name: team.name, steps: steps.map((step) => ({ ...step, assignee: ids.get(assigned.get(step.key)!)! })) }
    }, updated.toFile(), updated.topology())
  } catch (error) {
    if (useWorkspace.getState().workspaceId === workspaceId) {
      updated.removeNodes([groupId, ...ids.values()])
      saveNow()
    }
    throw error
  }
  if (useWorkspace.getState().workspaceId === workspaceId) {
    if (location.boardId === ids.get(board.key)) {
      if (location.terminalFolders) updated.setTerminalFolders(location.terminalFolders)
      updated.setUnloaded(assignees.map((id) => ids.get(id)!), false)
    } else updated.removeNodes([groupId, ...ids.values()])
    saveNow()
  }
  return location
}
