import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { ActivityEntry, BoardNodeData, WorkspaceFile } from '../../src/shared/ipc'
import { buildTopology } from '../../src/shared/project'
import { convertCanvas, fromProject, parseProject, toProject } from '../../src/shared/project-file'
import { ACTIVITY_KEPT, ActivityLog } from '../../src/main/activity-log'
import { withNewIds } from '../../src/main/floors'
import { markMigrationSeen, migrateProjects, readMigration } from '../../src/main/project-migration'
import { canvas, progress } from './canvas-1.1.mts'

const sorted = <T>(list: T[]): string[] => list.map((item) => JSON.stringify(item)).sort()
const links = (ws: WorkspaceFile): string[] => {
  const topology = buildTopology(ws.nodes, ws.edges, [])
  const known = new Set([topology.terminals, topology.notes, topology.portals, topology.boards, topology.files!, topology.generators!].flat().map(({ id }) => id))
  return sorted(topology.edges.filter(({ a, b }) => known.has(a) && known.has(b)))
}
// Tudo o que existe na pasta, byte a byte, com as datas
const photo = (dir: string): Record<string, string> => Object.fromEntries((readdirSync(dir, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => {
  const file = join(entry.parentPath, entry.name)
  return [file, `${statSync(file).mtimeMs}:${readFileSync(file).toString('base64')}`]
}))

function folder(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'codingparty-formato-'))
  try {
    run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('a conversão mantém exatamente as mesmas permissões', () => {
  const old = canvas()
  const { ws, report } = convertCanvas(old)
  assert.deepEqual(links(ws), links(old))
  assert.deepEqual(links(fromProject(toProject(ws))), links(old))
  // O grupo vira equipe, sem ligar Ana e Beto
  const team = ws.nodes.find(({ data }) => data.title === 'Frente')!
  assert.equal(team.type, 'band')
  assert.deepEqual((team.data as { members: string[] }).members, ['t-ana', 't-beto'])
  assert.ok(!links(ws).some((link) => link.includes('t-ana') && link.includes('t-beto')))
  assert.deepEqual(report, { name: 'Loja', agents: 5, teams: 2, notes: 2, boards: 1, pages: 1, files: 2, generators: 1, drawings: 2, texts: 1, labels: 1, copy: false })
})

test('agentes, notas e quadros chegam com os mesmos ids e dados', () => {
  const old = canvas()
  const back = fromProject(JSON.parse(JSON.stringify(toProject(convertCanvas(old).ws))))
  for (const node of old.nodes.filter(({ type }) => type !== 'shape' && type !== 'frame')) {
    const now = back.nodes.find(({ id }) => id === node.id)
    assert.equal(now?.type, node.type)
    const { active: _, ...data } = node.data as Record<string, unknown>
    assert.deepEqual(now?.data, data)
  }
  assert.ok(back.nodes.some(({ type, data }) => type === 'note' && data.title === 'Canvas' && (data as { text: string }).text === 'Entregar sexta'))
  assert.deepEqual(back.drafts, old.drafts)
  assert.deepEqual(back.settings, old.settings)
})

test('gravar e ler de novo dá o mesmo arquivo', () => {
  const once = toProject(convertCanvas(canvas()).ws)
  assert.deepEqual(toProject(fromProject(once)), once)
  assert.deepEqual(parseProject(once), fromProject(once))
  assert.equal(parseProject(canvas()).name, 'Loja')
  assert.throws(() => parseProject({ version: 9 }))
  assert.throws(() => parseProject({ version: 1 }))
})

test('a pasta antiga não muda e a conversão acontece uma vez', () => folder((dir) => {
  const old = join(dir, 'workspaces')
  const fresh = join(dir, 'projetos')
  mkdirSync(join(old, 'progresso'), { recursive: true })
  // Bloco de Notas deixa um BOM no começo
  writeFileSync(join(old, 'ws-1.json'), `\uFEFF${JSON.stringify(canvas())}`)
  writeFileSync(join(old, 'progresso', 'ws-1.json'), JSON.stringify(progress))
  writeFileSync(join(old, 'ws-2.json'), JSON.stringify({ ...canvas(), name: 'Loja · preço', floor: { baseWorkspaceId: 'ws-1', branch: 'preco', worktrees: [] } }))
  writeFileSync(join(old, 'ws-3.json'), '{"version":1,"name":"cort')
  writeFileSync(join(old, 'ws-1.json.tmp'), 'x')
  utimesSync(join(old, 'ws-1.json'), 1_700_000_000, 1_700_000_000)
  const before = photo(old)
  const report = migrateProjects(old, fresh)!
  assert.deepEqual(photo(old), before)
  assert.deepEqual(report.projects.map(({ id, copy }) => [id, copy]), [['ws-1', false], ['ws-2', true]])
  assert.deepEqual(report.unreadable, ['ws-3.json'])
  assert.equal(statSync(join(fresh, 'ws-1.json')).mtimeMs, 1_700_000_000_000)
  const ws = parseProject(JSON.parse(readFileSync(join(fresh, 'ws-1.json'), 'utf8')))
  assert.equal((ws.nodes.find(({ type }) => type === 'board')!.data as BoardNodeData).tasks.length, 2)
  assert.equal(readMigration(fresh)!.seen, false)
  markMigrationSeen(fresh)
  assert.equal(readMigration(fresh)!.seen, true)
  // Outra abertura não refaz nada, nem se a versão antiga for usada depois
  writeFileSync(join(fresh, 'ws-1.json'), 'meu')
  assert.equal(migrateProjects(old, fresh), undefined)
  assert.equal(readFileSync(join(fresh, 'ws-1.json'), 'utf8'), 'meu')
}))

test('conversão interrompida recomeça do zero', () => folder((dir) => {
  const old = join(dir, 'workspaces')
  const fresh = join(dir, 'projetos')
  mkdirSync(old)
  mkdirSync(`${fresh}.convertendo`)
  writeFileSync(join(`${fresh}.convertendo`, 'ws-9.json'), 'pela metade')
  writeFileSync(join(old, 'ws-1.json'), JSON.stringify(canvas()))
  assert.equal(migrateProjects(old, fresh)!.projects.length, 1)
  assert.ok(!existsSync(join(fresh, 'ws-9.json')) && !existsSync(`${fresh}.convertendo`))
}))

test('quem nunca usou o app não tem o que converter', () => folder((dir) => {
  assert.equal(migrateProjects(join(dir, 'workspaces'), join(dir, 'projetos')), undefined)
  assert.ok(!existsSync(join(dir, 'projetos')))
}))

test('a atividade volta depois de fechar, a mais nova primeiro', () => folder((dir) => {
  const log = new ActivityLog(() => join(dir, 'atividade'))
  const entry = (n: number): ActivityEntry => ({ id: `a${n}`, at: n, from: 't-ana', to: 't-lia', fromTitle: 'Ana', toTitle: 'Lia', kind: 'message', summary: `oi ${n}` })
  assert.deepEqual(log.read('ws-1'), [])
  log.add('ws-3', entry(1))
  writeFileSync(join(dir, 'atividade', 'ws-3.jsonl'), '\n{"id":"cort', { flag: 'a' })
  log.add('ws-3', entry(2))
  assert.deepEqual(log.read('ws-3').map(({ id }) => id), ['a2', 'a1'])
  for (let n = 1; n <= ACTIVITY_KEPT * 2 + 1; n++) log.add('ws-1', entry(n))
  const read = log.read('ws-1')
  assert.equal(read[0].id, `a${ACTIVITY_KEPT * 2 + 1}`)
  assert.equal(read.length, ACTIVITY_KEPT)
  log.add('ws-1', entry(9999))
  assert.equal(log.read('ws-1')[0].id, 'a9999')
  assert.deepEqual(log.read('ws-2'), [])
  log.forget('ws-1')
  assert.deepEqual(log.read('ws-1'), [])
}))

test('na cópia isolada, equipes e tarefas apontam para os agentes dela', () => {
  const moved = (id: string): string => `${id}-copia`
  const { nodes } = canvas()
  const of = (id: string): any => withNewIds(nodes.find((node) => node.id === id)!, moved)
  assert.deepEqual(of('b-dupla').members, ['t-lia-copia', 't-rui-copia'])
  assert.equal(of('q-quadro').stages[1].owner, 't-ana-copia')
  assert.equal(of('q-quadro').stages[0].owner, undefined)
  assert.equal(of('q-quadro').tasks[0].createdBy, 't-lia-copia')
})
