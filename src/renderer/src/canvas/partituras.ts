import { validateExecutionPlan } from '@shared/execution-plan'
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
  if (!isObj(s)) throw new Invalid('etapa inválida')
  return {
    id: need(key(s.id), 'etapa sem id'),
    name: need(str(s.name, 40), 'etapa sem nome'),
    ...(key(s.owner) ? { owner: key(s.owner) } : {}),
    ...(str(s.done, 200) ? { done: str(s.done, 200) } : {}),
    ...(key(s.onFail) ? { onFail: key(s.onFail) } : {})
  }
}

function cleanRole(r: unknown): Role {
  if (!isObj(r)) throw new Invalid('papel inválido')
  const perms = isObj(r.permissions) ? r.permissions : {}
  const permissions: RolePermissions = {}
  for (const k of ['commands', 'edit', 'web', 'admin'] as const) if (perms[k] === false) permissions[k] = false
  const color = typeof r.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(r.color) ? migrateColor(r.color) : '#a1a1aa'
  return {
    id: need(roleId(r.id), 'papel sem id válido'),
    name: need(str(r.name, 40), 'papel sem nome'),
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
    if (!isObj(raw) || raw.formato !== 'spacepart-partitura') throw new Invalid('não é uma partitura do CodingParty')
    if (raw.versao !== 1) throw new Invalid('versão de partitura desconhecida (atualize o CodingParty)')
    const team = isObj(raw.equipe) ? raw.equipe : {}
    const membersRaw = Array.isArray(team.members) ? team.members.slice(0, LIMITS.members) : []
    if (membersRaw.length === 0) throw new Invalid('a partitura não tem agentes')

    const members: SavedTeam['members'] = membersRaw.map((m) => {
      if (!isObj(m)) throw new Invalid('agente inválido')
      return {
        key: need(key(m.key), 'agente sem chave'),
        title: need(str(m.title, 60), 'agente sem nome'),
        ...(roleId(m.roleId) ? { roleId: roleId(m.roleId) } : {}),
        kind: KINDS.includes(m.kind as AgentKind) ? (m.kind as AgentKind) : 'claude',
        ...(MODELS.includes(m.model as ClaudeModel) ? { model: m.model as ClaudeModel } : {}),
        ...box(m)
      }
    })

    const extras: SavedTeam['extras'] = (Array.isArray(team.extras) ? team.extras.slice(0, LIMITS.extras) : []).map((x) => {
      if (!isObj(x) || !isObj(x.data)) throw new Invalid('item inválido')
      const d = x.data
      const base = { key: need(key(x.key), 'item sem chave'), ...box(x) }
      if (x.type === 'note') return { ...base, type: 'note' as const, data: { title: str(d.title, 60) ?? 'Nota', text: str(d.text, 20000) ?? '' } }
      if (x.type === 'portal') {
        const url = str(d.url, 500) ?? ''
        if (!/^https?:\/\//i.test(url)) throw new Invalid('portal com endereço que não é http(s)')
        return { ...base, type: 'portal' as const, data: { title: str(d.title, 60) ?? 'Portal', url } }
      }
      if (x.type === 'board') {
        const stages = (Array.isArray(d.stages) ? d.stages.slice(0, LIMITS.stages) : []).map(cleanStage)
        if (stages.length < 2) throw new Invalid('quadro com menos de duas etapas')
        const data: BoardNodeData = { title: str(d.title, 60) ?? 'Quadro', stages, tasks: [], nextId: 1 }
        return { ...base, type: 'board' as const, data }
      }
      if (x.type === 'generator') {
        // Só a receita; o modelo é um nome de arquivo (o ComfyUI de quem abre pode não ter: aí vale o primeiro)
        const checkpoint = str(d.checkpoint, 200) ?? ''
        const data: GeneratorNodeData = {
          title: str(d.title, 60) ?? 'Gerador',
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
      throw new Invalid('tipo de item desconhecido')
    })

    const known = new Set([...members.map((m) => m.key), ...extras.map((x) => x.key)])
    if (known.size !== members.length + extras.length) throw new Invalid('chaves de itens repetidas na partitura')
    let executionPlan: SavedTeam['executionPlan']
    if (team.executionPlan !== undefined) {
      try {
        executionPlan = validateExecutionPlan(team.executionPlan, new Set(members.filter((m) => m.kind !== 'shell').map((m) => m.key)))
      } catch (error) {
        throw new Invalid(error instanceof Error ? error.message : 'plano de execução inválido')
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
    const nome = str(raw.nome, 80)?.trim() || 'Partitura'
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
    return { error: err instanceof Invalid ? err.message : 'arquivo com formato inválido' }
  }
}

export function parsePartitura(text: string): { partitura: Partitura } | { error: string } {
  try {
    return validatePartitura(JSON.parse(text))
  } catch {
    return { error: 'o arquivo não é um JSON válido' }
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
    return { role: { ...r, id, name: `${r.name} (partitura)` }, status: 'renomeado', originalId: r.id }
  })
}

// Equipe com os papéis trocados conforme o plano
export function applyRolePlan(team: SavedTeam, plan: RolePlan[]): SavedTeam {
  const ids = new Map(plan.map((p) => [p.originalId, p.role.id]))
  return { ...team, members: team.members.map((m) => (m.roleId && ids.has(m.roleId) ? { ...m, roleId: ids.get(m.roleId) } : m)) }
}

// ---------- Galeria: partituras prontas ----------

const T = { width: 680, height: 420 }
const stage = (id: string, name: string, owner?: string, done?: string, onFail?: string): FlowStage => ({
  id,
  name,
  ...(owner ? { owner } : {}),
  ...(done ? { done } : {}),
  ...(onFail ? { onFail } : {})
})
const board = (title: string, stages: FlowStage[]): BoardNodeData => ({ title, stages, tasks: [], nextId: 1 })
const team = (id: string, name: string, description: string, t: Omit<SavedTeam, 'id' | 'name' | 'description'>): Partitura => ({
  formato: 'spacepart-partitura',
  versao: 1,
  nome: name,
  descricao: description,
  equipe: { id, name, description, ...t },
  papeis: []
})

export const GALLERY: Partitura[] = [
  team(
    'galeria-implementacao-paralela',
    'Implementação em paralelo',
    'Dois agentes trabalham em partes independentes. A integração começa após as duas entregas.',
    {
      members: [
        { key: 'frontend', title: 'Interface', roleId: 'programador', kind: 'opencode', x: 0, y: 0, ...T },
        { key: 'api', title: 'API', roleId: 'programador', kind: 'opencode', x: 740, y: 0, ...T },
        { key: 'integracao', title: 'Integração', roleId: 'testador', kind: 'codex', x: 1480, y: 0, ...T }
      ],
      extras: [{
        key: 'entregas', type: 'board', x: 0, y: 480, width: 1480, height: 480,
        data: board('Entregas', [stage('trabalho', 'Executar'), stage('feito', 'Concluída')])
      }],
      links: [
        { a: 'entregas', b: 'frontend', data: { readOnly: true } },
        { a: 'entregas', b: 'api', data: { readOnly: true } },
        { a: 'entregas', b: 'integracao', data: { readOnly: true } }
      ],
      executionPlan: [
        { key: 'interface', title: 'Implementar interface', assignee: 'frontend', dependsOn: [] },
        { key: 'servico', title: 'Implementar API', assignee: 'api', dependsOn: [] },
        { key: 'validar', title: 'Integrar e testar as entregas', assignee: 'integracao', dependsOn: ['interface', 'servico'] }
      ]
    }
  ),
  team(
    'galeria-cerebro-economico',
    'Cérebro econômico',
    'O Cérebro (Claude Code, Sonnet) só pensa e cria tarefas no quadro; dois executores fazem o trabalho e o fluxo anda sozinho.',
    {
      members: [
        { key: 'm0', title: 'Cérebro', roleId: 'cerebro', kind: 'claude', model: 'sonnet', x: 0, y: 0, ...T },
        { key: 'm1', title: 'Programador', roleId: 'programador', kind: 'opencode', x: 740, y: 0, ...T },
        { key: 'm2', title: 'Testador', roleId: 'testador', kind: 'opencode', x: 1480, y: 0, ...T }
      ],
      extras: [
        {
          key: 'x0',
          type: 'board',
          x: 0,
          y: 480,
          width: 1480,
          height: 420,
          data: board('Entregas', [
            stage('s0', 'A fazer'),
            stage('s1', 'Programar', 'm1', 'o código pronto e rodando'),
            stage('s2', 'Testar', 'm2', 'os testes passando', 's1'),
            stage('s3', 'Feito')
          ])
        },
        { key: 'x1', type: 'note', x: 1540, y: 480, width: 620, height: 420, data: { title: 'Plano', text: 'Objetivo:\n\nDecisões:\n' } }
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
    'App web',
    'Líder, programador e testador com um portal no seu app em localhost: o testador confere de verdade no navegador.',
    {
      members: [
        { key: 'm0', title: 'Líder', roleId: 'lider', kind: 'claude', model: 'sonnet', x: 0, y: 0, ...T },
        { key: 'm1', title: 'Programador', roleId: 'programador', kind: 'opencode', x: 740, y: 0, ...T },
        { key: 'm2', title: 'Testador', roleId: 'testador', kind: 'opencode', x: 1480, y: 0, ...T }
      ],
      extras: [
        { key: 'x0', type: 'portal', x: 740, y: 480, width: 1420, height: 560, data: { title: 'App', url: 'http://localhost:3000' } },
        {
          key: 'x1',
          type: 'board',
          x: 0,
          y: 480,
          width: 680,
          height: 560,
          data: board('Tarefas', [
            stage('s0', 'A fazer'),
            stage('s1', 'Programar', 'm1', 'a mudança feita e o app rodando'),
            stage('s2', 'Testar no navegador', 'm2', 'funciona no portal App', 's1'),
            stage('s3', 'Feito')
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
    'Caça ao bug',
    'Um detetive acha a causa, o programador corrige e o testador confirma; se o bug voltar, a tarefa volta para a correção.',
    {
      members: [
        { key: 'm0', title: 'Detetive', roleId: 'detetive', kind: 'claude', model: 'sonnet', x: 0, y: 0, ...T },
        { key: 'm1', title: 'Programador', roleId: 'programador', kind: 'opencode', x: 740, y: 0, ...T },
        { key: 'm2', title: 'Testador', roleId: 'testador', kind: 'opencode', x: 1480, y: 0, ...T }
      ],
      extras: [
        {
          key: 'x0',
          type: 'board',
          x: 0,
          y: 480,
          width: 1480,
          height: 420,
          data: board('Bugs', [
            stage('s0', 'Investigar', 'm0', 'a causa encontrada e explicada'),
            stage('s1', 'Corrigir', 'm1', 'a correção feita'),
            stage('s2', 'Confirmar', 'm2', 'o bug não acontece mais', 's1'),
            stage('s3', 'Resolvido')
          ])
        },
        {
          key: 'x1',
          type: 'note',
          x: 1540,
          y: 480,
          width: 620,
          height: 420,
          data: { title: 'Investigação', text: 'Sintoma:\n\nComo reproduzir:\n\nCausa:\n' }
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
