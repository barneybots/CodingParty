import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { parseProject } from '../../src/shared/project-file'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'
import { AllowAllStore } from '../../src/core/allow-all'
import { ProjectEngine } from '../../src/core/engine'
import { createFinder } from '../../src/core/find-executable'
import { AgentBus } from '../../src/main/bus'
import { PtyManager } from '../../src/main/pty-manager'
import { latestWorkspace, loadWorkspace, saveWorkspace, saveWorkspaceSync } from '../../src/main/workspace-store'
import { buildTopology } from '../../src/shared/project'

// O motor de verdade, com o bus e a gravação de verdade numa pasta temporária. Só o processo do
// agente e a janela são de mentira.

const profile = mkdtempSync(join(tmpdir(), 'codingparty-motor-'))
process.env.CP_GIT_TEST_PROFILE = profile
after(() => rmSync(profile, { recursive: true, force: true }))

const roles = [{ id: 'lider', name: 'Líder', color: '', instructions: '' }, { id: 'revisor', name: 'Revisor', color: '', instructions: '' }]
const terminal = (id, title, data = {}, x = 0) => ({
  id, type: 'terminal', position: { x, y: 0 }, width: 600, height: 400, data: { title, kind: 'claude', cwd: 'C:\\Projeto', ...data }
})
const project = (extra = {}) => ({
  version: 1, name: 'Projeto', viewport: { x: 0, y: 0, zoom: 1 }, settings: {},
  nodes: [
    terminal('ana', 'Ana', { bypass: true, model: 'opus', roleId: 'lider' }),
    terminal('bia', 'Bia', { kind: 'codex', cwd: 'C:\\Outra' }, 700),
    { id: 'nota', type: 'note', position: { x: 0, y: 900 }, width: 280, height: 220, data: { title: 'Notas', text: 'primeira' } }
  ],
  edges: [
    { id: 'e1', source: 'ana', target: 'nota' },
    { id: 'e2', source: 'ana', target: 'bia' }
  ],
  ...extra
})
const onDisk = (id) => parseProject(JSON.parse(readFileSync(join(profile, 'projetos', id + '.json'), 'utf8')))
const nodeOnDisk = (id, node) => onDisk(id).nodes.find((item) => item.id === node)

function setup(id, { allowAll, write = saveWorkspace } = {}) {
  saveWorkspaceSync(id, project())
  const spawned = []
  const killed = []
  const toScreen = []
  const modes = new Map(allowAll ? [[id, allowAll]] : [])
  const bus = new AgentBus({
    activity() {}, boardUpdate() {}, guardRequest: (r) => toScreen.push(['guard', r]),
    noteAppend: (n) => engine.appendNote(n),
    bandRequest: (r) => engine.createBand(r),
    agentRequest: (r) => void engine.createAgent(r).then((result) => bus.resolveAgentRequest(r.requestId, result)),
    guardOff: (ws) => modes.get(ws) === 'total'
  })
  const running = new Set()
  bus.attach({ has: (t) => running.has(t) }, {}, {})
  const deps = {
    read: latestWorkspace, write,
    topology: (ws) => bus.topologyOf(ws),
    register: (ws, topology) => bus.setTopology(ws, topology),
    roles: () => roles,
    spawn: (opts) => { spawned.push(opts); running.add(opts.id) },
    kill: (t) => { killed.push(t); running.delete(t) },
    allowAll: (ws) => modes.get(ws),
    noteWritten: (n) => toScreen.push(['note', n])
  }
  const engine = new ProjectEngine(deps)
  const ws = project()
  bus.setTopology(id, buildTopology(ws.nodes, ws.edges, roles))
  const ask = (from, cmd, ...args) => bus.handle(JSON.stringify({ from, token: bus.tokenFor(from), cmd, args }))
  return { bus, engine, deps, spawned, killed, toScreen, modes, ask }
}

test('1: nota escrita com o projeto fechado já está no disco quando o agente recebe a resposta', async () => {
  const { ask, engine, toScreen } = setup('nota-fechado')
  engine.setScreen('outro')
  const reply = await ask('ana', 'note', 'achei o erro')
  assert.equal(reply.ok, true)
  assert.match(nodeOnDisk('nota-fechado', 'nota').data.text, /^primeira\n\[.+\] Ana: achei o erro$/)
  assert.equal(toScreen.length, 0)
  assert.match((await ask('ana', 'notes')).output, /achei o erro/)
  const replies = await Promise.all([ask('ana', 'note', 'um'), ask('ana', 'note', 'dois'), ask('ana', 'note', 'três')])
  assert.ok(replies.every((r) => r.ok))
  const text = nodeOnDisk('nota-fechado', 'nota').data.text
  for (const word of ['achei o erro', 'um', 'dois', 'três']) assert.equal(text.split(`Ana: ${word}`).length, 2, word)
})

test('1: com o projeto na tela, a gravação atrasada da tela não apaga a nota', async () => {
  const { ask, engine, toScreen } = setup('nota-tela')
  engine.setScreen('nota-tela')
  assert.equal((await ask('ana', 'note', 'importante')).ok, true)
  assert.equal(toScreen.length, 1)
  // A tela salva o que tinha antes de saber da nota
  await saveWorkspace('nota-tela', engine.withRecentNotes('nota-tela', project()))
  assert.match(nodeOnDisk('nota-tela', 'nota').data.text, /importante/)
  // Depois de saber, a nota não aparece duas vezes
  await saveWorkspace('nota-tela', engine.withRecentNotes('nota-tela', latestWorkspace('nota-tela')))
  assert.equal(nodeOnDisk('nota-tela', 'nota').data.text.split('importante').length, 2)
})

test('1: se não conseguir gravar, o agente é avisado e pode tentar de novo', async () => {
  let broken = true
  const { ask } = setup('nota-falha', { write: (id, ws) => (broken ? Promise.reject(new Error('disco cheio')) : saveWorkspace(id, ws)) })
  const original = console.error
  console.error = () => {}
  const reply = await ask('ana', 'note', 'sumiria').finally(() => { console.error = original })
  assert.equal(reply.ok, false)
  assert.match(reply.error, /disco cheio/)
  assert.doesNotMatch((await ask('ana', 'notes')).output, /sumiria/)
  broken = false
  assert.equal((await ask('ana', 'note', 'sumiria')).ok, true)
  assert.equal(nodeOnDisk('nota-falha', 'nota').data.text.split('sumiria').length, 2)
})

test('1: abrir um projeto pega o que ainda está na fila de gravação', async () => {
  setup('fila')
  const ws = project({ name: 'Mais novo' })
  const saving = saveWorkspace('fila', ws)
  assert.equal(loadWorkspace('fila').name, 'Mais novo')
  await saving
  assert.equal(loadWorkspace('fila').name, 'Mais novo')
})

test('2: as opções do agente vêm do projeto, seja qual for a tela que liga ou reinicia', async () => {
  const { engine, spawned } = setup('opcoes')
  engine.open({ id: 'ana', workspaceId: 'opcoes', cols: 80, rows: 24 })
  engine.open({ id: 'ana', workspaceId: 'opcoes', cols: 80, rows: 24, fresh: true })
  for (const opts of spawned) {
    assert.equal(opts.bypass, true)
    assert.equal(opts.model, 'opus')
    assert.equal(opts.roleId, 'lider')
    assert.equal(opts.cwd, 'C:\\Projeto')
  }
  assert.deepEqual(spawned.map((opts) => opts.resume), [true, false])
  await assert.rejects(engine.open({ id: 'ninguem', workspaceId: 'opcoes', cols: 80, rows: 24 }))
})

test('religar depois de uma queda continua a conversa, com as mesmas opções, e avisa se o agente não existe mais', async () => {
  const { engine, spawned } = setup('religar')
  await engine.reopen('ana', 'religar')
  assert.deepEqual([spawned[0].resume, spawned[0].bypass, spawned[0].model, spawned[0].prompt], [true, true, 'opus', undefined])
  await assert.rejects(engine.reopen('apagado', 'religar'))
})

test('2: dois agentes do mesmo tipo na mesma pasta não continuam a conversa um do outro', () => {
  const { bus, engine, spawned } = setup('pasta')
  const nodes = [
    terminal('f1', 'F1', { kind: 'freebuff' }), terminal('f2', 'F2', { kind: 'freebuff' }),
    terminal('o1', 'O1', { kind: 'opencode' }), terminal('o2', 'O2', { kind: 'opencode' })
  ]
  bus.setTopology('pasta', buildTopology(nodes, [], roles))
  for (const id of ['f1', 'o1']) engine.open({ id, workspaceId: 'pasta', cols: 80, rows: 24 })
  assert.deepEqual(spawned.map((opts) => [opts.resume, opts.sharesFolder]), [[false, true], [true, true]])
})

test('3 e 5: agente de projeto fechado cria outro, que já começa sem tela nenhuma', async () => {
  const { ask, engine, spawned } = setup('criar')
  engine.setScreen('outro')
  const reply = await ask('ana', 'agente', 'novo', 'codex', 'Revise "tudo"', '--nome', 'Bia', '--papel', 'revisor')
  assert.equal(reply.ok, true, reply.error)
  const [opts] = spawned
  assert.equal(opts.prompt, 'Revise "tudo"')
  assert.equal(opts.cwd, 'C:\\Projeto')
  assert.equal(opts.bypass, true)
  assert.equal(opts.resume, false)
  const saved = nodeOnDisk('criar', opts.id)
  assert.equal(saved.data.title, 'Bia 2')
  assert.equal(saved.data.roleId, 'revisor')
  assert.equal(saved.data.delegatedBy, 'ana')
  assert.ok(onDisk('criar').edges.some((e) => e.source === 'ana' && e.target === opts.id && e.data.kind === 'comanda'))
  assert.equal((await ask(opts.id, 'whoami')).ok, true)
  assert.equal((await ask('ana', 'agente', 'novo', 'codex', 'x', '--papel', 'inexistente')).ok, false)
})

test('3: se o agente novo não abrir, o projeto volta a ficar como estava', async () => {
  const { ask, engine, deps } = setup('criar-falha')
  engine.setScreen('outro')
  deps.spawn = () => { throw new Error('sem terminal') }
  const reply = await ask('ana', 'agente', 'novo', 'codex', 'tarefa')
  assert.equal(reply.ok, false)
  assert.match(reply.error, /sem terminal/)
  assert.equal(onDisk('criar-falha').nodes.length, 3)
  assert.equal(onDisk('criar-falha').edges.length, 2)
})

test('3: banda pedida em projeto fechado é criada de verdade', async () => {
  const { ask, engine } = setup('banda')
  engine.setScreen('outro')
  assert.equal((await ask('ana', 'banda', 'Dupla', 'Bia', 'Ana')).ok, true)
  const band = onDisk('banda').nodes.find((n) => n.type === 'band')
  assert.equal(band.data.title, 'Dupla')
  assert.deepEqual(band.data.members, ['ana', 'bia'])
  assert.equal((await ask('ana', 'banda', 'Outra', 'Ana', 'Bia')).ok, true)
  assert.deepEqual(onDisk('banda').nodes.filter((n) => n.type === 'band').map((n) => n.data.title), ['Outra'])
})

test('imagens prontas entram na galeria de um projeto fechado', async () => {
  const { engine } = setup('imagens')
  saveWorkspaceSync('imagens', project({ nodes: [{ id: 'g', type: 'generator', position: { x: 0, y: 0 }, data: { title: 'G', images: ['velha'] } }], edges: [] }))
  await engine.addImages('imagens', 'g', ['nova'])
  assert.deepEqual(nodeOnDisk('imagens', 'g').data.images, ['nova', 'velha'])
})

test('/all: vale por projeto, para agentes atuais e novos, e só o modo total desliga a trava', async () => {
  const guard = (ask) => ask('bia', 'guard', JSON.stringify({ category: 'apagar', reason: 'r', command: 'c' }))
  const total = setup('all-total', { allowAll: 'total' })
  total.engine.open({ id: 'bia', workspaceId: 'all-total', cols: 80, rows: 24 })
  assert.deepEqual([total.spawned[0].bypass, total.spawned[0].unguarded], [true, true])
  assert.equal((await guard(total.ask)).ok, true)
  assert.equal(total.toScreen.length, 0)

  const held = setup('all-trava', { allowAll: 'trava' })
  held.engine.open({ id: 'bia', workspaceId: 'all-trava', cols: 80, rows: 24 })
  assert.deepEqual([held.spawned[0].bypass, held.spawned[0].unguarded], [true, false])
  const asking = guard(held.ask)
  assert.equal(held.toScreen[0][0], 'guard')
  held.bus.answerGuard(held.toScreen[0][1].id, false)
  assert.equal((await asking).ok, false)

  const off = setup('all-off')
  off.engine.open({ id: 'bia', workspaceId: 'all-off', cols: 80, rows: 24 })
  assert.deepEqual([off.spawned[0].bypass, off.spawned[0].unguarded], [false, false])
})

test('/all: a escolha fica guardada; arquivo estragado volta a pedir permissão', () => {
  const file = join(profile, 'liberados.json')
  const store = new AllowAllStore(file)
  store.set('a', 'total')
  store.set('b', 'trava')
  store.set('a', undefined)
  const reopened = new AllowAllStore(file)
  assert.equal(reopened.get('a'), undefined)
  assert.equal(reopened.get('b'), 'trava')
  writeFileSync(file, '{"a":"qualquer","b":')
  const original = console.error
  console.error = () => {}
  assert.equal(new AllowAllStore(file).get('b'), undefined)
  console.error = original
  writeFileSync(file, '{"a":"qualquer","b":"total"}')
  assert.equal(new AllowAllStore(file).get('a'), undefined)
  assert.equal(new AllowAllStore(file).get('b'), 'total')
})

test('/all: a abertura do agente leva a opção de não perguntar e desliga a trava só no modo total', () => {
  const launched = []
  globalThis.cpMockPtySpawn = (file, args) => {
    launched.push(args.join(' '))
    return { write() {}, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), kill() {}, resize() {} }
  }
  const guards = []
  const manager = new PtyManager({
    baseEnv: {}, env: {}, signalCmd: '', imagesDir: profile, agentInstructions: '', remoteInstructions: '',
    findRole: () => undefined, findExecutable: () => 'claude.exe', trust: { has: () => false, prepare: () => [] }, tokenFor: () => 'x', linkFor: () => '', forkOf: () => undefined, briefingFileFor: () => 'b.md', mcpConfigFor: () => 'm.json',
    claudeSessions: { get() {}, set() {} }, getPrefs: () => ({ securityGuard: true }),
    claudeSettingsFor: (_id, unguarded) => { guards.push(!unguarded); return 's.json' }
  }, { output() {}, status() {}, exit() {} }, (...args) => globalThis.cpMockPtySpawn(...args))
  const base = { workspaceId: 'w', kind: 'claude', cwd: profile, cols: 80, rows: 24 }
  manager.spawn({ ...base, id: 'a' })
  manager.spawn({ ...base, id: 'b', bypass: true })
  manager.spawn({ ...base, id: 'c', bypass: true, unguarded: true })
  delete globalThis.cpMockPtySpawn
  assert.deepEqual(launched.map((line) => line.includes('--dangerously-skip-permissions')), [false, true, true])
  assert.deepEqual(guards, [true, true, false])
})

test('10: acha programas sem abrir processo, na ordem do PATH, e percebe o que foi instalado depois', () => {
  const [one, two] = [join(profile, 'Pasta com espaço'), join(profile, 'dois')]
  for (const dir of [one, two]) mkdirSync(dir)
  writeFileSync(join(one, 'agente'), '')
  writeFileSync(join(one, 'agente.ps1'), '')
  writeFileSync(join(two, 'agente.cmd'), '')
  const find = createFinder(`"${one}";;${join(profile, 'nao-existe')};%DOIS%`, { DOIS: two })
  assert.equal(find('agente'), join(two, 'agente.cmd'))
  assert.equal(find('depois'), null)
  writeFileSync(join(one, 'depois.exe'), '')
  assert.equal(find('depois'), join(one, 'depois.exe'))
  assert.equal(find('depois.exe'), join(one, 'depois.exe'))
  rmSync(join(one, 'depois.exe'))
  assert.equal(find('depois'), null)
})
