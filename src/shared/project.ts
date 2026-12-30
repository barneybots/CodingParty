import type {
  BoardNodeData,
  EdgeData,
  FileNodeData,
  GeneratorNodeData,
  NodeKind,
  NoteNodeData,
  PortalNodeData,
  Role,
  SavedNode,
  TerminalNodeData,
  Topology,
  TreeNodeData
} from './ipc'

// Regras de um projeto que valem igual na tela e no motor (src/core), que trabalha com o arquivo
// salvo quando o projeto não está aberto.

interface ProjectNode {
  id: string
  type?: NodeKind
  data: SavedNode['data']
}

interface ProjectEdge {
  source: string
  target: string
  data?: EdgeData | Record<string, unknown>
}

// Quem existe no projeto e quem está ligado a quem, do jeito que o bus e o motor usam
export function buildTopology(nodes: ProjectNode[], edges: ProjectEdge[], roles: Role[]): Topology {
  const topology: Required<Topology> = { terminals: [], notes: [], portals: [], boards: [], files: [], generators: [], edges: [] }
  const members = new Map<string, string[]>()
  for (const { id, type, data } of nodes) {
    if (type === 'terminal') {
      const { title, kind, roleId, host, delegatedBy, cwd, model, bypass, archived, forkOf, modelName, effort, mode } = data as TerminalNodeData
      if (archived) continue
      topology.terminals.push({
        id, title, kind, roleId, delegatedBy,
        role: roles.find((r) => r.id === roleId)?.name,
        remote: host && host.type !== 'local' ? host.type : undefined,
        launch: { cwd, host, model, bypass: bypass === true, fork: forkOf, modelName, effort, mode }
      })
    } else if (type === 'note') {
      const { title, text } = data as NoteNodeData
      topology.notes.push({ id, title, text })
    } else if (type === 'portal') {
      const { title, url } = data as PortalNodeData
      topology.portals.push({ id, title, url })
    } else if (type === 'board') {
      topology.boards.push({ id, ...(data as BoardNodeData) })
    } else if (type === 'file') {
      const { title, path } = data as FileNodeData
      topology.files.push({ id, title, path })
    } else if (type === 'tree') {
      const { title, root } = data as TreeNodeData
      topology.files.push({ id, title, path: root })
    } else if (type === 'generator') {
      const { title, images, prompt, negative, checkpoint, width, height, steps, cfg, seed } = data as GeneratorNodeData
      topology.generators.push({ id, title, images: (images ?? []).slice(0, 3), settings: { prompt, negative, checkpoint, width, height, steps, cfg, seed } })
    } else if (type === 'band') members.set(id, (data as { members: string[] }).members)
  }
  // Uma ligação com a banda vale para cada membro dela
  const expand = (id: string): string[] => members.get(id) ?? [id]
  for (const edge of edges) {
    const { kind, readOnly } = (edge.data ?? {}) as EdgeData
    const link = { ...(kind === 'comanda' ? { kind } : {}), ...(readOnly ? { readOnly: true } : {}) }
    for (const a of expand(edge.source)) for (const b of expand(edge.target)) if (a !== b) topology.edges.push({ ...link, a, b })
  }
  return topology
}

// Nomes únicos: o nome é como os agentes se chamam na CLI
export function uniqueName(base: string, taken: string[]): string {
  const used = new Set(taken.map((name) => name.trim().toLowerCase()))
  if (!used.has(base.toLowerCase())) return base
  for (let i = 2; ; i++) if (!used.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`
}

export const appendLine = (text: string, line: string): string => (text ? `${text}\n${line}` : line)

// O texto já tem esta entrada (uma ou mais linhas inteiras)?
export const hasEntry = (text: string, entry: string): boolean => `\n${text}\n`.includes(`\n${entry}\n`)

// Quem coordena aparece primeiro na lista da banda
const MAESTRO_ROLES = new Set(['cerebro', 'lider', 'regente'])

export function maestrosFirst<T>(members: T[], roleOf: (member: T) => string | undefined, roles: Role[]): T[] {
  const isMaestro = (member: T): boolean => {
    const id = roleOf(member)
    return MAESTRO_ROLES.has(id ?? '') || Boolean(roles.find((r) => r.id === id)?.coordinatorOnly)
  }
  return [...members.filter(isMaestro), ...members.filter((member) => !isMaestro(member))]
}

export function findRoleByName(wanted: string | undefined, roles: Role[]): Role | undefined {
  const name = wanted?.trim().toLowerCase()
  return name ? roles.find((r) => r.id.toLowerCase() === name || r.name.toLowerCase() === name) : undefined
}

// Imagens guardadas no gerador (as antigas continuam na pasta mesmo saindo da lista)
export const MAX_GENERATOR_IMAGES = 60
