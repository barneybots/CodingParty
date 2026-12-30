import type {
  AgentKind,
  BoardNodeData,
  GeneratorNodeData,
  ClaudeModel,
  EdgeData,
  NoteNodeData,
  PortalNodeData,
  SavedTeam,
  TerminalNodeData
} from '@shared/ipc'
import { t } from '@shared/i18n'

// Equipes prontas: agentes com papéis, numa equipe em que o primeiro coordena.

export interface TeamTemplate {
  id: string
  name: string
  description: string
  // kind/model: escolha inicial do membro no diálogo; sem eles, vale o tipo padrão
  members: { title: string; roleId: string; kind?: AgentKind; model?: ClaudeModel }[]
  // Nota ligada ao primeiro membro (o líder), com um ponto de partida
  note?: { title: string; text: string }
  // Equipe salva pela pessoa: monta como foi salva
  saved?: SavedTeam
  // Etiqueta no cartão ("partitura" para a galeria, "sua" para as salvas)
  tag?: string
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

// Tudo segue o idioma da interface (por isso é função, chamada ao desenhar), inclusive os
// títulos dos membros e a nota: os agentes se chamam por esses nomes (spacepart send <nome>),
// então cada referência dentro do mesmo modelo usa o mesmo título traduzido.
export const teamPresets = (): TeamTemplate[] => [
  {
    id: 'dupla',
    name: t('agents.teams.dupla.name'),
    description: t('agents.teams.dupla.description'),
    members: [
      { title: t('agenttext.member.lider'), roleId: 'lider' },
      { title: t('agenttext.member.programador'), roleId: 'programador' }
    ]
  },
  {
    id: 'codigo',
    name: t('agents.teams.codigo.name'),
    description: t('agents.teams.codigo.description'),
    members: [
      { title: t('agenttext.member.lider'), roleId: 'lider' },
      { title: t('agenttext.member.programador'), roleId: 'programador' },
      { title: t('agenttext.member.revisor'), roleId: 'revisor' },
      { title: t('agenttext.member.testador'), roleId: 'testador' }
    ],
    note: { title: t('agenttext.teams.planTitle'), text: t('agenttext.teams.codigo.planText') }
  }
]

export interface TeamItem {
  key: string
  type: 'terminal' | 'note' | 'portal' | 'board' | 'generator'
  data: TerminalNodeData | NoteNodeData | PortalNodeData | BoardNodeData | GeneratorNodeData
}

export interface TeamBlueprint {
  name: string
  items: TeamItem[]
  // Pares de chaves de itens que serão ligados (com o tipo da ligação, se não for o padrão)
  links: [string, string, EdgeData?][]
}

// Tipo (e modelo, no Claude Code) escolhido para cada membro, na ordem do modelo de equipe
export interface MemberChoice {
  kind: AgentKind
  model?: ClaudeModel
}

const agent = (key: string, title: string, roleId: string | undefined, { kind, model }: MemberChoice, cwd: string): TeamItem => ({
  key, type: 'terminal',
  data: { title, kind, cwd, ...(roleId ? { roleId } : {}), ...(kind === 'claude' && model ? { model } : {}) }
})

export function buildTeam(template: TeamTemplate, choices: MemberChoice[], cwd: string): TeamBlueprint {
  if (template.saved) return buildSavedTeam(template.saved, choices, cwd)
  const items = template.members.map((m, i) => agent(`m${i}`, m.title, m.roleId, choices[i] ?? { kind: m.kind ?? 'claude', model: m.model }, cwd))
  // O primeiro coordena os outros
  const links: TeamBlueprint['links'] = items.slice(1).map((m) => ['m0', m.key, { kind: 'comanda' }])
  if (template.note) {
    items.push({ key: 'note', type: 'note', data: template.note })
    links.push(['m0', 'note'])
  }
  return { name: template.name, items, links }
}

// Equipe salva: notas, quadros (sem as tarefas) e ligações como foram salvos
function buildSavedTeam(team: SavedTeam, choices: MemberChoice[], cwd: string): TeamBlueprint {
  const items = [
    ...team.members.map((m, i) => agent(m.key, m.title, m.roleId, choices[i] ?? m, cwd)),
    ...team.extras.map(({ key, type, data }): TeamItem => ({
      key, type,
      data: type === 'board' ? { ...(data as BoardNodeData), tasks: [], nextId: 1 } : type === 'generator' ? { ...(data as GeneratorNodeData), images: [] } : data
    }))
  ]
  return { name: team.name, items, links: team.links.map((l) => [l.a, l.b, l.data]) }
}
