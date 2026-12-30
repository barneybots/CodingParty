import type { EdgeData, SavedEdge } from '@shared/ipc'
import { useWorkspace, type AppNode, type BandFlowNode } from '../store/workspace'
import { teamsOf, terminals } from './agents'

// Equipes: uma lista de agentes com nome. Quem está junto pode conversar; com coordenador, ele
// manda nos outros. Por baixo, a permissão é uma ligação entre dois agentes: é ela que o bus confere.

const between = (edge: SavedEdge, a: string, b: string): boolean => (edge.source === a && edge.target === b) || (edge.source === b && edge.target === a)

const link = (source: string, target: string, data: EdgeData = {}): SavedEdge => ({
  id: `e-${crypto.randomUUID().slice(0, 8)}`, source, target, data
})

// Troca a ligação entre dois agentes: conversa, a comanda b, ou nenhuma
export function connect(a: string, b: string, how: 'talk' | 'lead' | 'none'): void {
  const { edges } = useWorkspace.getState()
  const rest = edges.filter((edge) => !between(edge, a, b))
  useWorkspace.setState({ edges: how === 'none' ? rest : [...rest, link(a, b, how === 'lead' ? { kind: 'comanda' } : {})] })
}

export const teamOf = (id: string): BandFlowNode | undefined => teamsOf(useWorkspace.getState().nodes).find((team) => team.data.members.includes(id))
export const teamById = (id: string): BandFlowNode | undefined => teamsOf(useWorkspace.getState().nodes).find((team) => team.id === id)

const patch = (teamId: string, data: Partial<BandFlowNode['data']>): void =>
  useWorkspace.setState((s) => ({ nodes: s.nodes.map((node) => (node.id === teamId && node.type === 'band' ? { ...node, data: { ...node.data, ...data } } : node)) }))

// Junta os agentes: todos conversam com todos (ou só com quem coordena, se já houver um)
export function createTeam(title: string, members: string[], lead?: string): string | null {
  for (const id of members) leave(id)
  const teamId = useWorkspace.getState().createBand(members, title)
  if (!teamId) return null
  members.forEach((a, i) => members.slice(i + 1).forEach((b) => connect(a, b, 'talk')))
  if (lead) setLead(teamId, lead)
  return teamId
}

export function join(teamId: string, id: string): void {
  const team = teamById(teamId)
  if (!team || team.data.members.includes(id)) return
  leave(id)
  useWorkspace.getState().addToBand(teamId, id)
  for (const other of team.data.members) connect(other, id, team.data.lead === other ? 'lead' : 'talk')
}

// Sai da equipe e deixa de falar com quem ficou nela
export function leave(id: string): void {
  const team = teamOf(id)
  if (!team) return
  for (const other of team.data.members) if (other !== id) connect(id, other, 'none')
  if (team.data.members.length < 2) return void useWorkspace.getState().dissolveBand(team.id)
  useWorkspace.getState().removeFromBand(team.id, id)
  if (team.data.lead === id) patch(team.id, { lead: undefined })
}

// Quem coordena manda nos outros, que só respondem a ele; entre si, os outros continuam como estavam
export function setLead(teamId: string, lead: string | undefined): void {
  const team = teamById(teamId)
  if (!team) return
  for (const id of team.data.members) {
    if (team.data.lead && id !== team.data.lead) connect(team.data.lead, id, 'talk')
  }
  if (lead) for (const id of team.data.members) if (id !== lead) connect(lead, id, 'lead')
  patch(teamId, { lead })
}

export function dissolve(teamId: string): void {
  const team = teamById(teamId)
  if (!team) return
  const { members } = team.data
  members.forEach((a, i) => members.slice(i + 1).forEach((b) => connect(a, b, 'none')))
  useWorkspace.getState().dissolveBand(teamId)
}

// Para uma nota, um quadro ou uma página: quem alcança, e se pode mexer
export type Access = 'write' | 'read' | 'none'

export function accessOf(itemId: string, agentId: string): Access {
  const { edges } = useWorkspace.getState()
  const reach = [agentId, teamOf(agentId)?.id].filter(Boolean) as string[]
  const found = edges.filter((edge) => reach.some((id) => between(edge, itemId, id)))
  if (!found.length) return 'none'
  return found.some((edge) => !(edge.data as EdgeData | undefined)?.readOnly) ? 'write' : 'read'
}

// O que vale para a equipe inteira é aberto em um acesso por agente antes de mudar
export function setAccess(itemId: string, agentIds: string[], access: Access): void {
  const levels = new Map(terminals().map((agent) => [agent.id, agentIds.includes(agent.id) ? access : accessOf(itemId, agent.id)]))
  const reach = new Set([...levels.keys(), ...teamsOf(useWorkspace.getState().nodes).map((team) => team.id)])
  const rest = useWorkspace.getState().edges.filter((edge) => !(edge.source === itemId && reach.has(edge.target)) && !(edge.target === itemId && reach.has(edge.source)))
  const added = [...levels].filter(([, level]) => level !== 'none').map(([id, level]) => link(id, itemId, level === 'read' ? { readOnly: true } : {}))
  useWorkspace.setState({ edges: [...rest, ...added] })
}

// Coisa nova do projeto: os agentes começam podendo ver e mexer
export const share = (itemId: string): void => setAccess(itemId, terminals().filter((agent) => agent.data.kind !== 'shell').map((agent) => agent.id), 'write')

// Quem entra na equipe alcança o que toda ela já alcançava
export function inherit(id: string, from: string[]): void {
  for (const node of useWorkspace.getState().nodes) {
    if (node.type === 'terminal' || node.type === 'band') continue
    const levels = from.map((other) => accessOf(node.id, other))
    if (levels.length && !levels.includes('none')) setAccess(node.id, [id], levels.includes('read') ? 'read' : 'write')
  }
}

// Agente novo: alcança o que já estava aberto a todos os outros. Sendo o primeiro, alcança tudo
export function welcome(id: string): void {
  const others = terminals().filter((agent) => agent.id !== id && agent.data.kind !== 'shell').map((agent) => agent.id)
  if (others.length) return inherit(id, others)
  for (const node of useWorkspace.getState().nodes) if (node.type !== 'terminal' && node.type !== 'band') setAccess(node.id, [id], 'write')
}

// A equipe e o que ela alcança, com um acesso por agente (para salvar ou exportar)
export function contentsOf(team: BandFlowNode): { nodes: AppNode[]; edges: SavedEdge[] } {
  const { nodes, edges } = useWorkspace.getState()
  const { members } = team.data
  const items = nodes.filter((node) => ['note', 'board', 'portal', 'generator'].includes(node.type!) && members.some((id) => accessOf(node.id, id) !== 'none'))
  const reach = items.flatMap((item) => members.flatMap((id) => {
    const level = accessOf(item.id, id)
    return level === 'none' ? [] : [link(id, item.id, level === 'read' ? { readOnly: true } : {})]
  }))
  return {
    nodes: [...nodes.filter((node) => members.includes(node.id)), ...items],
    edges: [...edges.filter((edge) => members.includes(edge.source) && members.includes(edge.target)), ...reach]
  }
}
