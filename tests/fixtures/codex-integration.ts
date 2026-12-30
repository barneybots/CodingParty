import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { PtyManager } from '../../src/main/pty-manager'
import { AgentBus } from '../../src/main/bus'

const { launchArguments } = createRequire(import.meta.url)(resolve('resources/cli/codex-launch.cjs'))

test('Codex starts with a literal folder, full task, and per-terminal MCP identity', () => {
  const root = mkdtempSync(join(tmpdir(), 'codingparty-codex-'))
  try {
    const instructionsFile = join(root, 'instructions.md')
    const taskFile = join(root, 'task.md')
    const task = 'Corrija "aspas", acentuação e a pasta\nNão execute $(comandos) nem \u0060texto\u0060 sem verificar.'
    writeFileSync(instructionsFile, 'Instruções completas', 'utf8')
    writeFileSync(taskFile, task, 'utf8')
    const config = {
      cwd: join(root, 'Projeto com espaço'), instructionsFile, taskFile,
      mcp: { command: process.execPath, args: ['spacepart-mcp.cjs'], env: {
        ELECTRON_RUN_AS_NODE: '1', SPACEPART_BUS: 'current-pipe', SPACEPART_TOKEN: 'current-token', SPACEPART_TERMINAL_ID: 'child'
      } },
      shellEnv: { SPACEPART_BUS: 'current-pipe', SPACEPART_TOKEN: 'current-token', SPACEPART_TERMINAL_ID: 'child' }
    }
    const args = launchArguments(config)
    assert.equal(args[args.indexOf('--cd') + 1], config.cwd)
    assert.ok(args.includes('--no-daemon'))
    assert.equal(args.at(-1), task)
    assert.equal(args.at(-2), '--')
    assert.ok(args.includes('developer_instructions="Instruções completas"'))
    assert.ok(args.includes('mcp_servers.spacepart.env={ "ELECTRON_RUN_AS_NODE" = "1", "SPACEPART_BUS" = "current-pipe", "SPACEPART_TOKEN" = "current-token", "SPACEPART_TERMINAL_ID" = "child" }'))
    assert.ok(args.includes('shell_environment_policy.set.SPACEPART_TERMINAL_ID="child"'))
    const again = launchArguments({ ...config, session: 'conversa-1' })
    assert.deepEqual([again[0], again.at(-3), again.at(-2), again.at(-1)], ['resume', 'conversa-1', '--', task])
    assert.ok(!args.includes('--dangerously-bypass-approvals-and-sandbox'))
    assert.ok(launchArguments({ ...config, bypass: true }).includes('--dangerously-bypass-approvals-and-sandbox'))
    writeFileSync(taskFile, 'linha completa\n'.repeat(4000), 'utf8')
    const long = launchArguments(config)
    assert.ok(long.at(-1).includes(JSON.stringify(taskFile)))
    assert.ok(long.join(' ').length < 20000)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Codex initial tasks bypass TUI paste, and later messages serialize paste and Enter', async () => {
  const captures = []
  globalThis.cpMockPtySpawn = (file, args, options) => {
    const capture = { file, args, options, writes: [] }
    captures.push(capture)
    return {
      write(text) { capture.writes.push({ text, at: Date.now() }) },
      onData() { return { dispose() {} } },
      onExit() { return { dispose() {} } },
      kill() {}, resize() {}
    }
  }
  const launches = []
  const ctx = {
    baseEnv: {}, env: { SPACEPART_BUS: 'current-pipe' }, signalCmd: '',
    agentInstructions: 'briefing', remoteInstructions: '', findRole: () => undefined,
    findExecutable: () => 'codex.cmd', getPrefs: () => ({ resumeConversations: true }),
    trust: { has: () => false, prepare: () => [] }, tokenFor: (id) => 'token-' + id, linkFor: () => '', forkOf: () => undefined,
    codexLaunchFor(...args) {
      launches.push(args)
      return { file: 'runner.exe', args: ['codex-launch.cjs', 'request.json'], env: { ELECTRON_RUN_AS_NODE: '1' } }
    }
  }
  const manager = new PtyManager(ctx, { output() {}, status() {}, exit() {} }, (...args) => globalThis.cpMockPtySpawn(...args))
  const task = 'Tarefa "completa"\nsegunda linha'
  manager.spawn({ id: 'child', workspaceId: 'ws', kind: 'codex', cwd: 'C:\\Projeto com espaço', prompt: task, cols: 90, rows: 30 })
  assert.equal(launches[0][2], 'C:\\Projeto com espaço')
  assert.equal(launches[0][4], task)
  assert.equal(captures[0].options.env.SPACEPART_TERMINAL_ID, 'child')
  assert.equal(manager.hasPendingPrompt('child'), false)
  assert.equal(manager.sessions.get('child').pendingBriefing, undefined)
  assert.equal(captures[0].writes.length, 0)
  const replies = await Promise.all([
    manager.submitAgent('child', 'Mensagem 1\nlinha 2'),
    manager.submitAgent('child', '/Mensagem 2')
  ])
  assert.deepEqual(replies, [true, true])
  assert.deepEqual(captures[0].writes.map((entry) => entry.text),
    ['\x1b[200~Mensagem 1\nlinha 2\x1b[201~', '\r', '\x1b[200~/Mensagem 2\x1b[201~', '\r'])
  assert.ok(captures[0].writes[1].at - captures[0].writes[0].at >= 350)
  const state = manager.sessions.get('child')
  state.offset = 1
  state.startedAt = Date.now() - 10000
  let allowed = true
  const active = manager.submitAgent('child', 'Mensagem anterior')
  await new Promise((resolve) => setTimeout(resolve, 10))
  const queuedTask = manager.submitAgent('child', 'Tarefa cancelada', () => allowed)
  allowed = false
  assert.equal(await active, true)
  assert.equal(await queuedTask, false)
  assert.ok(!captures[0].writes.some((entry) => entry.text.includes('Tarefa cancelada')))
  const beforeExpired = captures[0].writes.length
  assert.equal(await manager.submitAgent('child', 'Expirada', undefined, Date.now() - 1), false)
  assert.equal(captures[0].writes.length, beforeExpired)
  const interrupted = manager.submitAgent('child', 'Não reenviar')
  manager.kill('child')
  assert.equal(await interrupted, false)
  delete globalThis.cpMockPtySpawn
})

test('reabrir volta para a conversa: a exata no Codex, a última da pasta nos outros', async () => {
  const root = mkdtempSync(join(tmpdir(), 'codingparty-retomar-'))
  const uuid = '01a24f67-a397-7f23-867c-0e6f0269ffab'
  const file = join(root, `rollout-2026-12-07T04-28-42-${uuid}.jsonl`)
  writeFileSync(file, '')
  const store = (entries = {}) => ({ get: (id) => entries[id], set: (id, value) => { entries[id] = value } })
  const opened = []
  const sessions = []
  const ctx = {
    baseEnv: {}, env: {}, signalCmd: '', agentInstructions: 'x', remoteInstructions: '', findRole: () => undefined,
    findExecutable: (name) => `${name}.exe`, getPrefs: () => ({ resumeConversations: true }), trust: { has: () => false, prepare: () => [] }, tokenFor: () => 't', linkFor: () => '', forkOf: () => undefined,
    codexSessions: store({ c1: file, c2: join(root, 'apagada.jsonl') }), folderTalks: store(),
    codexLaunchFor: (...args) => { sessions.push(args[7]); return { file: 'codex.exe', args: [], env: {} } }
  }
  const manager = new PtyManager(ctx, { output() {}, status() {}, exit() {} }, (command, args) => {
    opened.push(args.join(' '))
    return { write() {}, onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), kill() {}, resize() {} }
  })
  const open = (id, kind, resume = true, cwd = root) => manager.spawn({ id, workspaceId: 'ws', kind, cwd, resume, cols: 80, rows: 24 })
  try {
    open('c1', 'codex'); open('c2', 'codex')
    manager.kill('c1'); open('c1', 'codex', false)
    assert.deepEqual(sessions, [uuid, undefined, undefined])
    for (const kind of ['pi', 'grok', 'agy', 'kilo', 'qwen', 'kimi']) {
      const id = `a-${kind}`
      // Nunca conversou: abre do zero, para não dar erro
      open(id, kind)
      assert.doesNotMatch(opened.at(-1), /--continue/, kind)
      manager.userWrite(id, 'oi'); manager.userWrite(id, '\r'); manager.kill(id)
      open(id, kind)
      assert.match(opened.at(-1), /--continue/, kind)
      manager.kill(id); open(id, kind, false)
      assert.doesNotMatch(opened.at(-1), /--continue/, kind)
    }
    // Dois iguais na mesma pasta: reabrir sozinho traria a conversa errada
    const resumes = () => Object.fromEntries(manager.launched('ws').map((one) => [one.id, one.resumes]))
    assert.equal(resumes()['a-pi'], true)
    open('b-pi', 'pi')
    assert.equal(resumes()['a-pi'], false)
    assert.equal(resumes()['b-pi'], true)
  } finally {
    for (const { id } of manager.launched('ws')) manager.kill(id)
    rmSync(root, { recursive: true, force: true })
  }
})

test('the bus reports failed sends, preserves reply authorization, and validates terminal registration', async () => {
  const activity = []
  const bus = new AgentBus({ activity: (event) => activity.push(event), boardUpdate() {} })
  let accept = false
  bus.attach({ has: () => true, submitAgent: async () => accept }, {}, {})
  const parent = { id: 'leader', title: 'Líder', kind: 'claude' }
  const child = { id: 'child', title: 'Codex', kind: 'codex' }
  bus.setTopology('ws', { terminals: [parent], boards: [], notes: [], portals: [], edges: [] })
  const ask = (from, cmd, args = []) => bus.handle(JSON.stringify({ from, token: bus.tokenFor(from), cmd, args }))
  assert.equal(bus.terminalInWorkspace('ws', 'child'), false)
  assert.equal((await ask('child', 'whoami')).ok, false)
  bus.setTopology('ws', { terminals: [parent, child], boards: [], notes: [], portals: [], edges: [{ a: parent.id, b: child.id, kind: 'comanda' }] })
  assert.equal(bus.terminalInWorkspace('ws', 'child'), true)
  assert.equal(bus.terminalInWorkspace('another', 'child'), false)
  assert.equal((await ask('child', 'whoami')).ok, true)
  const original = console.error
  console.error = () => {}
  try {
    assert.equal((await ask('leader', 'send', ['child', 'Faça a tarefa'])).ok, false)
    assert.equal(activity.length, 0)
    assert.equal((await ask('child', 'send', ['leader', 'Resposta indevida'])).ok, false)
    accept = true
    assert.equal((await ask('leader', 'send', ['child', 'Faça a tarefa'])).ok, true)
    assert.equal((await ask('child', 'send', ['leader', 'Pronto'])).ok, true)
    assert.equal(activity.length, 2)
    bus.events.agentRequest = (request) => {
      assert.equal(request.kind, 'codex')
      assert.equal(request.cwd, 'C:\\Projeto')
      assert.equal(request.prompt, 'Tarefa inicial')
      const fresh = { id: 'fresh', title: 'Novo Codex', kind: 'codex' }
      bus.setTopology('ws', { terminals: [parent, child, fresh], boards: [], notes: [], portals: [],
        edges: [{ a: parent.id, b: fresh.id, kind: 'comanda' }] })
      bus.resolveAgentRequest(request.requestId, { id: fresh.id, title: fresh.title })
    }
    assert.equal((await ask('leader', 'agent', ['novo', 'codex', 'Tarefa inicial', '--pasta', 'C:\\Projeto'])).ok, true)
    assert.equal((await ask('fresh', 'send', ['leader', 'Resultado da tarefa inicial'])).ok, true)
    const expired = await bus.enqueue('expired', async () => { throw Error('expired job must not run') }, Date.now() - 1)
    assert.equal(expired, false)
  } finally {
    console.error = original
    bus.stop()
  }
})
