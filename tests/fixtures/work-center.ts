import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Script } from 'node:vm'
import { ATTENTION_GROUP } from '../../src/shared/attention'
import { AgentBus } from '../../src/main/bus'
import { boardAttention } from '../../src/main/boards'
import { PhoneBridge, sign } from '../../src/main/phone'
import { PHONE_PAGE } from '../../src/main/phone-page'
import { loadWorkspace, saveBoardProgress, saveWorkspaceSync } from '../../src/main/workspace-store'

test('the global queue preserves an unseen completion and limits structured progress to authorized boards', async () => {
  const root = mkdtempSync(join(tmpdir(), 'codingparty-attention-'))
  try {
    process.env.CP_GIT_TEST_PROFILE = root
    const stages = [{ id: 'work', name: 'Trabalho' }, { id: 'done', name: 'Concluída' }]
    const execution = { id: 'example', mode: 'automatic', report: 'result', startedAt: 5, plannerId: 'brain' }
    const tasks = [
      { id: 1, title: 'Executar objetivo', stage: 'work', execution, log: [{ at: 5, who: 'você', text: 'iniciou' }] },
      { id: 2, title: 'Revisar', stage: 'work', assignee: 'worker', log: [], planStep: { executionId: 'example', dependsOn: [] },
        delivery: { id: 'receipt', stage: 'work', at: 10, commit: 'a'.repeat(40) } },
      { id: 3, title: 'Continuar', stage: 'work', assignee: 'child', log: [], planStep: { executionId: 'example', dependsOn: [2] } }
    ]
    const done = { id: 1, title: 'Entrega final', stage: 'done', log: [{ at: 12, who: 'worker', text: 'concluiu' }],
      execution: { id: 'older', mode: 'direct', report: 'result', startedAt: 5 } }
    const first = { title: 'Primeiro', stages, tasks, nextId: 4 }
    const second = { title: 'Segundo', stages, tasks: [done], nextId: 2 }
    for (const [id, board] of [['a', first], ['b', second]]) {
      saveWorkspaceSync(id, {
        version: 1, name: id, viewport: { x: 0, y: 0, zoom: 1 }, edges: [], settings: {},
        nodes: [{ id: 'board', type: 'board', position: { x: 0, y: 0 }, data: board }]
      })
    }
    const connect = () => {
      const bus = new AgentBus({ activity() {}, boardUpdate() {}, persistBoard: saveBoardProgress })
      for (const id of ['a', 'b']) {
        const terminals = id === 'a' ? [
          { id: 'brain', roleId: 'cerebro' }, { id: 'worker' }, { id: 'child', delegatedBy: 'worker' }, { id: 'visitor' }
        ].map((item) => ({ ...item, title: item.id, kind: 'pi' })) : []
        bus.setTopology(id, { terminals, notes: [], portals: [], edges: [], boards: [{ id: 'board', ...loadWorkspace(id).nodes[0].data }] })
      }
      return bus
    }
    let bus = connect()
    const queue = () => bus.attentionItems()
    assert.equal(ATTENTION_GROUP[queue().find((item) => item.deliveryId === 'receipt').kind], 'review')
    assert.equal(queue().find((item) => item.taskId === 3).kind, 'blocked')
    assert.equal(queue().find((item) => item.workspaceId === 'b').kind, 'completed')
    bus.markCompletionSeen('b', 'board', 1, 11)
    assert.ok(queue().some((item) => item.workspaceId === 'b'))
    bus.markCompletionSeen('b', 'board', 1, 12)
    assert.ok(!queue().some((item) => item.workspaceId === 'b'))
    assert.equal(boardAttention('b', 'board', loadWorkspace('b').nodes[0].data).length, 0)
    bus = connect()
    assert.ok(!queue().some((item) => item.workspaceId === 'b'))
    const ask = (from) => bus.handle(JSON.stringify({ from, token: bus.tokenFor(from), cmd: 'progress', args: [] }))
    const [planner, worker, visitor] = await Promise.all([ask('brain'), ask('worker'), ask('visitor')])
    const result = JSON.parse(planner.output)[0]
    assert.deepEqual(result.tasks.map((task) => task.id), [1, 2, 3])
    assert.deepEqual(result.tasks[2].blockedBy, [2])
    assert.deepEqual(result.delegation, [{ parent: 'worker', child: 'child' }])
    assert.deepEqual(JSON.parse(worker.output)[0].tasks.map((task) => task.id), [2])
    assert.deepEqual(JSON.parse(visitor.output), [])
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('phone credentials isolate permissions, reject replay, and revoke only one device', async () => {
  const root = mkdtempSync(join(tmpdir(), 'codingparty-phone-'))
  try {
    const script = PHONE_PAGE.slice(PHONE_PAGE.indexOf('<script>') + 8, PHONE_PAGE.indexOf('</script>'))
    assert.doesNotThrow(() => new Script(script))
    const calls = []
    const deps = {
      agents: () => [{ id: 'agent', title: 'Agente', kind: 'pi', workspace: 'Projeto', state: 'idle' }],
      items: () => [{ id: 'item', deliveryId: 'revision', kind: 'review' }],
      screen: () => 'saída',
      send: async (...args) => { calls.push(['send', ...args]); return true },
      interrupt: (...args) => calls.push(['interrupt', ...args]),
      asks: () => [{ id: 'pergunta', agentId: 'agent', kind: 'question', tool: '', what: 'Cor?', at: 1, questions: [{ key: 'cor', title: '', text: 'Cor?', options: [] }] }, { id: 'permissao', agentId: 'agent', kind: 'permission', tool: 'Bash', what: 'npm test', always: 'Bash(npm test)', at: 1 }],
      answer: (...args) => calls.push(['answer', ...args]),
      review: async () => ({ diff: { patch: '+exemplo', stats: '', truncated: false }, test: 'pass', requiresTest: true }),
      approve: async (...args) => { calls.push(['approve', ...args]) }
    }
    const file = join(root, 'devices.json')
    const bridge = new PhoneBridge(file, deps)
    // Testa o handler autenticado sem depender da interface de rede do host.
    bridge.server = {}
    bridge.address = '127.0.0.1'
    await bridge.setEnabled(true)
    const add = async (name) => {
      const status = await bridge.device({ type: 'add', name })
      assert.match(status.qr, /^data:image\/png/)
      const [id, secret] = new URL(status.url).hash.slice(1).split('.')
      return { id, secret }
    }
    const first = await add('Meu celular')
    const second = await add('Leitura')
    const make = (device, input) => {
      const body = JSON.stringify(input), time = Date.now(), nonce = randomBytes(16).toString('hex')
      return { method: 'POST', url: '/api', setEncoding() {}, headers: {
        'x-device': device.id, 'x-time': time, 'x-nonce': nonce, 'x-sig': sign(device.secret, `${device.id}.${time}.${nonce}.${body}`)
      }, async *[Symbol.asyncIterator]() { yield body } }
    }
    const invoke = async (request, handler = bridge) => {
      let data
      const response = { statusCode: 0, setHeader() {}, end(raw) { data = JSON.parse(raw) } }
      await handler.handle(request, response)
      return { status: response.statusCode, data }
    }
    const call = (device, op, id = 'agent') => invoke(make(device, { op, id, receipt: 'revision', text: 'Olá' }))
    const list = make(first, { op: 'list' })
    assert.equal((await invoke(list)).data.items[0].deliveryId, 'revision')
    assert.equal((await invoke(list)).status, 401)
    assert.equal((await call(first, 'review', 'item')).data.diff.patch, '+exemplo')
    for (const operation of ['send', 'approve', 'interrupt']) assert.equal((await call(first, operation)).status, 403)
    assert.deepEqual(calls, [])
    await bridge.device({ type: 'permissions', id: first.id, permissions: { send: true, approve: false, interrupt: false } })
    assert.equal((await call(first, 'send')).status, 200)
    assert.equal((await call(first, 'approve', 'item')).status, 403)
    assert.equal((await call(first, 'interrupt')).status, 403)
    assert.equal((await call(second, 'send')).status, 403)
    await bridge.device({ type: 'permissions', id: first.id, permissions: { send: false, approve: true, interrupt: true } })
    assert.equal((await call(first, 'send')).status, 403)
    assert.equal((await call(first, 'approve', 'item')).status, 200)
    assert.equal((await call(first, 'interrupt')).status, 200)
    assert.deepEqual(calls, [['send', 'agent', 'Olá'], ['approve', 'item', 'revision', 'Meu celular'], ['interrupt', 'agent']])
    // Responder um agente é uma permissão própria, e nunca vale para sempre
    calls.length = 0
    const reply = (more) => invoke(make(second, { op: 'answer', ...more }))
    assert.equal((await reply({ id: 'permissao', allow: true })).status, 403)
    await bridge.device({ type: 'permissions', id: second.id, permissions: { answer: true, send: false, approve: false, interrupt: false } })
    assert.equal((await reply({ id: 'outro', allow: true })).status, 409)
    assert.equal((await reply({ id: 'permissao' })).status, 409)
    assert.equal((await reply({ id: 'pergunta', allow: true })).status, 400)
    assert.equal((await reply({ id: 'permissao', allow: true, always: true })).status, 200)
    assert.equal((await reply({ id: 'pergunta', allow: true, answers: { cor: ['Azul'], outra: ['x'] } })).status, 200)
    assert.deepEqual(calls, [['answer', 'permissao', { allow: true, reason: undefined, answers: undefined }], ['answer', 'pergunta', { allow: true, reason: undefined, answers: { cor: ['Azul'] } }]])
    const malformed = make(first, { op: 'list' })
    malformed.headers['x-sig'] = 'é'.repeat(64)
    assert.equal((await invoke(malformed)).status, 401)
    await bridge.device({ type: 'revoke', id: first.id })
    assert.equal((await call(first, 'list')).status, 401)
    assert.equal((await call(second, 'list')).status, 200)
    const reopened = new PhoneBridge(file, deps)
    assert.equal((await invoke(make(first, { op: 'list' }), reopened)).status, 401)
    assert.equal((await invoke(make(second, { op: 'list' }), reopened)).status, 200)
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
})
