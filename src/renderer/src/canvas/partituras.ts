import { validateExecutionPlan } from '@shared/execution-plan'
import { t, type Key } from '@shared/i18n'
import { AI_AGENTS, DEFAULT_GENERATOR, migrateColor, type AgentKind, type BoardNodeData, type ClaudeModel, type EdgeData, type FlowStage, type GeneratorNodeData, type Partitura, type Role, type RolePermissions, type SavedTeam } from '@shared/ipc'

// Partituras: uma equipe inteira num arquivo (.spacepart). Este módulo valida o que chega de
// fora (o arquivo pode vir de outra pessoa), resolve os papéis que já existem aqui e traz a
// galeria de partituras prontas.

const KINDS: AgentKind[] = [...AI_AGENTS, 'shell']
const MODELS: ClaudeModel[] = ['opus', 'sonnet', 'haiku']
const LIMITS = { members: 30, extras: 30, links: 300, roles: 30, stages: 12 }

type Raw = Record<string, unknown>
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)
const num = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
const key = (v: unknown): string | undefined => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : undefined)
const roleId = (v: unknown): string | undefined => (typeof v === 'string' && /^[a-z0-9-]{1,60}$/.test(v) ? v : undefined)

class Invalid extends Error {}
const need = <T>(v: T | undefined, what: string): T => {
  if (v === undefined) throw new Invalid(what)
  return v
}

function box(r: Raw): { x: number; y: number; width: number; height: number } {
  return {
    x: num(r.x, -20000, 20000, 0),
    y: num(r.y, -20000, 20000, 0),
    width: num(r.width, 160, 4000, 680),
    height: num(r.height, 100, 3000, 420)
  }
}

function cleanStage(s: unknown): FlowStage {
  if (!isObj(s)) throw new Invalid(t('execution.score.err.badStage'))
  return {
    id: need(key(s.id), t('execution.score.err.stageNoId')),
    name: need(str(s.name, 40), t('execution.score.err.stageNoName')),
    ...(key(s.owner) ? { owner: key(s.owner) } : {}),
    ...(str(s.done, 200) ? { done: str(s.done, 200) } : {}),
    ...(key(s.onFail) ? { onFail: key(s.onFail) } : {})
  }
}

function cleanRole(r: unknown): Role {
  if (!isObj(r)) throw new Invalid(t('execution.score.err.badRole'))
  const perms = isObj(r.permissions) ? r.permissions : {}
  const permissions: RolePermissions = {}
  for (const k of ['commands', 'edit', 'web', 'admin'] as const) if (perms[k] === false) permissions[k] = false
  const color = typeof r.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(r.color) ? migrateColor(r.color) : '#a1a1aa'
  return {
    id: need(roleId(r.id), t('execution.score.err.roleNoId')),
    name: need(str(r.name, 40), t('execution.score.err.roleNoName')),
    color,
    instructions: str(r.instructions, 4000) ?? '',
    ...(r.coordinatorOnly === true ? { coordinatorOnly: true } : {}),
    ...(r.usesSecondBrain === true ? { usesSecondBrain: true } : {}),
    ...(KINDS.includes(r.defaultKind as AgentKind) ? { defaultKind: r.defaultKind as AgentKind } : {}),
    ...(MODELS.includes(r.defaultModel as ClaudeModel) ? { defaultModel: r.defaultModel as ClaudeModel } : {}),
    ...(Object.keys(permissions).length ? { permissions } : {})
  }
}

// Confere e limpa uma partitura recebida: só os campos conhecidos, tamanhos limitados, portals só
// com http(s). Devolve a partitura limpa ou o motivo de não aceitar.
export function validatePartitura(raw: unknown): { partitura: Partitura } | { error: string } {
  try {
    if (!isObj(raw) || raw.formato !== 'spacepart-partitura') throw new Invalid(t('execution.score.err.notScore'))
    if (raw.versao !== 1) throw new Invalid(t('execution.score.err.unknownVersion'))
    const team = isObj(raw.equipe) ? raw.equipe : {}
    const membersRaw = Array.isArray(team.members) ? team.members.slice(0, LIMITS.members) : []
    if (membersRaw.length === 0) throw new Invalid(t('execution.score.err.noAgents'))

    const members: SavedTeam['members'] = membersRaw.map((m) => {
      if (!isObj(m)) throw new Invalid(t('execution.score.err.badAgent'))
      return {
        key: need(key(m.key), t('execution.score.err.agentNoKey')),
        title: need(str(m.title, 60), t('execution.score.err.agentNoName')),
        ...(roleId(m.roleId) ? { roleId: roleId(m.roleId) } : {}),
        kind: KINDS.includes(m.kind as AgentKind) ? (m.kind as AgentKind) : 'claude',
        ...(MODELS.includes(m.model as ClaudeModel) ? { model: m.model as ClaudeModel } : {}),
        ...box(m)
      }
    })

    const extras: SavedTeam['extras'] = (Array.isArray(team.extras) ? team.extras.slice(0, LIMITS.extras) : []).map((x) => {
      if (!isObj(x) || !isObj(x.data)) throw new Invalid(t('execution.score.err.badItem'))
      const d = x.data
      const base = { key: need(key(x.key), t('execution.score.err.itemNoKey')), ...box(x) }
      if (x.type === 'note') return { ...base, type: 'note' as const, data: { title: str(d.title, 60) ?? t('agenttext.score.fallback.note'), text: str(d.text, 20000) ?? '' } }
      if (x.type === 'portal') {
        const url = str(d.url, 500) ?? ''
        if (!/^https?:\/\//i.test(url)) throw new Invalid(t('execution.score.err.portalNotHttp'))
        return { ...base, type: 'portal' as const, data: { title: str(d.title, 60) ?? t('agenttext.score.fallback.portal'), url } }
      }
      if (x.type === 'board') {
        const stages = (Array.isArray(d.stages) ? d.stages.slice(0, LIMITS.stages) : []).map(cleanStage)
        if (stages.length < 2) throw new Invalid(t('execution.score.err.boardStages'))
        const data: BoardNodeData = { title: str(d.title, 60) ?? t('agenttext.score.fallback.board'), stages, tasks: [], nextId: 1 }
        return { ...base, type: 'board' as const, data }
      }
      if (x.type === 'generator') {
        // Só a receita; o modelo é um nome de arquivo (o ComfyUI de quem abre pode não ter: aí vale o primeiro)
        const checkpoint = str(d.checkpoint, 200) ?? ''
        const data: GeneratorNodeData = {
          title: str(d.title, 60) ?? t('agenttext.score.fallback.generator'),
          prompt: str(d.prompt, 4000) ?? '',
          negative: str(d.negative, 2000) ?? DEFAULT_GENERATOR.negative,
          checkpoint: /^[\w .()+-]+\.(safetensors|ckpt)$/i.test(checkpoint) ? checkpoint : '',
          width: Math.round(num(d.width, 64, 4096, DEFAULT_GENERATOR.width) / 8) * 8,
          height: Math.round(num(d.height, 64, 4096, DEFAULT_GENERATOR.height) / 8) * 8,
          steps: Math.round(num(d.steps, 1, 100, DEFAULT_GENERATOR.steps)),
          cfg: num(d.cfg, 1, 30, DEFAULT_GENERATOR.cfg),
          seed: Math.round(num(d.seed, -1, 2 ** 48, -1)),
          images: []
        }
        return { ...base, type: 'generator' as const, data }
      }
      throw new Invalid(t('execution.score.err.unknownItem'))
    })

    const known = new Set([...members.map((m) => m.key), ...extras.map((x) => x.key)])
    if (known.size !== members.length + extras.length) throw new Invalid(t('execution.score.err.duplicateKeys'))
    let executionPlan: SavedTeam['executionPlan']
    if (team.executionPlan !== undefined) {
      try {
        executionPlan = validateExecutionPlan(team.executionPlan, new Set(members.filter((m) => m.kind !== 'shell').map((m) => m.key)))
      } catch (error) {
        throw new Invalid(error instanceof Error ? error.message : t('execution.score.err.badPlan'))
      }
    }
    const links: SavedTeam['links'] = (Array.isArray(team.links) ? team.links.slice(0, LIMITS.links) : []).flatMap((l) => {
      if (!isObj(l) || !known.has(String(l.a)) || !known.has(String(l.b))) return []
      const d = isObj(l.data) ? l.data : {}
      const data: EdgeData = {
        ...(d.kind === 'comanda' ? { kind: 'comanda' as const } : {}),
        ...(d.readOnly === true ? { readOnly: true } : {}),
        ...(str(d.label, 40) ? { label: str(d.label, 40) } : {})
      }
      return [{ a: String(l.a), b: String(l.b), ...(Object.keys(data).length ? { data } : {}) }]
    })

    const papeis = (Array.isArray(raw.papeis) ? raw.papeis.slice(0, LIMITS.roles) : []).map(cleanRole)
    const nome = str(raw.nome, 80)?.trim() || t('agenttext.score.fallback.name')
    return {
      partitura: {
        formato: 'spacepart-partitura',
        versao: 1,
        nome,
        descricao: str(raw.descricao, 300) ?? '',
        equipe: { id: `pt-${crypto.randomUUID().slice(0, 8)}`, name: nome, description: str(raw.descricao, 300) ?? '', members, extras, links, ...(executionPlan ? { executionPlan } : {}) },
        papeis
      }
    }
  } catch (err) {
    return { error: err instanceof Invalid ? err.message : t('execution.score.err.badFormat') }
  }
}

export function parsePartitura(text: string): { partitura: Partitura } | { error: string } {
  try {
    return validatePartitura(JSON.parse(text))
  } catch {
    return { error: t('execution.score.err.notJson') }
  }
}

// Monta a partitura de uma equipe com os papéis que ela usa (os padrão também vão, para o
// outro lado ter as mesmas instruções)
export function toPartitura(team: SavedTeam, roles: Role[]): Partitura {
  const used = new Set(team.members.map((m) => m.roleId).filter(Boolean))
  const papeis = roles.filter((r) => used.has(r.id)).map(({ builtin: _, ...r }) => r)
  return { formato: 'spacepart-partitura', versao: 1, nome: team.name, descricao: team.description, equipe: team, papeis }
}

export type RolePlan = { role: Role; status: 'novo' | 'igual' | 'renomeado'; originalId: string }

const sameRole = (a: Role, b: Role): boolean =>
  a.name === b.name &&
  a.instructions === b.instructions &&
  JSON.stringify(a.permissions ?? {}) === JSON.stringify(b.permissions ?? {}) &&
  Boolean(a.coordinatorOnly) === Boolean(b.coordinatorOnly)

// Papéis da partitura frente aos daqui: igual (usa o daqui), novo (entra) ou diferente
// (entra com outro id e "(partitura)" no nome, para não trocar as instruções do seu papel)
export function planRoles(partitura: Partitura, existing: Role[]): RolePlan[] {
  const taken = new Set(existing.map((r) => r.id))
  return partitura.papeis.map((r) => {
    const here = existing.find((e) => e.id === r.id)
    if (!here) {
      taken.add(r.id)
      return { role: r, status: 'novo', originalId: r.id }
    }
    if (sameRole(here, r)) return { role: here, status: 'igual', originalId: r.id }
    let id = `${r.id}-partitura`
    for (let i = 2; taken.has(id); i++) id = `${r.id}-partitura-${i}`
    taken.add(id)
    return { role: { ...r, id, name: t('agenttext.score.renamedRole', { name: r.name }) }, status: 'renomeado', originalId: r.id }
  })
}

// Equipe com os papéis trocados conforme o plano
export function applyRolePlan(team: SavedTeam, plan: RolePlan[]): SavedTeam {
  const ids = new Map(plan.map((p) => [p.originalId, p.role.id]))
  return { ...team, members: team.members.map((m) => (m.roleId && ids.has(m.roleId) ? { ...m, roleId: ids.get(m.roleId) } : m)) }
}

// ---------- Galeria: partituras prontas ----------

// Nome e descrição das partituras prontas no idioma da interface. Os dados da partitura (nome da
// equipe, títulos, etapas e tarefas) também seguem o idioma na hora de montar (gallery()); o que
// identifica a partitura (ids, chaves dos membros e etapas) não muda.
const GALLERY_TEXT: Record<string, { name: Key; description: Key }> = {
  'galeria-implementacao-paralela': { name: 'execution.gallery.parallel.name', description: 'execution.gallery.parallel.description' },
  'galeria-cerebro-economico': { name: 'execution.gallery.thriftyBrain.name', description: 'execution.gallery.thriftyBrain.description' },
  'galeria-app-web': { name: 'execution.gallery.webApp.name', description: 'execution.gallery.webApp.description' },
  'galeria-caca-ao-bug': { name: 'execution.gallery.bugHunt.name', description: 'execution.gallery.bugHunt.description' }
}
export const partituraName = (p: Partitura, tr: (key: Key) => string = t): string => {
  const text = GALLERY_TEXT[p.equipe.id]
  return text ? tr(text.name) : p.nome
}
export const partituraDescription = (p: Partitura, tr: (key: Key) => string = t): string => {
  const text = GALLERY_TEXT[p.equipe.id]
  return text ? tr(text.description) : p.descricao
}

const T = { width: 680, height: 420 }
const stage = (id: string, name: string, owner?: string, done?: string, onFail?: string): FlowStage => ({
  id,
  name,
  ...(owner ? { owner } : {}),
  ...(done ? { done } : {}),
  ...(onFail ? { onFail } : {})
})
const board = (title: string, stages: FlowStage[]): BoardNodeData => ({ title, stages, tasks: [], nextId: 1 })
// Nome e descrição vêm das mesmas chaves da galeria (GALLERY_TEXT), no idioma atual
const team = (id: string, rest: Omit<SavedTeam, 'id' | 'name' | 'description'>): Partitura => {
  const name = t(GALLERY_TEXT[id].name)
  const description = t(GALLERY_TEXT[id].description)
  return {
    formato: 'spacepart-partitura',
    versao: 1,
    nome: name,
    descricao: description,
    equipe: { id, name, description, ...rest },
    papeis: []
  }
}

// Partituras prontas, montadas a cada chamada no idioma atual (títulos, etapas, notas e tarefas
// chegam aos agentes). Dentro de cada uma, os títulos citados (ex.: o portal no critério de
// pronto) usam o mesmo texto traduzido.
export const gallery = (): Partitura[] => {
  const lider = t('agenttext.member.lider')
  const programador = t('agenttext.member.programador')
  const testador = t('agenttext.member.testador')
  const appPortal = t('agenttext.gallery.webApp.portal')
  return [
    team(
      'galeria-implementacao-paralela',
      {
        members: [
          { key: 'frontend', title: t('agenttext.member.interface'), roleId: 'programador', kind: 'opencode', x: 0, y: 0, ...T },
          { key: 'api', title: t('agenttext.member.api'), roleId: 'programador', kind: 'opencode', x: 740, y: 0, ...T },
          { key: 'integracao', title: t('agenttext.member.integracao'), roleId: 'testador', kind: 'codex', x: 1480, y: 0, ...T }
        ],
        extras: [{
          key: 'entregas', type: 'board', x: 0, y: 480, width: 1480, height: 480,
          data: board(t('agenttext.gallery.board.entregas'), [stage('trabalho', t('agenttext.stage.execute')), stage('feito', t('agenttext.stage.done'))])
        }],
        links: [
          { a: 'entregas', b: 'frontend', data: { readOnly: true } },
          { a: 'entregas', b: 'api', data: { readOnly: true } },
          { a: 'entregas', b: 'integracao', data: { readOnly: true } }
        ],
        executionPlan: [
          { key: 'interface', title: t('agenttext.gallery.parallel.task.interface'), assignee: 'frontend', dependsOn: [] },
          { key: 'servico', title: t('agenttext.gallery.parallel.task.api'), assignee: 'api', dependsOn: [] },
          { key: 'validar', title: t('agenttext.gallery.parallel.task.validate'), assignee: 'integracao', dependsOn: ['interface', 'servico'] }
        ]
      }
    ),
    team(
      'galeria-cerebro-economico',
      {
        members: [
          { key: 'm0', title: t('agenttext.member.cerebro'), roleId: 'cerebro', kind: 'claude', model: 'sonnet', x: 0, y: 0, ...T },
          { key: 'm1', title: programador, roleId: 'programador', kind: 'opencode', x: 740, y: 0, ...T },
          { key: 'm2', title: testador, roleId: 'testador', kind: 'opencode', x: 1480, y: 0, ...T }
        ],
        extras: [
          {
            key: 'x0',
            type: 'board',
            x: 0,
            y: 480,
            width: 1480,
            height: 420,
            data: board(t('agenttext.gallery.board.entregas'), [
              stage('s0', t('agenttext.gallery.stage.todo')),
              stage('s1', t('agenttext.gallery.stage.program'), 'm1', t('agenttext.gallery.thriftyBrain.done.program')),
              stage('s2', t('agenttext.gallery.stage.test'), 'm2', t('agenttext.gallery.thriftyBrain.done.test'), 's1'),
              stage('s3', t('agenttext.gallery.stage.finished'))
            ])
          },
          { key: 'x1', type: 'note', x: 1540, y: 480, width: 620, height: 420, data: { title: t('agenttext.teams.planTitle'), text: t('agenttext.gallery.thriftyBrain.planText') } }
        ],
        links: [
          { a: 'm0', b: 'm1', data: { kind: 'comanda' } },
          { a: 'm0', b: 'm2', data: { kind: 'comanda' } },
          { a: 'x0', b: 'm0' },
          { a: 'x0', b: 'm1' },
          { a: 'x0', b: 'm2' },
          { a: 'x1', b: 'm0' }
        ]
      }
    ),
    team(
      'galeria-app-web',
      {
        members: [
          { key: 'm0', title: lider, roleId: 'lider', kind: 'claude', model: 'sonnet', x: 0, y: 0, ...T },
          { key: 'm1', title: programador, roleId: 'programador', kind: 'opencode', x: 740, y: 0, ...T },
          { key: 'm2', title: testador, roleId: 'testador', kind: 'opencode', x: 1480, y: 0, ...T }
        ],
        extras: [
          { key: 'x0', type: 'portal', x: 740, y: 480, width: 1420, height: 560, data: { title: appPortal, url: 'http://localhost:3000' } },
          {
            key: 'x1',
            type: 'board',
            x: 0,
            y: 480,
            width: 680,
            height: 560,
            data: board(t('agenttext.gallery.board.tarefas'), [
              stage('s0', t('agenttext.gallery.stage.todo')),
              stage('s1', t('agenttext.gallery.stage.program'), 'm1', t('agenttext.gallery.webApp.done.program')),
              stage('s2', t('agenttext.gallery.stage.testBrowser'), 'm2', t('agenttext.gallery.webApp.done.test', { portal: appPortal }), 's1'),
              stage('s3', t('agenttext.gallery.stage.finished'))
            ])
          }
        ],
        links: [
          { a: 'm0', b: 'm1' },
          { a: 'm0', b: 'm2' },
          { a: 'x0', b: 'm1' },
          { a: 'x0', b: 'm2' },
          { a: 'x1', b: 'm0' },
          { a: 'x1', b: 'm1' },
          { a: 'x1', b: 'm2' }
        ]
      }
    ),
    team(
      'galeria-caca-ao-bug',
      {
        members: [
          { key: 'm0', title: t('agenttext.member.detetive'), roleId: 'detetive', kind: 'claude', model: 'sonnet', x: 0, y: 0, ...T },
          { key: 'm1', title: programador, roleId: 'programador', kind: 'opencode', x: 740, y: 0, ...T },
          { key: 'm2', title: testador, roleId: 'testador', kind: 'opencode', x: 1480, y: 0, ...T }
        ],
        extras: [
          {
            key: 'x0',
            type: 'board',
            x: 0,
            y: 480,
            width: 1480,
            height: 420,
            data: board(t('agenttext.gallery.board.bugs'), [
              stage('s0', t('agenttext.gallery.stage.investigate'), 'm0', t('agenttext.gallery.bugHunt.done.investigate')),
              stage('s1', t('agenttext.gallery.stage.fix'), 'm1', t('agenttext.gallery.bugHunt.done.fix')),
              stage('s2', t('agenttext.gallery.stage.confirm'), 'm2', t('agenttext.gallery.bugHunt.done.confirm'), 's1'),
              stage('s3', t('agenttext.gallery.stage.resolved'))
            ])
          },
          {
            key: 'x1',
            type: 'note',
            x: 1540,
            y: 480,
            width: 620,
            height: 420,
            data: { title: t('agenttext.gallery.bugHunt.noteTitle'), text: t('agenttext.gallery.bugHunt.noteText') }
          }
        ],
        links: [
          { a: 'm0', b: 'm1' },
          { a: 'm1', b: 'm2' },
          { a: 'x0', b: 'm0' },
          { a: 'x0', b: 'm1' },
          { a: 'x0', b: 'm2' },
          { a: 'x1', b: 'm0' },
          { a: 'x1', b: 'm1', data: { readOnly: true } }
        ]
      }
    )
  ]
}
