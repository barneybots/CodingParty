import { validateExecutionPlan } from '@shared/execution-plan'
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
  if (!cwd || !(await window.spacepart.files.info(cwd)).folder) throw new Error('Escolha uma pasta de trabalho existente.')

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
  if (state.workspaceId !== workspaceId) throw new Error('O projeto da execução foi trocado.')
  const blueprint = buildTeam(savedTemplate(team), [], cwd)
  const originalBoard = blueprint.items.find((item) => item.type === 'board')
  const board: TeamItem = {
    key: originalBoard?.key ?? crypto.randomUUID(), type: 'board',
    x: originalBoard?.x ?? 0, y: originalBoard?.y ?? Math.max(...blueprint.items.map((item) => item.y + item.height)) + 60,
    width: originalBoard?.width ?? 1060, height: Math.max(originalBoard?.height ?? 0, 460),
    data: {
      title: 'Plano · ' + request.title.trim(),
      executionBoard: true, tasks: [], nextId: 1,
      stages: [{ id: 'work', name: 'Executar' }, { id: 'done', name: 'Concluída' }]
    }
  }
  blueprint.items = [...blueprint.items.filter((item) => item !== originalBoard), board].map((item) =>
    item.type === 'terminal' ? { ...item, data: { ...(item.data as TerminalNodeData), unloaded: true } } : item
  )
  const assignees = [...new Set(steps.map((step) => step.assignee))]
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
      plan: { name: team.name, steps: steps.map((step) => ({ ...step, assignee: ids.get(step.assignee)! })) }
    }, updated.toFile(), updated.topology())
  } catch (error) {
    if (useWorkspace.getState().workspaceId === workspaceId) {
      updated.removeNodes([groupId, ...ids.values()])
      saveNow()
    }
    throw error
  }
  if (useWorkspace.getState().workspaceId === workspaceId) {
    if (location.boardId === ids.get(board.key)) updated.setUnloaded(assignees.map((id) => ids.get(id)!), false)
    else updated.removeNodes([groupId, ...ids.values()])
    saveNow()
  }
  return location
}
