import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AgentBus } from '../../src/main/bus'
import { combineRevisions, prepareTaskCheckouts } from '../../src/main/delivery-git'
import { loadWorkspace, saveBoardProgress, saveWorkspaceSync } from '../../src/main/workspace-store'

test('task worktrees isolate parallel edits and land only the tested combination', async () => {
  const root = mkdtempSync(join(tmpdir(), 'codingparty-isolation-'))
  try {
    const repo = join(root, 'project')
    mkdirSync(repo)
    process.env.CP_GIT_TEST_PROFILE = join(root, 'profile')
    const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
    const file = (cwd, name, text) => writeFileSync(join(cwd, name), text + '\n')
    const commit = (cwd, message) => {
      git(cwd, 'add', '-A')
      git(cwd, 'commit', '-qm', message)
      return git(cwd, 'rev-parse', 'HEAD')
    }
    git(repo, 'init', '-q', '-b', 'main')
    git(repo, 'config', 'user.email', 'test@example.invalid')
    git(repo, 'config', 'user.name', 'CodingParty Test')
    git(repo, 'config', 'core.autocrlf', 'false')
    file(repo, 'base.txt', 'base')
    file(repo, '.gitignore', '.env')
    file(repo, '.env', 'LOCAL_TEST=1')
    file(repo, '.codingparty.json', JSON.stringify({ teste: 'node verify.cjs' }))
    file(repo, 'verify.cjs', "const fs = require('fs'); console.log('tested=' + require('child_process').execFileSync('git', ['rev-parse', 'HEAD']).toString().trim()); if (!fs.existsSync('front.txt') && !fs.existsSync('api.txt')) process.exit(2)")
    const base = commit(repo, 'Initial')
    const workspace = 'project'
    const boardId = 'plan'
    const terminalIds = ['front', 'api', 'reader']
    const nodes = terminalIds.map((id) => ({
      id, type: 'terminal', position: { x: 0, y: 0 }, data: { title: id, kind: 'pi', cwd: repo }
    }))
    const request = {
      id: randomUUID(), mode: 'automatic', report: 'result', title: 'Implementação', stage: 'work',
      plan: { name: 'Paralelo', steps: [
        { key: 'front', title: 'Interface', assignee: 'front', dependsOn: [], requireGit: true },
        { key: 'api', title: 'API', assignee: 'api', dependsOn: [], requireGit: true },
        { key: 'reader', title: 'Validar combinação', assignee: 'reader', dependsOn: ['front', 'api'] }
      ] }
    }
    await assert.rejects(prepareTaskCheckouts(workspace, nodes, request, (id) => id === 'api'), /Feche o terminal/)
    assert.equal(git(repo, 'worktree', 'list').split('\n').length, 1)

    const checkouts = await prepareTaskCheckouts(workspace, nodes, request, () => false)
    const front = checkouts.get('front').path
    const api = checkouts.get('api').path
    const reader = checkouts.get('reader').path
    assert.equal(new Set([front, api, reader]).size, 3)
    assert.equal(git(front, 'rev-parse', 'HEAD'), base)
    assert.equal(git(api, 'rev-parse', 'HEAD'), base)
    assert.equal(existsSync(join(front, '.env')), true)
    assert.equal(git(repo, 'worktree', 'list').split('\n').length, 4)

    const initial = { title: 'Plano', executionBoard: true, nextId: 1, tasks: [],
      stages: [{ id: 'work', name: 'Executar' }, { id: 'done', name: 'Concluída' }] }
    saveWorkspaceSync(workspace, {
      version: 1, name: 'Projeto', viewport: { x: 0, y: 0, zoom: 1 }, settings: {}, edges: [],
      nodes: [{ id: boardId, type: 'board', position: { x: 0, y: 0 }, data: initial }]
    })
    const sent: { id: string; text: string }[] = []
    let failSave = false
    const board = () => loadWorkspace(workspace).nodes[0].data
    const connect = () => {
      const bus = new AgentBus({
        activity() {}, boardUpdate() {},
        persistBoard(update) {
          if (failSave) { failSave = false; throw Error('checkpoint unavailable') }
          saveBoardProgress(update)
        },
        deliveryFolder: (_workspace, id) => checkouts.get(id)?.cwd
      })
      bus.attach({
        has: () => true, canDispatchTask: () => true,
        submitAgent: async (id, text, approve) => {
          if (!approve()) return false
          sent.push({ id, text })
          return true
        }
      }, {}, {})
      bus.setTopology(workspace, {
        terminals: nodes.map((node) => ({ id: node.id, title: node.id, kind: 'pi' })),
        notes: [], portals: [],
        edges: terminalIds.map((id) => ({ a: id, b: boardId, readOnly: true })),
        boards: [{ id: boardId, ...board() }]
      })
      return bus
    }
    let bus = connect()
    const pump = async () => { bus.pumpTasks(); await Promise.all([...bus.queues.values()]) }
    const integration = (action) => bus.executionIntegration(workspace, boardId, 1, action)
    const delivered = (id, task, ...args) => bus.handle(JSON.stringify({
      from: id, token: bus.tokenFor(id), cmd: 'tarefa',
      args: ['pronta', String(task.id), '--quadro', boardId, '--tentativa', task.attempt.id, ...args, 'pronto']
    }))
    const location = bus.createExecution(workspace, boardId, request, checkouts)
    assert.deepEqual(location.terminalFolders, Object.fromEntries([...checkouts].map(([id, value]) => [id, value.cwd])))
    assert.throws(() => bus.executionControl(workspace, boardId, 2, {
      type: 'replace', stage: 'work', attemptId: board().tasks[1].attempt.id, terminalId: 'api'
    }), /pasta do andar/)
    await pump()
    assert.deepEqual(sent.map((item) => item.id).sort(), ['api', 'front'])
    assert.match(sent.find((item) => item.id === 'front').text, /Branch: spacepart\/tarefa-/)
    assert.equal(board().tasks[3].attempt, undefined)
    await assert.rejects(integration({ type: 'prepare' }), /Conclua/)

    file(front, 'front.txt', 'front')
    const frontCommit = commit(front, 'Interface')
    file(api, 'api.txt', 'api')
    const apiCommit = commit(api, 'API')
    assert.equal(existsSync(join(api, 'front.txt')), false)
    assert.equal(existsSync(join(repo, 'front.txt')), false)
    assert.equal((await delivered('front', board().tasks[1], '--commit', apiCommit)).ok, false)
    assert.equal((await delivered('front', board().tasks[1], '--commit', frontCommit)).ok, true)
    assert.equal((await delivered('api', board().tasks[2], '--commit', apiCommit)).ok, true)
    for (const task of board().tasks.slice(1, 3)) {
      const receipt = task.delivery
      assert.equal(receipt.repo, checkouts.get(task.assignee).repo)
      assert.equal(receipt.branch, checkouts.get(task.assignee).branch)
      const run = (action) => bus.taskDelivery(workspace, boardId, task.id, { ...action, deliveryId: receipt.id })
      await assert.rejects(run({ type: 'review', decision: 'approved' }), /teste/)
      await run({ type: 'test', command: receipt.testCommand })
      await run({ type: 'review', decision: 'approved' })
    }

    await pump()
    assert.equal(sent.at(-1).id, 'reader')
    assert.equal(existsSync(join(reader, 'front.txt')), true)
    assert.equal(existsSync(join(reader, 'api.txt')), true)
    assert.equal(git(reader, 'rev-parse', 'HEAD'), board().tasks[3].checkout.seed)
    assert.equal((await delivered('reader', board().tasks[3])).ok, true)

    // A branch pode receber novos commits depois da revisão. Eles não integram sem uma entrega aprovada.
    file(front, 'unreviewed.txt', 'draft')
    commit(front, 'Draft')
    await integration({ type: 'prepare' })
    const first = board().tasks[0].execution.integration
    assert.equal(first.base, base)
    assert.equal(first.deliveries.length, 2)
    await assert.rejects(integration({ type: 'land', commit: first.commit }), /teste/)
    await integration({ type: 'test', commit: first.commit, command: first.configuredTestCommand })
    assert.match(board().tasks[0].execution.integration.test.output, new RegExp(first.commit))
    await integration({ type: 'prepare' })
    assert.equal(board().tasks[0].execution.integration.test.state, 'pass')
    assert.equal(git(repo, 'rev-parse', 'HEAD'), base)

    file(repo, 'local.txt', 'unsaved')
    await assert.rejects(integration({ type: 'land', commit: first.commit }), /mudanças sem commit/)
    commit(repo, 'Destination advanced')
    await assert.rejects(integration({ type: 'land', commit: first.commit }), /destino avançou/)
    await integration({ type: 'prepare' })
    const candidate = board().tasks[0].execution.integration
    assert.notEqual(candidate.commit, first.commit)
    assert.equal(candidate.test, undefined)
    await integration({ type: 'test', commit: candidate.commit, command: candidate.configuredTestCommand })

    failSave = true
    await assert.rejects(integration({ type: 'land', commit: candidate.commit }), /checkpoint unavailable/)
    assert.equal(git(repo, 'rev-parse', 'HEAD'), candidate.commit)
    bus = connect()
    await integration({ type: 'land', commit: candidate.commit })
    assert.ok(board().tasks[0].execution.integration.landedAt)
    assert.equal(existsSync(join(repo, 'front.txt')), true)
    assert.equal(existsSync(join(repo, 'api.txt')), true)
    assert.equal(existsSync(join(repo, 'unreviewed.txt')), false)

    file(front, 'base.txt', 'left')
    const left = commit(front, 'Conflicting front')
    file(api, 'base.txt', 'right')
    const right = commit(api, 'Conflicting API')
    await assert.rejects(combineRevisions(repo, base, [left, right]), /base\.txt/)
    assert.equal(git(front, 'rev-parse', 'HEAD'), left)
    assert.equal(git(api, 'rev-parse', 'HEAD'), right)
    assert.equal(git(repo, 'rev-parse', 'HEAD'), candidate.commit)
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
})
