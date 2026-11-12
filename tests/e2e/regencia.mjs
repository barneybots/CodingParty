import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, sleep, waitFor } from './app.mjs'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const root = mkdtempSync(join(tmpdir(), 'codingparty-regencia-'))
const profile = join(root, 'perfil')
const project = join(root, 'projeto')
for (const dir of [join(profile, 'workspaces'), project]) mkdirSync(dir, { recursive: true })

writeFileSync(join(root, 'pi.cmd'), '@node "%~dp0fake-agent.cjs"' + '\r\n')
writeFileSync(join(root, 'fake-agent.cjs'), [
  "const fs = require('node:fs'), path = require('node:path')",
  "const { request } = require(path.join(path.dirname(process.env.SPACEPART_CLI), 'bus-client.cjs'))",
  'const base = path.join(__dirname, process.env.SPACEPART_TERMINAL_ID)',
  "process.stdin.on('data', d => fs.appendFileSync(base + '.input', d))",
  "process.stdout.write('agente de teste pronto\\r\\n> ')",
  "let seen = fs.existsSync(base + '.request') ? JSON.parse(fs.readFileSync(base + '.request', 'utf8')).seq : 0",
  'setInterval(async () => {',
  "  if (!fs.existsSync(base + '.request')) return",
  "  const job = JSON.parse(fs.readFileSync(base + '.request', 'utf8'))",
  '  if (job.seq === seen) return',
  '  seen = job.seq',
  '  let reply',
  '  try { reply = { ok: true, text: await request(job.cmd, job.args) } }',
  '  catch (err) { reply = { ok: false, text: err.message } }',
  "  fs.writeFileSync(base + '.reply.tmp', JSON.stringify({ seq: job.seq, ...reply }))",
  "  fs.renameSync(base + '.reply.tmp', base + '.reply')",
  '}, 100)'
].join('\n'))

const worker = (id, kind, x, y, unloaded) => ({
  id, type: 'terminal', position: { x, y }, width: 600, height: 340,
  data: { title: id, kind, cwd: project, unloaded }
})
const board = {
  id: 'quadro', type: 'board', position: { x: 10, y: 420 }, width: 980, height: 400,
  data: { title: 'Entregas', nextId: 1, tasks: [], stages: [
    { id: 'code', name: 'Programar', owner: 'executor' },
    { id: 'review', name: 'Revisar', owner: 'revisor', onFail: 'code' },
    { id: 'test', name: 'Testar', owner: 'testador', onFail: 'code' },
    { id: 'done', name: 'Concluído' }
  ] }
}
const edge = (source, target) => ({ id: source + '-' + target, source, target, sourceHandle: 'b', targetHandle: 't' })
writeFileSync(join(profile, 'workspaces', 'default.json'), JSON.stringify({
  version: 1, name: 'Regência', viewport: { x: 20, y: 20, zoom: 0.55 }, settings: {},
  nodes: [worker('executor', 'pi', 0, 0, true), worker('revisor', 'pi', 640, 0),
    worker('testador', 'pi', 1280, 0), worker('shell', 'shell', 1280, 420),
    { ...worker('planner', 'pi', 1920, 0), data: { title: 'Cérebro', kind: 'pi', cwd: project, roleId: 'cerebro' } }, board],
  edges: ['executor', 'revisor', 'testador', 'shell'].map(id => edge(id, board.id)).concat(edge('revisor', 'shell'))
}))
writeFileSync(join(profile, 'workspaces', 'outro.json'), JSON.stringify({
  version: 1, name: 'Outro projeto', viewport: { x: 0, y: 0, zoom: 1 }, settings: {}, nodes: [], edges: []
}))
writeFileSync(join(profile, 'settings.json'), JSON.stringify({
  currentWorkspace: 'default',
  closeChoiceSeen: true,
  prefs: { dashboardOnStart: false, onboardingDone: true, comfyAutoStart: false }
}))

const open = () => launch({
  appDir, profileDir: profile, stderrFile: join(root, 'stderr.txt'),
  env: { Path: root + ';' + (process.env.Path ?? process.env.PATH), SPACEPART_UPDATE_URL: 'http://127.0.0.1:9/' }
})
const read = (name) => existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8') : ''
let seq = 0
async function ask(id, cmd, ...args) {
  const request = ++seq
  writeFileSync(join(root, id + '.request.tmp'), JSON.stringify({ seq: request, cmd, args }))
  renameSync(join(root, id + '.request.tmp'), join(root, id + '.request'))
  const result = await waitFor(() => {
    try {
      const response = JSON.parse(read(id + '.reply'))
      return response.seq === request ? response : null
    } catch {
      return null
    }
  }, 12000)
  assert.ok(result, 'Sem resposta de ' + id + ': ' + cmd)
  return result
}
const taskArgs = (task) => ['1', '--quadro', 'quadro', '--tentativa', task.attempt.id]
let app
const state = () => app.evaluate("window.__spacepart?.store.getState().nodes.find(n => n.id === 'quadro')?.data.tasks[0]")
const at = (stage, status) => waitFor(async () => {
  const task = await state()
  return task?.stage === stage && task.attempt?.state === status ? task : null
}, 22000)

try {
  app = await open()
  await app.waitText('revisor', 'agente de teste pronto', 15000)
  const created = await ask('revisor', 'tarefa', 'nova', 'Regencia offline')
  assert.equal(created.ok, true, created.text)
  assert.match(created.text, /atribuída/)
  const pending = await at('code', 'pending')
  assert.ok(pending)
  assert.equal(read('executor.input'), '')

  await app.evaluate("window.__spacepart.store.getState().setUnloaded(['executor'], false)")
  const sent = await at('code', 'sent')
  assert.ok(sent)
  assert.equal(sent.attempt.id, pending.attempt.id)
  assert.match(read('executor.input'), /Regencia offline/)
  assert.equal((await ask('executor', 'tarefa', 'assumir', ...taskArgs(sent))).ok, true)
  assert.ok(await at('code', 'accepted'))
  assert.equal((await ask('executor', 'tarefa', 'pronta', ...taskArgs(sent), 'Código entregue')).ok, true)
  assert.ok(await waitFor(() => app.evaluate(
    "Object.values(window.__spacepart.store.getState().pulses).some(pulse => pulse.text === '#1 Regencia offline')"
  )), 'A passagem deve pulsar na ligação do quadro com o revisor')

  const review = await at('review', 'sent')
  assert.ok(review)
  assert.equal((await ask('executor', 'tarefa', 'pronta', ...taskArgs(sent), 'Duplicado')).ok, false)
  assert.equal((await state()).stage, 'review')
  assert.equal((await ask('revisor', 'tarefa', 'pronta', ...taskArgs(review), 'Revisado')).ok, true)
  const test = await at('test', 'sent')
  assert.ok(test)
  await app.switchWorkspace('Outro projeto')
  assert.equal((await ask('testador', 'tarefa', 'falhou', ...taskArgs(test), 'Teste de login falhou')).ok, true)
  await app.evaluate("document.querySelector('.attention-center__button').click()")
  assert.ok(await waitFor(() => app.evaluate(
    "document.querySelector('.attention-center__list')?.textContent.includes('Teste de login falhou')"
  )), 'A devolução deve aparecer em outro workspace')
  await app.evaluate("[...document.querySelectorAll('.attention-center__item')].find(item => item.textContent.includes('Teste de login falhou')).click()")
  assert.ok(await waitFor(() => app.evaluate(
    "window.__spacepart.store.getState().workspaceId === 'default' && Boolean(document.querySelector('[data-task-id=\"1\"].is-open'))"
  )), 'A Central deve abrir o cartão no workspace de origem')
  const returned = await at('code', 'sent')
  assert.ok(returned)
  assert.notEqual(returned.attempt.id, sent.attempt.id)
  assert.match(read('executor.input'), /Teste de login falhou/)
  assert.equal((await ask('executor', 'tarefa', 'pronta', ...taskArgs(sent), 'Retorno atrasado')).ok, false)

  const multiline = 'Mensagem manual\nWrite-Output marcador-proibido'
  assert.equal((await ask('revisor', 'send', 'shell', multiline)).ok, true)
  assert.ok(await waitFor(() => app.evaluate(
    "window.__spacepart.store.getState().activity.some(a => a.to === 'shell' && a.summary.includes('marcador-proibido'))"
  )))
  assert.doesNotMatch((await app.text('shell')) ?? '', /marcador-proibido/)

  const beforeClose = read('executor.input')
  await app.evaluate("window.spacepart.window.control('close')")
  assert.ok(await waitFor(() => app.evaluate("document.visibilityState === 'hidden'")), 'O X deve ocultar a janela')
  await app.close()
  app = undefined
  app = await open()
  const uncertain = await at('code', 'uncertain')
  assert.ok(uncertain)
  assert.equal(uncertain.attempt.id, returned.attempt.id)
  assert.ok(uncertain.log.some(event => event.text.includes('Teste de login falhou')))
  await sleep(9000)
  assert.equal(read('executor.input'), beforeClose)
  await app.evaluate("window.spacepart.bus.boardAction('default', 'quadro', { type: 'retry', taskId: 1 })")
  const retried = await at('code', 'sent')
  assert.ok(retried)
  assert.notEqual(retried.attempt.id, returned.attempt.id)
  assert.equal((await ask('executor', 'tarefa', 'pronta', ...taskArgs(returned), 'Retorno antigo')).ok, false)
  console.log('OK: passagem animada, Central entre workspaces, janela oculta, revisão protegida e recuperação.')

  const canvasTask = (id) => app.evaluate(
    "window.__spacepart.store.getState().nodes.find(n => n.id === 'quadro').data.tasks.find(t => t.id === " + id + ")"
  )
  const showExecutionForm = () => app.evaluate(`(() => {
    window.__spacepart.store.getState().setDashboardOpen(true)
  })()`)
  const openForm = async () => {
    await showExecutionForm()
    assert.ok(await waitFor(() => app.evaluate("[...document.querySelectorAll('.dashboard button')].some(b => b.textContent.trim() === 'Nova execução')")))
    await app.evaluate("[...document.querySelectorAll('.dashboard button')].find(b => b.textContent.trim() === 'Nova execução').click()")
    assert.ok(await waitFor(() => app.evaluate("Boolean(document.querySelector('.execution-dialog[open]'))")))
  }
  const fillExecutionField = (label, value) => app.evaluate(`(() => {
    const field = [...document.querySelectorAll('.execution-dialog .field')].find(label => label.querySelector('.field__label').textContent === ${JSON.stringify(label)})
    const input = field.querySelector('input, textarea, select')
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, ${JSON.stringify(value)})
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })()`)

  await openForm()
  await fillExecutionField('Objetivo', 'Pedido direto pelo Início')
  await fillExecutionField('Agente inicial', 'revisor')
  await app.evaluate("document.querySelector('.execution-dialog button[type=submit]').click()")
  assert.ok(await waitFor(async () => (await canvasTask(2))?.attempt?.state === 'sent'))
  assert.match(read('revisor.input'), /Pedido direto pelo Início/)

  await openForm()
  await app.evaluate("document.querySelectorAll('input[name=execution-mode]')[2].click()")
  await fillExecutionField('Objetivo', 'Briefing planejado')
  await fillExecutionField('Agente inicial', 'testador')
  await fillExecutionField('Critérios de aceite', 'Validar o formulário')
  await app.evaluate("document.querySelector('.execution-dialog button[type=submit]').click()")
  assert.ok(await waitFor(async () => (await canvasTask(3))?.execution?.criteria === 'Validar o formulário'))
  assert.equal((await canvasTask(3)).attempt, undefined)
  assert.doesNotMatch(read('testador.input'), /Briefing planejado/)
  assert.ok(await waitFor(() => app.evaluate("Boolean(document.querySelector('[data-task-id=\\\"3\\\"] .execution-card__actions .button--primary'))")))
  await app.evaluate("document.querySelector('[data-task-id=\\\"3\\\"] .execution-card__actions .button--primary').click()")
  assert.ok(await waitFor(async () => (await canvasTask(3))?.attempt?.state === 'sent'))
  assert.match(read('testador.input'), /Validar o formulário/)
  console.log('OK: pedido direto, rascunho sem despacho e início explícito com critérios de aceite.')

  const team = {
    id: 'equipe-teste-paralela', name: 'Equipe teste paralelo', description: '',
    members: ['interface', 'api', 'integracao'].map((key, i) => ({
      key, title: key, kind: 'pi', x: i * 640, y: 0, width: 580, height: 300
    })),
    extras: [], links: [],
    executionPlan: [
      { key: 'front', title: 'Preparar interface', assignee: 'interface', dependsOn: [] },
      { key: 'api', title: 'Preparar API', assignee: 'api', dependsOn: [] },
      { key: 'merge', title: 'Integrar resultados', assignee: 'integracao', dependsOn: ['front', 'api'] }
    ]
  }
  await app.evaluate('window.spacepart.teams.save(' + JSON.stringify(team) + ')')
  await openForm()
  await app.evaluate("document.querySelectorAll('input[name=execution-mode]')[3].click()")
  assert.ok(await waitFor(() => app.evaluate("Boolean(document.querySelector('option[value=equipe-teste-paralela]'))")))
  await fillExecutionField('Objetivo', 'Projeto paralelo')
  await fillExecutionField('Partitura', team.id)
  await fillExecutionField('Pasta de trabalho dos agentes', project)
  await app.evaluate("[...document.querySelectorAll('.execution-dialog button')].find(button => button.textContent.trim() === 'Gerar plano com o Cérebro').click()")
  const proposalId = await waitFor(() => read('planner.input').match(/requestId=([a-z0-9-]{36})/i)?.[1], 25000)
  assert.ok(proposalId, 'O Cérebro deve receber um pedido de plano identificado')
  assert.match(read('planner.input'), /Projeto paralelo/)
  const proposal = team.executionPlan.map((step) => ({ ...step, criteria: 'Conferir ' + step.title }))
  assert.equal((await ask('executor', 'plano', proposalId, JSON.stringify(proposal))).ok, false)
  assert.equal((await ask('planner', 'plano', proposalId, JSON.stringify(proposal))).ok, true)
  assert.ok(await waitFor(() => app.evaluate("document.querySelector('.execution-planner')?.textContent.includes('Proposta recebida')")))
  assert.equal(await app.evaluate("window.__spacepart.store.getState().nodes.some(n => n.type === 'board' && n.data.executionBoard)"), false)
  await fillExecutionField('Critério de aceite da tarefa', 'Confirmar a interface editada')
  await app.evaluate("document.querySelector('.execution-dialog button[type=submit]').click()")

  const planBoard = () => app.evaluate("window.__spacepart.store.getState().nodes.find(n => n.type === 'board' && n.data.executionBoard)")
  const firstDispatch = await waitFor(async () => {
    const board = await planBoard()
    return board?.data.tasks.length === 4 && board.data.tasks.slice(1, 3).every(task => task.attempt?.state === 'sent') && board
  }, 25000)
  assert.ok(firstDispatch, 'As duas tarefas independentes devem ser enviadas')
  const [execution, front, api, integration] = firstDispatch.data.tasks
  assert.equal(execution.execution.partitura, team.name)
  assert.equal(integration.attempt, undefined)
  assert.deepEqual(integration.planStep.dependsOn, [front.id, api.id])
  assert.match(read(front.assignee + '.input'), /Preparar interface/)
  assert.match(read(front.assignee + '.input'), /Confirmar a interface editada/)
  assert.match(read(api.assignee + '.input'), /Preparar API/)
  const control = (taskId, action) => app.evaluate('window.spacepart.bus.executionControl("default",' +
    JSON.stringify(firstDispatch.id) + ',' + taskId + ',' + JSON.stringify(action) + ')')
  await control(execution.id, { type: 'pause' })
  assert.ok(await waitFor(async () => (await planBoard())?.data.tasks[0].execution.control?.state === 'paused'))

  const planArgs = (task) => [String(task.id), '--quadro', firstDispatch.id, '--tentativa', task.attempt.id]
  assert.equal((await ask(front.assignee, 'tarefa', 'pronta', ...planArgs(front), 'Interface pronta')).ok, true)
  assert.equal((await ask(api.assignee, 'tarefa', 'falhou', ...planArgs(api), 'API retornou erro')).ok, true)
  assert.ok(await waitFor(async () => (await planBoard())?.data.tasks[2].returned?.reason === 'API retornou erro'))
  assert.equal((await planBoard()).data.tasks[3].attempt, undefined)
  assert.equal(read(integration.assignee + '.input').includes('Integrar resultados'), false)

  await app.evaluate(`window.spacepart.bus.boardAction('default', ${JSON.stringify(firstDispatch.id)}, { type: 'retry', taskId: ${api.id} })`)
  assert.ok(await waitFor(async () => (await planBoard())?.data.tasks[2].attempt?.state === 'pending'))
  await sleep(1200)
  assert.equal((await planBoard()).data.tasks[2].attempt.state, 'pending')
  await control(execution.id, { type: 'resume' })
  const retry = await waitFor(async () => {
    const task = (await planBoard())?.data.tasks[2]
    return task?.attempt?.state === 'sent' && task.attempt.id !== api.attempt.id && task
  }, 15000)
  assert.ok(retry)
  assert.equal((await ask(api.assignee, 'tarefa', 'pronta', ...planArgs(api), 'Retorno atrasado')).ok, false)
  assert.equal((await ask(api.assignee, 'tarefa', 'pronta', ...planArgs(retry), 'API verificada')).ok, true)
  const integrationSent = await waitFor(async () => {
    const task = (await planBoard())?.data.tasks[3]
    return task?.attempt?.state === 'sent' && task
  }, 15000)
  assert.ok(integrationSent)
  assert.match(read(integration.assignee + '.input'), /Interface pronta/)
  assert.match(read(integration.assignee + '.input'), /API verificada/)
  await app.switchWorkspace('Outro projeto')
  assert.equal((await ask(integration.assignee, 'tarefa', 'pronta', ...planArgs(integrationSent), 'Integração validada')).ok, true)
  const completed = `window.spacepart.app.attentionList().then(items => items.some(item => item.kind === 'completed' && item.nodeId === ${JSON.stringify(firstDispatch.id)}))`
  assert.ok(await waitFor(() => app.evaluate(completed)), 'Conclusão deve aparecer no outro workspace')
  await app.evaluate("document.querySelector('.attention-center__button').click()")
  await app.evaluate("[...document.querySelectorAll('.attention-center__filters button')].find(button => button.textContent.includes('Concluído ainda não visto')).click()")
  const completedItem = '.attention-center__item'
  await app.evaluate(`document.querySelector('#attention-list').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))`)
  assert.ok(await app.evaluate(`document.activeElement.matches(${JSON.stringify(completedItem)})`))
  await app.evaluate('document.activeElement.click()')
  assert.ok(await waitFor(async () => (await planBoard())?.data.tasks.every(task => task.stage === 'done')))
  assert.ok(await waitFor(async () => !(await app.evaluate(completed))), 'Abrir o cartão deve marcar a conclusão como vista')
  const rootCard = `[data-id="${firstDispatch.id}"] [data-task-id="${execution.id}"]`
  await app.evaluate(`[...document.querySelectorAll(${JSON.stringify(rootCard + ' button')})].find(button => button.textContent === 'Acompanhar na Mesa').click()`)
  assert.ok(await waitFor(() => app.evaluate("document.querySelector('.mesa-execution__history')?.textContent.includes('Integração validada')")))
  await app.evaluate("window.__spacepart.store.getState().closeMesa()")
  console.log('OK: Partitura, duas tarefas paralelas, falha, nova tentativa e integração após as dependências.')

  const git = (...args) => execFileSync('git', args, { cwd: project, encoding: 'utf8', windowsHide: true }).trim()
  git('init', '-q')
  git('config', 'user.name', 'CodingParty test')
  git('config', 'user.email', 'codingparty-test@example.invalid')
  writeFileSync(join(project, 'sample.txt'), 'base\n')
  git('add', '.')
  git('commit', '-qm', 'base')
  const gitBase = git('rev-parse', 'HEAD')
  writeFileSync(join(project, 'sample.txt'), 'entrega\n')
  writeFileSync(join(project, '.codingparty.json'), JSON.stringify({ teste: 'node check.cjs' }))
  writeFileSync(join(project, 'check.cjs'), "process.exitCode = require('node:fs').readFileSync('sample.txt','utf8').startsWith('entrega') ? 0 : 7")
  git('add', '.')
  git('commit', '-qm', 'entrega')
  const deliveredCommit = git('rev-parse', 'HEAD')
  writeFileSync(join(project, 'sample.txt'), 'edição local\n')
  await app.evaluate("window.spacepart.bus.boardAction('default','quadro',{type:'require-git', taskId:1, required:true})")
  assert.ok(await waitFor(async () => (await canvasTask(1))?.requiredDeliveryStage === 'code'))
  assert.equal((await ask('executor', 'tarefa', 'pronta', ...taskArgs(retried), 'Sem commit')).ok, false)
  assert.equal((await ask('executor', 'tarefa', 'pronta', ...taskArgs(retried), 'Com commit', '--commit', deliveredCommit, '--base', gitBase)).ok, true)
  const receipt = await waitFor(async () => (await canvasTask(1))?.delivery)
  assert.equal(receipt.commit, deliveredCommit)
  const deliveryAction = (action) => app.evaluate('window.spacepart.bus.taskDelivery("default","quadro",1,' +
    JSON.stringify({ ...action, deliveryId: receipt.id }) + ')')
  assert.match((await deliveryAction({ type: 'diff' })).patch, /\+entrega/)
  await assert.rejects(deliveryAction({ type: 'review', decision: 'approved' }), /teste/)
  await deliveryAction({ type: 'test', command: 'node check.cjs' })
  assert.equal((await canvasTask(1)).delivery.test.state, 'pass')
  await deliveryAction({ type: 'review', decision: 'approved' })
  assert.ok(await waitFor(async () => (await canvasTask(1))?.stage === 'review'))
  assert.equal((await canvasTask(1)).delivery.review.decision, 'approved')
  assert.match(git('status','--porcelain'), /M sample.txt/)
  console.log('OK: diff e teste do commit entregue, revisão e avanço de etapa.')

  const directBefore = await canvasTask(2)
  assert.equal(directBefore.attempt.holder, 'revisor')
  await app.evaluate("window.spacepart.pty.kill('revisor')")
  const interrupted = await waitFor(async () => {
    const task = await canvasTask(2)
    return task?.attempt?.state === 'uncertain' && task
  })
  assert.ok(interrupted)
  const directCard = '[data-id="quadro"] [data-task-id="2"]'
  await app.evaluate(`(() => {
    const card = document.querySelector(${JSON.stringify(directCard)})
    if (card && !card.classList.contains('is-open')) card.click()
  })()`)
  assert.ok(await waitFor(() => app.evaluate(`[...document.querySelectorAll(${JSON.stringify(directCard + ' button')})]
    .some(button => button.textContent.trim() === 'Retomar tarefa')`)))
  await app.evaluate(`[...document.querySelectorAll(${JSON.stringify(directCard + ' button')})]
    .find(button => button.textContent.trim() === 'Retomar tarefa').click()`)
  const restarted = await waitFor(async () => {
    const task = await canvasTask(2)
    return task?.attempt?.state === 'sent' && task.attempt.id !== directBefore.attempt.id && task
  }, 25000)
  assert.ok(restarted, 'Retomar tarefa deve reabrir o terminal e usar outra tentativa')
  const directArgs = (attempt) => ['2', '--quadro', 'quadro', '--tentativa', attempt]
  assert.equal((await ask('revisor', 'tarefa', 'pronta', ...directArgs(directBefore.attempt.id), 'Resposta antiga')).ok, false)
  await app.evaluate("window.spacepart.bus.executionControl('default','quadro',2,{type:'cancel'})")
  assert.ok(await waitFor(async () => (await canvasTask(2))?.execution.control?.state === 'cancelled'))
  assert.equal((await ask('revisor', 'tarefa', 'pronta', ...directArgs(restarted.attempt.id), 'Resposta cancelada')).ok, false)
  console.log('OK: pausa, retomada de envios, reabertura do terminal e cancelamento.')
} finally {
  if (app) await app.close()
  console.log('Perfil isolado do teste: ' + root)
}
