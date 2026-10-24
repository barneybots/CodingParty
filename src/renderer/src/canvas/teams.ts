import type {
  AgentKind,
  BoardNodeData,
  ClaudeModel,
  EdgeData,
  NoteNodeData,
  PortalNodeData,
  SavedTeam,
  TerminalNodeData
} from '@shared/ipc'

// Equipes prontas: agentes com papéis, já ligados ao líder, dentro de um grupo.

export interface TeamTemplate {
  id: string
  name: string
  description: string
  // kind/model: escolha inicial do membro no diálogo; sem eles, vale o tipo padrão
  members: { title: string; roleId: string; kind?: AgentKind; model?: ClaudeModel }[]
  // Nota ligada ao primeiro membro (o líder), com um ponto de partida
  note?: { title: string; text: string }
  // Portal ligado aos membros indicados (por título)
  portal?: { title: string; url: string; linkedTo: string[] }
  // Equipe salva pela pessoa: monta exatamente como estava no canvas
  saved?: SavedTeam
}

// Equipe salva vira um modelo como os outros (o tipo de cada membro continua escolhível)
export function savedTemplate(t: SavedTeam): TeamTemplate {
  return {
    id: t.id,
    name: t.name,
    description: t.description,
    members: t.members.map((m) => ({ title: m.title, roleId: m.roleId ?? '', kind: m.kind, model: m.model })),
    saved: t
  }
}

export const TEAMS: TeamTemplate[] = [
  {
    id: 'cerebro',
    name: 'Cérebro e executores',
    description: 'Um Claude Code (Sonnet) só pensa e delega; os executores fazem o trabalho.',
    members: [
      { title: 'Cérebro', roleId: 'cerebro', kind: 'claude', model: 'sonnet' },
      { title: 'Programador', roleId: 'programador' },
      { title: 'Testador', roleId: 'testador' }
    ],
    note: { title: 'Plano', text: 'Objetivo:\n\nTarefas:\n- \n\nDecisões:\n' }
  },
  {
    id: 'dupla',
    name: 'Dupla',
    description: 'Um líder que planeja e um programador que executa.',
    members: [
      { title: 'Líder', roleId: 'lider' },
      { title: 'Programador', roleId: 'programador' }
    ]
  },
  {
    id: 'codigo',
    name: 'Equipe de código',
    description: 'Líder, programador, revisor e testador, com uma nota de plano.',
    members: [
      { title: 'Líder', roleId: 'lider' },
      { title: 'Programador', roleId: 'programador' },
      { title: 'Revisor', roleId: 'revisor' },
      { title: 'Testador', roleId: 'testador' }
    ],
    note: { title: 'Plano', text: 'Objetivo:\n\nTarefas:\n- \n\nDecisões:\n' }
  },
  {
    id: 'bug',
    name: 'Caça ao bug',
    description: 'Um detetive acha a causa; um programador corrige; um testador confirma.',
    members: [
      { title: 'Detetive', roleId: 'detetive' },
      { title: 'Programador', roleId: 'programador' },
      { title: 'Testador', roleId: 'testador' }
    ],
    note: { title: 'Investigação', text: 'Sintoma:\n\nComo reproduzir:\n\nCausa:\n' }
  },
  {
    id: 'web',
    name: 'App web',
    description: 'Líder, programador e testador, com um portal no seu app em localhost.',
    members: [
      { title: 'Líder', roleId: 'lider' },
      { title: 'Programador', roleId: 'programador' },
      { title: 'Testador', roleId: 'testador' }
    ],
    portal: { title: 'App', url: 'http://localhost:3000', linkedTo: ['Programador', 'Testador'] }
  }
]

export interface TeamItem {
  key: string
  type: 'terminal' | 'note' | 'portal' | 'board'
  x: number
  y: number
  width: number
  height: number
  data: TerminalNodeData | NoteNodeData | PortalNodeData | BoardNodeData
}

export interface TeamBlueprint {
  name: string
  items: TeamItem[]
  // Pares de chaves de itens que serão ligados (com o tipo da ligação, se não for o padrão)
  links: [string, string, EdgeData?][]
}

const DEFAULT_TERMINAL = { width: 680, height: 420 }
const GAP = 60
const COLUMNS = 2

// Tipo (e modelo, no Claude Code) escolhido para cada membro, na ordem do modelo de equipe
export interface MemberChoice {
  kind: AgentKind
  model?: ClaudeModel
}

// Monta as posições relativas: membros em grade (o líder primeiro), nota e portal embaixo.
// sizeOf dá o tamanho de um terminal de cada tipo (o padrão das Configurações, alargado se precisar).
export function buildTeam(
  template: TeamTemplate,
  choices: MemberChoice[],
  cwd: string,
  sizeOf: (kind: AgentKind) => { width: number; height: number } = () => DEFAULT_TERMINAL
): TeamBlueprint {
  if (template.saved) return buildSavedTeam(template.saved, choices, cwd)
  const picked = template.members.map((m, i) => choices[i] ?? { kind: m.kind ?? 'claude', model: m.model })
  const sizes = picked.map((c) => sizeOf(c.kind))
  // Uma grade só: cada célula do tamanho do maior terminal
  const TERMINAL = { width: Math.max(...sizes.map((s) => s.width)), height: Math.max(...sizes.map((s) => s.height)) }
  const items: TeamItem[] = template.members.map((m, i) => {
    const { kind, model } = picked[i]
    return {
      key: `m${i}`,
      type: 'terminal',
      x: (i % COLUMNS) * (TERMINAL.width + GAP),
      y: Math.floor(i / COLUMNS) * (TERMINAL.height + GAP),
      ...sizes[i],
      data: { title: m.title, kind, cwd, roleId: m.roleId, ...(kind === 'claude' && model ? { model } : {}) }
    }
  })
  const links: TeamBlueprint['links'] = items.slice(1).map((m) => ['m0', m.key])

  let bottom = Math.ceil(template.members.length / COLUMNS) * (TERMINAL.height + GAP)
  if (template.note) {
    items.push({
      key: 'note',
      type: 'note',
      x: 0,
      y: bottom,
      width: 360,
      height: 240,
      data: { title: template.note.title, text: template.note.text }
    })
    links.push(['m0', 'note'])
    bottom += 240 + GAP
  }
  if (template.portal) {
    items.push({
      key: 'portal',
      type: 'portal',
      x: 0,
      y: bottom,
      width: TERMINAL.width * 2 + GAP,
      height: 560,
      data: { title: template.portal.title, url: template.portal.url }
    })
    for (const title of template.portal.linkedTo) {
      const member = items.find((it) => it.type === 'terminal' && it.data.title === title)
      if (member) links.push([member.key, 'portal'])
    }
  }
  return { name: template.name, items, links }
}

// Equipe salva: posições, notas, quadros (sem as tarefas) e ligações como foram salvos
function buildSavedTeam(t: SavedTeam, choices: MemberChoice[], cwd: string): TeamBlueprint {
  const items: TeamItem[] = [
    ...t.members.map((m, i): TeamItem => {
      const { kind, model } = choices[i] ?? { kind: m.kind, model: m.model }
      return {
        key: m.key,
        type: 'terminal',
        x: m.x,
        y: m.y,
        width: m.width,
        height: m.height,
        data: { title: m.title, kind, cwd, ...(m.roleId ? { roleId: m.roleId } : {}), ...(kind === 'claude' && model ? { model } : {}) }
      }
    }),
    ...t.extras.map(
      (x): TeamItem => ({
        key: x.key,
        type: x.type,
        x: x.x,
        y: x.y,
        width: x.width,
        height: x.height,
        data: x.type === 'board' ? { ...(x.data as BoardNodeData), tasks: [], nextId: 1 } : x.data
      })
    )
  ]
  return { name: t.name, items, links: t.links.map((l) => [l.a, l.b, l.data]) }
}
