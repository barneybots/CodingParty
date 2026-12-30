import type {
  BandNodeData,
  BoardNodeData,
  EdgeData,
  FileNodeData,
  FloorInfo,
  GeneratorNodeData,
  GroupNodeData,
  MigratedProject,
  NodeKind,
  NoteNodeData,
  PortalNodeData,
  SavedEdge,
  SavedNode,
  ShapeNodeData,
  TerminalNodeData,
  TreeNodeData,
  WorkspaceFile
} from './ipc'
import { uniqueName } from './project'

// O projeto como fica no disco a partir do 2.0: listas por tipo e quem alcança o quê, sem posições
// nem desenhos. Por dentro o app continua trabalhando com nós e ligações (WorkspaceFile); a troca
// acontece só na hora de ler e de gravar.

type With<T> = { id: string } & T

export interface ProjectFile {
  version: 2
  name: string
  agents: With<TerminalNodeData>[]
  teams: With<BandNodeData>[]
  notes: With<NoteNodeData>[]
  boards: With<BoardNodeData>[]
  pages: With<PortalNodeData>[]
  // folder: o item é uma pasta inteira
  files: { id: string; title: string; path: string; folder?: true }[]
  generators: With<GeneratorNodeData>[]
  // a alcança b. Entre agentes: conversam ou, com lead, a manda em b. Com uma nota, um quadro ou uma
  // página: pode mexer ou, com readOnly, só ler. Uma equipe vale por todos dela.
  links: { a: string; b: string; lead?: true; readOnly?: true }[]
  drafts?: Record<string, string>
  settings: WorkspaceFile['settings']
  // Cópia isolada em git worktrees
  copy?: FloorInfo
}

export const PROJECT_VERSION = 2

export function toProject(ws: WorkspaceFile): ProjectFile {
  const of = <T>(type: NodeKind): With<T>[] => ws.nodes.filter((node) => node.type === type).map(({ id, data }) => ({ ...(data as T), id }))
  const known = new Set(ws.nodes.filter(({ type }) => type !== 'shape' && type !== 'frame').map(({ id }) => id))
  return {
    version: PROJECT_VERSION,
    name: ws.name,
    agents: of<TerminalNodeData>('terminal'),
    teams: of<BandNodeData>('band').map(({ active: _, ...team }) => team as With<BandNodeData>),
    notes: of<NoteNodeData>('note'),
    boards: of<BoardNodeData>('board'),
    pages: of<PortalNodeData>('portal'),
    files: ws.nodes.flatMap(({ id, type, data }): ProjectFile['files'] => {
      if (type === 'file') return [{ id, title: data.title, path: (data as FileNodeData).path }]
      return type === 'tree' ? [{ id, title: data.title, path: (data as TreeNodeData).root, folder: true }] : []
    }),
    generators: of<GeneratorNodeData>('generator'),
    links: ws.edges.filter(({ source, target }) => known.has(source) && known.has(target)).map(({ source: a, target: b, data }) => ({
      a, b,
      ...(data?.kind === 'comanda' ? { lead: true as const } : {}),
      ...(data?.readOnly ? { readOnly: true as const } : {})
    })),
    ...(ws.drafts && Object.keys(ws.drafts).length ? { drafts: ws.drafts } : {}),
    settings: ws.settings,
    ...(ws.floor ? { copy: ws.floor } : {})
  }
}

export function fromProject(p: ProjectFile): WorkspaceFile {
  const nodes = (type: NodeKind, list: { id: string }[] = []): SavedNode[] =>
    list.map(({ id, ...data }) => ({ id, type, data: data as unknown as SavedNode['data'] }))
  return {
    version: 1,
    name: p.name,
    nodes: [
      ...nodes('terminal', p.agents),
      ...nodes('band', p.teams),
      ...nodes('note', p.notes),
      ...nodes('board', p.boards),
      ...nodes('portal', p.pages),
      ...(p.files ?? []).flatMap(({ id, title, path, folder }) => (folder ? nodes('tree', [{ id, title, root: path } as { id: string }]) : nodes('file', [{ id, title, path } as { id: string }]))),
      ...nodes('generator', p.generators)
    ],
    edges: (p.links ?? []).map(({ a, b, lead, readOnly }, i): SavedEdge => {
      const data: EdgeData = { ...(lead ? { kind: 'comanda' } : {}), ...(readOnly ? { readOnly: true } : {}) }
      return { id: `e-${i}`, source: a, target: b, ...(Object.keys(data).length ? { data } : {}) }
    }),
    drafts: p.drafts ?? {},
    settings: p.settings ?? {},
    ...(p.copy ? { floor: p.copy } : {})
  }
}

// Lê os dois formatos: o de agora e o do canvas (nas cópias de segurança e na conversão)
export function parseProject(json: unknown): WorkspaceFile {
  const file = json as ProjectFile | WorkspaceFile
  if (file.version === 2 && Array.isArray(file.agents)) return fromProject(file)
  if (file.version === 1 && Array.isArray(file.nodes) && Array.isArray(file.edges)) return file
  throw new Error(`versão desconhecida: ${String(file.version)}`)
}

// ---------- Do canvas para o 2.0 ----------

const SIZE: Partial<Record<NodeKind, { width: number; height: number }>> = { terminal: { width: 640, height: 400 }, frame: { width: 600, height: 400 } }
const box = (node: SavedNode): { x: number; y: number; right: number; bottom: number } => {
  const { width = SIZE[node.type]?.width ?? 0, height = SIZE[node.type]?.height ?? 0, position: { x, y } = { x: 0, y: 0 } } = node
  return { x, y, right: x + width, bottom: y + height }
}

// Prepara um projeto do canvas: cada grupo vira uma equipe com os agentes que estavam dentro dele,
// sem ligar ninguém a ninguém. As permissões continuam sendo só as que os cabos davam.
export function convertCanvas(ws: WorkspaceFile): { ws: WorkspaceFile; report: Omit<MigratedProject, 'id'> } {
  const inTeam = new Set(ws.nodes.filter(({ type }) => type === 'band').flatMap(({ data }) => (data as BandNodeData).members))
  const teams: SavedNode[] = []
  for (const frame of ws.nodes.filter(({ type }) => type === 'frame')) {
    const outer = box(frame)
    const members = ws.nodes.filter((node) => {
      if (node.type !== 'terminal' || inTeam.has(node.id)) return false
      const inner = box(node)
      return inner.x >= outer.x && inner.y >= outer.y && inner.right <= outer.right && inner.bottom <= outer.bottom
    }).map(({ id }) => id)
    if (members.length < 2) continue
    members.forEach((id) => inTeam.add(id))
    teams.push({ id: frame.id.replace(/^\w+-/, 'b-'), type: 'band', data: { title: (frame.data as GroupNodeData).title, members } })
  }
  const shapes = ws.nodes.filter(({ type }) => type === 'shape').map(({ data }) => data as ShapeNodeData)
  // O que estava escrito solto no canvas não se perde: vai para uma nota que nenhum agente alcança
  const written = shapes.map(({ text }) => text?.trim()).filter(Boolean)
  const texts: SavedNode[] = written.length
    ? [{ id: 'n-textos-do-canvas', type: 'note', data: { title: uniqueName('Canvas', ws.nodes.map(({ data }) => data.title)), text: written.join('\n') } }]
    : []
  const converted: WorkspaceFile = { ...ws, nodes: [...ws.nodes.filter(({ type }) => type !== 'shape' && type !== 'frame'), ...teams, ...texts] }
  const count = (type: NodeKind): number => converted.nodes.filter((node) => node.type === type).length
  return {
    ws: converted,
    report: {
      name: ws.name,
      agents: count('terminal'), teams: count('band'), notes: count('note'), boards: count('board'),
      pages: count('portal'), files: count('file') + count('tree'), generators: count('generator'),
      drawings: shapes.length, texts: written.length,
      labels: ws.edges.filter(({ data }) => data?.label).length,
      copy: Boolean(ws.floor)
    }
  }
}
