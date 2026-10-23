import type { AgentKind, NoteNodeData, PortalNodeData, TerminalNodeData } from '@shared/ipc'

// Equipes prontas: agentes com papéis, já ligados ao líder, dentro de um grupo.

export interface TeamTemplate {
  id: string
  name: string
  description: string
  members: { title: string; roleId: string }[]
  // Nota ligada ao primeiro membro (o líder), com um ponto de partida
  note?: { title: string; text: string }
  // Portal ligado aos membros indicados (por título)
  portal?: { title: string; url: string; linkedTo: string[] }
}

export const TEAMS: TeamTemplate[] = [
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
  type: 'terminal' | 'note' | 'portal'
  x: number
  y: number
  width: number
  height: number
  data: TerminalNodeData | NoteNodeData | PortalNodeData
}

export interface TeamBlueprint {
  name: string
  items: TeamItem[]
  // Pares de chaves de itens que serão ligados
  links: [string, string][]
}

const TERMINAL = { width: 640, height: 400 }
const GAP = 60
const COLUMNS = 2

// Monta as posições relativas: membros em grade (o líder primeiro), nota e portal embaixo.
export function buildTeam(template: TeamTemplate, kind: AgentKind, cwd: string): TeamBlueprint {
  const items: TeamItem[] = template.members.map((m, i) => ({
    key: `m${i}`,
    type: 'terminal',
    x: (i % COLUMNS) * (TERMINAL.width + GAP),
    y: Math.floor(i / COLUMNS) * (TERMINAL.height + GAP),
    ...TERMINAL,
    data: { title: m.title, kind, cwd, roleId: m.roleId }
  }))
  const links: [string, string][] = items.slice(1).map((m) => ['m0', m.key])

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
