import { planTasks } from '@shared/execution-plan'
import type { BoardNodeData, EdgeData, GeneratorNodeData, NoteNodeData, PortalNodeData, SavedTeam } from '@shared/ipc'
import type { AppNode } from '../store/workspace'

// Monta uma equipe (para salvar ou exportar como partitura) a partir dos itens do projeto:
// agentes (tipo, modelo e papel), notas, quadros (o fluxo, sem as tarefas), portals, geradores
// de imagem (a receita, sem as imagens) e as ligações entre eles.
export function teamFromNodes(
  nodes: AppNode[],
  edges: { source: string; target: string; data?: unknown }[],
  name: string,
  description: string
): SavedTeam {
  const keys = new Map<string, string>()
  // A versão 1.x mostra a equipe num canvas: cada item ganha um lugar numa grade
  let placed = 0
  const place = (): { x: number; y: number; width: number; height: number } => {
    const n = placed++
    return { x: (n % 3) * 740, y: Math.floor(n / 3) * 480, width: 680, height: 420 }
  }

  const members: SavedTeam['members'] = []
  for (const n of nodes) {
    if (n.type !== 'terminal') continue
    const key = `m${members.length}`
    keys.set(n.id, key)
    members.push({
      key,
      title: n.data.title,
      ...(n.data.roleId ? { roleId: n.data.roleId } : {}),
      kind: n.data.kind,
      ...(n.data.model ? { model: n.data.model } : {}),
      ...place()
    })
  }

  const extras: SavedTeam['extras'] = []
  const extraKey = (id: string): string => {
    const key = `x${extras.length}`
    keys.set(id, key)
    return key
  }
  for (const n of nodes) {
    if (n.type === 'note') {
      extras.push({ key: extraKey(n.id), type: 'note', ...place(), data: { title: n.data.title, text: n.data.text } as NoteNodeData })
    } else if (n.type === 'portal') {
      extras.push({ key: extraKey(n.id), type: 'portal', ...place(), data: { title: n.data.title, url: n.data.url } as PortalNodeData })
    } else if (n.type === 'generator') {
      const { title, prompt, negative, checkpoint, width, height, steps, cfg, seed } = n.data
      const data: GeneratorNodeData = { title, prompt, negative, checkpoint, width, height, steps, cfg, seed, images: [] }
      extras.push({ key: extraKey(n.id), type: 'generator', ...place(), data })
    }
  }
  // Quadros por último: os responsáveis das etapas viram a key do membro (quem não está junto,
  // a etapa fica sem responsável)
  for (const n of nodes) {
    if (n.type !== 'board') continue
    const stages = n.data.stages.map((s) => ({ ...s, owner: s.owner ? keys.get(s.owner) : undefined }))
    extras.push({ key: extraKey(n.id), type: 'board', ...place(), data: { title: n.data.title, stages, tasks: [], nextId: 1 } as BoardNodeData })
  }

  const links: SavedTeam['links'] = edges
    .filter((e) => keys.has(e.source) && keys.has(e.target))
    .map((e) => {
      const d = (e.data ?? {}) as EdgeData
      const data: EdgeData = {
        ...(d.kind === 'comanda' ? { kind: 'comanda' } : {}),
        ...(d.readOnly ? { readOnly: true } : {}),
        ...(d.label ? { label: d.label } : {})
      }
      return { a: keys.get(e.source)!, b: keys.get(e.target)!, ...(Object.keys(data).length ? { data } : {}) }
    })

  const plans = nodes.flatMap((node) => {
    if (node.type !== 'board') return []
    const root = node.data.tasks.find((task) => task.execution?.mode === 'automatic')
    return root?.execution ? [planTasks(node.data, root.execution.id)] : []
  })
  const agentKeys = new Map(nodes.filter((node) => node.type === 'terminal' && node.data.kind !== 'shell')
    .map((node) => [node.id, keys.get(node.id)!]))
  const steps = plans.length === 1 ? plans[0] : []
  const executionPlan = steps.length && steps.every((task) => task.assignee && agentKeys.has(task.assignee))
    ? steps.map((task) => ({
        key: 'step-' + task.id, title: task.title, detail: task.detail, assignee: agentKeys.get(task.assignee!)!,
        dependsOn: task.planStep!.dependsOn.map((dependency) => 'step-' + dependency),
        ...(task.requiredDeliveryStage ? { requireGit: true } : {}),
        ...(task.planStep?.criteria ? { criteria: task.planStep.criteria } : {})
      }))
    : undefined
  return { id: 'eq-' + crypto.randomUUID().slice(0, 8), name, description, members, extras, links,
    ...(executionPlan ? { executionPlan } : {}) }
}
