// Verificação da tela do CodingParty 2.0 de ponta a ponta, com agentes de mentira e um perfil à parte.
// Uso: node tests/e2e/console.mjs [parte…]   (sem nada, roda todas)
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { canvas, progress } from '../fixtures/canvas-1.1.mts'
import { sleep, waitFor } from './app.mjs'
import { newWorld } from './mundo.mjs'

const wanted = process.argv.slice(2)
let world = newWorld()
const prints = process.env.CP_PRINTS ?? world.at('prints')
mkdirSync(prints, { recursive: true })
let app = await world.open()
const S = 'window.__spacepart.store.getState()'
const results = []
const ok = (value, what) => {
  if (!value) throw new Error(what)
}
const wrote = async (name) => world.wrote(await app.nodeId(name))
const nodes = (type) => app.evaluate(`${S}.nodes.filter((n) => n.type === '${type}').map((n) => ({ id: n.id, ...n.data }))`)
const shot = (name) => app.screenshot(`${prints}/${name}.png`)
const openFolder = async (name) => {
  await app.evaluate(`window.__spacepart.openFolder(${JSON.stringify(world.at(name))})`)
  await app.until(`${S}.loaded && ${S}.name === '${name}'`)
}
// Um agente pelo comando /novo
async function agent(kind, name, joins) {
  await app.say(`/novo ${kind}`)
  await app.answer(name)
  if (joins !== undefined) await app.answer(joins ? 'Sim' : 'Não')
  await app.until(`${S}.nodes.some((n) => n.data.title === '${name}')`)
  await waitFor(async () => (await wrote(name))?.includes('pronto'), 15_000)
}
// As partes rodam sozinhas ou em sequência: quem ainda não existe é criado
const openTab = (tab) => app.evaluate(`${S}.setView({ tab: '${tab}', tabs: ['console', 'team', 'board', 'notes'] })`)
const need = async (name) => (await app.nodeId(name)) || agent('claude', name, true)
const status = async (name) => app.evaluate(`${S}.status[${JSON.stringify(await app.nodeId(name))}]`)
const answered = (words) => app.until(`[...document.querySelectorAll('.cp-says__body')].some((e) => e.innerText.includes(${JSON.stringify(words)}))`, `resposta "${words}"`)

async function part(name, run) {
  if (wanted.length && !wanted.includes(name) && name !== 'inicio') return
  const began = Date.now()
  const first = app
  const before = app.errors.length
  const fresh = () => app.errors.slice(app === first ? before : 0)
  try {
    await run()
    if (fresh().length) throw new Error('erros na tela')
    results.push([name, true])
    console.log(`ok      ${name} (${((Date.now() - began) / 1000).toFixed(1)} s)`)
  } catch (error) {
    results.push([name, false])
    console.log(`FALHOU  ${name}: ${error.message}${await app.evaluate('document.hidden').catch(() => false) ? ' (janela escondida)' : ''}`)
    for (const text of fresh()) console.log(`        ${text.split('\n').slice(0, 6).join('\n        ')}`)
    for (const one of await nodes('terminal').catch(() => [])) console.log(`        [${one.title}] ${world.wrote(one.id).slice(-500).replaceAll('\n', '\n          ')}`)
    await shot(`falhou-${name}`).catch(() => {})
    // Não deixa uma pergunta ou painel aberto atrapalhar a parte seguinte
    await app.key('Escape', 'Escape', 27).catch(() => {})
    await app.key('Escape', 'Escape', 27).catch(() => {})
  }
}

await part('inicio', async () => {
  await app.sees('Oi! Eu sou o CodingParty.')
  await shot('inicio')
  await openFolder('loja')
  await app.sees('O que vamos fazer?')
  await app.say('Conte o que tem aqui')
  // Dois agentes instalados: pergunta quem faz
  await app.answer('Claude Code')
  await answered('Recebi: Conte o que tem aqui')
  await shot('conversa')
})

await part('pedidos', async () => {
  await app.say('Mude o preço\n')
  await app.evaluate(`window.dispatchEvent(new CustomEvent('cp-fill', { detail: 'Troque o preço\\n!mude preco.txt | 12' }))`)
  await sleep(200)
  await app.enter()
  await app.sees('mudou preco.txt')
  ok(readFileSync(world.at('loja', 'preco.txt'), 'utf8') === '12\n', 'o arquivo não mudou')
  await app.evaluate(`window.dispatchEvent(new CustomEvent('cp-fill', { detail: 'Pergunte\\n!pergunte Posso continuar?' }))`)
  await sleep(200)
  await app.enter()
  await app.sees('Claude precisa de você')
  await shot('pergunta-do-agente')
  await app.shortcut('A', 'KeyA', 65)
  await app.until(`document.activeElement?.classList.contains('xterm-helper-textarea')`, 'o teclado ir para o terminal')
  await app.enter()
  await app.until(`!document.querySelector('.cp-top__state .cp-warn')`, 'o aviso sair')
  await app.shortcut(' ', 'Space', 32)
  await app.press('=ver conversa')
})

await part('equipe', async () => {
  await agent('claude', 'Bia', true)
  await app.until(`document.querySelectorAll('.cp-term').length === 2`, 'dois terminais lado a lado')
  await shot('equipe')
  const [team] = await nodes('band')
  ok(team.members.length === 2, 'a equipe não juntou os dois')
  await app.say('@Claude !rode send Bia "bom dia"')
  await waitFor(async () => (await wrote('Bia'))?.includes('bom dia'), 10_000)
  ok((await wrote('Bia')).includes('bom dia'), 'a mensagem não chegou')
  // Fora da equipe não conversa
  await agent('claude', 'Caio', false)
  await app.say('@Caio !rode send Bia "psiu"')
  await sleep(2500)
  ok(!(await wrote('Bia')).includes('psiu'), 'quem está fora da equipe conseguiu falar')
  await app.say('/equipes')
  await app.sees('Fora de equipe', '.cp-side')
  await app.press('=coordenar', '.cp-side')
  await app.sees('coordena os outros', '.cp-side')
  await shot('equipes')
  await app.press('=fechar', '.cp-side')
})

await part('quadro', async () => {
  await need('Bia')
  await app.say('/tarefa')
  await app.answer('Arrumar o menu')
  await app.answer('Bia')
  await app.sees('Arrumar o menu', '.cp-board')
  const task = async () => (await nodes('board'))[0].tasks[0]
  await waitFor(async () => (await task()).attempt?.state === 'sent', 15_000)
  ok(['sent', 'accepted'].includes((await task()).attempt?.state), `a tarefa não foi entregue: ${JSON.stringify((await task()).attempt)}`)
  await waitFor(async () => (await wrote('Bia'))?.includes('Arrumar o menu'), 8000)
  await shot('quadro')
  // O agente termina e a tarefa espera a pessoa
  await app.say('@Bia !rode tarefa pronta 1 "menu arrumado" --tentativa $tentativa')
  await app.sees('esperando você revisar', '.cp-board')
  await shot('quadro-revisao')
  await app.press('=devolver', '.cp-board')
  await app.answer('Falta no celular')
  await app.until(`!document.querySelector('.cp-board').innerText.includes('esperando você revisar')`, 'a tarefa voltar')
  await waitFor(async () => (await wrote('Bia'))?.includes('Falta no celular'), 15_000)
  ok((await wrote('Bia')).includes('Falta no celular'), 'o motivo não chegou a quem fez')
  await app.say('@Bia !rode tarefa pronta 1 "agora sim" --tentativa $tentativa')
  await app.sees('esperando você revisar', '.cp-board')
  await app.press('.cp-card__open')
  await app.sees('agora sim', '.cp-side')
  await shot('tarefa')
  await app.press('=aprovar', '.cp-side')
  await app.until(`!!document.querySelector('.cp-card__done')`, 'a tarefa ficar pronta')
  await app.until(`document.querySelector('.cp-tabs').innerText.includes('1/1')`, 'a aba contar 1/1')
  await app.press('=fechar', '.cp-side')
})

// Um campo comum de formulário (as janelas usam input, select e textarea)
const fill = (selector, value, index = 0) => app.until(`(() => {
  const el = document.querySelectorAll(${JSON.stringify(selector)})[${index}]
  if (!el) return false
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${JSON.stringify(value)})
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
  return true
})()`, `preencher ${selector}`)

await part('execucao', async () => {
  await app.say('/execucao')
  await app.until(`!!document.querySelector('.execution-dialog')`, 'a janela da execução')
  await app.evaluate(`[...document.querySelectorAll('.execution-dialog__choice')].at(-1).querySelector('input').click()`)
  await app.until(`!!document.querySelector('.automatic-plan')`, 'o plano automático')
  await fill('.execution-dialog input[required]', 'Página nova da loja')
  await fill('.automatic-plan__folder input', world.at('loja'))
  for (const n of [0, 1, 2]) await fill('.automatic-plan > details select', 'claude', n)
  for (const n of [0, 1]) await app.evaluate(`document.querySelectorAll('.automatic-plan__step .delivery-card__require input')[${n}].click()`)
  await shot('execucao-plano')
  await app.press('.execution-dialog button[type=submit]')
  await app.until(`!document.querySelector('.execution-dialog') || !!document.querySelector('.execution-dialog [role=alert]')`, 'a execução começar', 30_000)
  const problem = await app.evaluate(`document.querySelector('.execution-dialog [role=alert]')?.innerText`)
  ok(!problem, problem)
  const board = async () => (await nodes('board')).find((one) => one.executionBoard)
  const step = async (n) => (await board()).tasks.filter((task) => task.planStep)[n]
  const nameOf = async (n) => { const { assignee } = await step(n); return (await nodes('terminal')).find((one) => one.id === assignee).title }
  const sent = (n) => waitFor(async () => ['sent', 'accepted'].includes((await step(n)).attempt?.state), 25_000)
  ok(await sent(0) && await sent(1), 'as duas primeiras tarefas não foram entregues')
  ok(!['sent', 'accepted'].includes((await step(2)).attempt?.state), 'a terceira tarefa não esperou as outras')
  const [first, second, third] = [await step(0), await step(1), await step(2)]
  ok(first.checkout?.cwd && first.checkout.cwd !== second.checkout?.cwd, 'as tarefas deviam ter cada uma a sua cópia')
  const ask = async (n, text) => {
    const id = (await step(n)).assignee
    await app.evaluate(`window.spacepart.pty.submit(${JSON.stringify(id)}, ${JSON.stringify(text)})`)
  }
  await waitFor(async () => (await world.wrote(first.assignee)).includes('Recebi') && (await world.wrote(second.assignee)).includes('Recebi'), 15_000)
  await ask(0, `!mude vitrine.html | <h1>Vitrine</h1>\n!entregue ${first.id} | vitrine pronta`)
  await ask(1, `!mude api.txt | rascunho\n!entregue ${second.id} | api pronta`)
  await app.until(`${S}.nodes.find((n) => n.data.executionBoard).data.tasks.filter((t) => t.delivery).length === 2`, 'as duas entregas chegarem', 20_000)
  const open = async (n) => app.evaluate(`window.__spacepart.shell.setState({ board: ${JSON.stringify((await board()).id)}, task: ${(await step(n)).id}, side: 'task' })`)
  // Devolve a segunda, com o motivo; o agente refaz e entrega de novo
  await open(1)
  await app.press('=ver o que mudou', '.cp-side').catch(() => app.press('.cp-side section .cp-btns button'))
  await app.sees('rascunho', '.cp-side')
  await shot('execucao-entrega')
  await fill('.cp-side textarea', 'Faltou o preço')
  await app.press('=devolver', '.cp-side')
  await waitFor(async () => (await step(1)).returned && (await step(1)).delivery.review?.decision === 'rejected', 8000)
  await app.press('=mandar de novo', '.cp-side')
  await waitFor(async () => world.wrote((await step(1)).assignee).includes('Faltou o preço'), 15_000)
  ok(world.wrote((await step(1)).assignee).includes('Faltou o preço'), 'o motivo não chegou a quem fez')
  await ask(1, `!mude api.txt | preco 10\n!entregue ${second.id} | api com preço`)
  await waitFor(async () => (await step(1)).delivery?.review === undefined, 15_000)
  for (const n of [0, 1]) {
    await open(n)
    await app.press('=aprovar', '.cp-side')
    await waitFor(async () => (await step(n)).delivery?.review?.decision === 'approved', 10_000)
  }
  ok(await sent(2), 'a terceira tarefa não começou depois das aprovações')
  // Quem confere recebe o trabalho dos dois já junto
  const joined = (await step(2)).checkout.cwd
  ok(existsSync(join(joined, 'vitrine.html')) && readFileSync(join(joined, 'api.txt'), 'utf8').includes('preco 10'), 'a cópia de quem confere não tem as duas entregas')
  await waitFor(async () => (await world.wrote(third.assignee)).includes('Recebi'), 15_000)
  await ask(2, `!rode tarefa pronta ${third.id} "conferido" --tentativa $tentativa`)
  const root = (await board()).tasks.find((task) => task.execution)
  await waitFor(async () => (await board()).tasks.find((task) => task.execution).stage === (await board()).stages.at(-1).id, 15_000)
  await app.evaluate(`window.__spacepart.shell.setState({ task: ${root.id}, side: 'task' })`)
  await app.press('=Juntar as entregas', '.cp-side')
  await app.until(`!!document.querySelector('.cp-side .cp-field input')`, 'a combinação', 15_000)
  await fill('.cp-side .cp-field input', 'git --version')
  await app.press('=Testar tudo junto', '.cp-side')
  await app.sees('passou', '.cp-side', 20_000)
  await shot('execucao-juntar')
  ok(!existsSync(world.at('loja', 'api.txt')), 'chegou ao projeto antes da hora')
  await app.press('=Levar para o projeto', '.cp-side')
  await app.answer('Levar')
  await app.sees('Juntado em', '.cp-side', 15_000)
  ok(readFileSync(world.at('loja', 'api.txt'), 'utf8').includes('preco 10') && existsSync(world.at('loja', 'vitrine.html')), 'o trabalho não chegou ao projeto')
  await shot('execucao-fim')
  await app.press('=fechar', '.cp-side')
})

// Várias equipes no mesmo projeto: filtro, divisórias e quem fala com quem
await part('equipes', async () => {
  await need('Bia')
  await agent('pi', 'Nina', false)
  await agent('pi', 'Otto', false)
  await app.say('/equipes')
  await app.press('=nova equipe', '.cp-side')
  // Só a Nina e o Otto entram
  await app.until(`(() => { for (const b of document.querySelectorAll('.cp-side .cp-choice')) if ((b.getAttribute('aria-pressed') === 'true') !== ['Nina', 'Otto'].includes(b.textContent)) { b.click(); return false } return !!document.querySelector('.cp-side .cp-choice') })()`, 'escolher os dois')
  await shot('equipes-nova')
  await app.press('=criar equipe', '.cp-side')
  await app.answer('Fundo')
  await app.sees('Fundo', '.cp-side')
  await app.press('=fechar', '.cp-side')
  const one = (await nodes('band')).find((team) => team.title === 'Fundo')
  ok(one?.members.length === 2, 'a equipe Fundo não tem os dois')
  await app.say('@Nina !rode send Otto "chegou"')
  await waitFor(async () => (await wrote('Otto')).includes('chegou'), 12_000)
  ok((await wrote('Otto')).includes('chegou'), 'a mensagem não chegou dentro da equipe nova')
  await app.say('@Nina !rode send Claude "intrusa"')
  await sleep(2500)
  ok(!(await wrote('Claude')).includes('intrusa'), 'uma equipe falou com a outra')
  // Filtro por equipe e divisória arrastada
  await app.say('/equipe')
  await app.press('=Fundo', '.cp-split')
  await app.until(`document.querySelectorAll('.cp-term').length === 2`, 'só os dois da equipe')
  await sleep(500)
  const divider = await app.rect(`document.querySelector('.cp-split [role=separator]')`)
  const width = `document.querySelector('.cp-term').getBoundingClientRect().width`
  const old = await app.evaluate(width)
  await app.drag({ x: divider.x + divider.w / 2, y: divider.y + 60 }, { x: divider.x + 160, y: divider.y + 60 })
  await sleep(300)
  ok(await app.evaluate(width) > old + 100, 'a divisória não mudou o tamanho')
  await shot('equipes-filtro')
  await app.evaluate(`document.querySelector('.cp-split [role=separator]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)
  await app.press('=Todos', '.cp-split')
  await sleep(500)
  await shot('equipes-todos')
})

await part('notas', async () => {
  await need('Caio')
  await app.say('/nota Regras')
  await app.until(`!!document.activeElement?.closest('.cp-note')`, 'a nota aberta para escrever')
  await app.type('Usar azul')
  await app.say('@Caio !rode note "e verde" --para Regras')
  await sleep(1500)
  const read = async () => (await nodes('note'))[0].text
  await waitFor(async () => (await read()).includes('verde'), 6000)
  ok((await read()).includes('verde'), `o agente não escreveu na nota: ${await read()}`)
  // Só leitura para o Caio
  await app.press('.cp-access summary')
  await app.evaluate(`[...document.querySelectorAll('.cp-access__row')].find((r) => r.innerText.startsWith('Caio')).querySelectorAll('button')[1].click()`)
  await app.say('@Caio !rode note "vermelho" --para Regras')
  await sleep(2000)
  ok(!(await read()).includes('vermelho'), 'escreveu numa nota que só podia ler')
  await shot('notas')
})

await part('arquivos', async () => {
  await app.say('/arquivos')
  await app.sees('index.html', '.cp-files')
  await app.press('.cp-file .cp-file__name')
  ok((await app.evaluate(`document.querySelector('.cp-line__field').value`)).length > 0, 'clicar num arquivo não citou')
  await app.press('=fixar', '.cp-files')
  await app.sees('Fixados para os agentes')
  await shot('arquivos')
  await app.evaluate(`window.dispatchEvent(new CustomEvent('cp-fill', { detail: '' }))`)
})

await part('navegador', async () => {
  await need('Bia')
  await app.say(`/navegador file:///${world.at('loja', 'index.html').replaceAll('\\', '/')}`)
  await app.until(`!!document.querySelector('webview')`, 'a página abrir')
  await sleep(2500)
  await shot('navegador')
  const [page] = await nodes('portal')
  await app.say(`@Bia !rode portal "${page.title}" ler`)
  await waitFor(async () => (await wrote('Bia')).includes('Loja'), 8000)
  ok((await wrote('Bia')).includes('Loja'), `o agente não leu a página: ${(await wrote('Bia')).slice(-300)}`)
  await app.say('/quadro')
  ok(await app.evaluate(`getComputedStyle(document.querySelector('.cp-browser')).visibility === 'hidden' && !!document.querySelector('webview')`), 'a página fechou ao trocar de aba')
})

await part('imagens', async () => {
  await app.say('/imagem uma casa azul')
  await app.until(`document.querySelector('.cp-images textarea')?.value === 'uma casa azul'`, 'o gerador receber o pedido')
  await sleep(600)
  await shot('imagens')
})

await part('alcance', async () => {
  // Um gerador aberto antes dos agentes: quem chega depois também alcança
  await openFolder('fotos')
  await app.say('/imagem')
  await app.until(`${S}.nodes.some((n) => n.type === 'generator')`, 'o gerador')
  await app.say('/novo claude')
  await app.answer('Rui')
  await waitFor(async () => (await wrote('Rui'))?.includes('pronto'), 15_000)
  await app.say('@Rui !rode list')
  await waitFor(async () => (await wrote('Rui')).includes('Geradores de imagem ao seu alcance'), 15_000)
  ok((await wrote('Rui')).includes('Geradores de imagem ao seu alcance'), 'o agente novo não alcança o gerador')
  // Fechado pela pessoa: o agente fica sabendo que existe, e um clique libera
  await app.evaluate(`window.__spacepart.store.setState({ edges: [] })`)
  await sleep(800)
  await app.say('@Rui !rode list')
  await waitFor(async () => (await wrote('Rui')).includes('ainda não liberou'), 15_000)
  ok((await wrote('Rui')).includes('ainda não liberou'), 'o agente não soube do gerador fechado')
  await app.say('/imagem')
  await sleep(400)
  await shot('gerador-fechado')
  await app.press('=liberar para os agentes')
  await app.sees('todos os agentes leem e escrevem')
  await openFolder('loja')
})

await part('abas', async () => {
  const tabs = () => app.evaluate(`[...document.querySelectorAll('.cp-tab')].map((e) => e.dataset.tab).join()`)
  const mouse = (tab, type, button) => app.evaluate(`document.querySelector('[data-tab="${tab}"]').dispatchEvent(new MouseEvent('${type}', { bubbles: true, cancelable: true, button: ${button} }))`)
  const gone = (tab) => app.until(`!document.querySelector('[data-tab="${tab}"]')`, `a aba ${tab} fechar`)
  await app.say('/imagem uma casa azul')
  await app.until(`!!document.querySelector('[data-tab="images"]')`, 'a aba de imagens')
  await mouse('images', 'contextmenu', 2)
  await sleep(300)
  await shot('aba-menu')
  await app.answer('fechar a aba')
  await gone('images')
  ok((await nodes('generator')).length > 0, 'fechar a aba apagou o gerador')
  ok(await app.evaluate(`${S}.view.tab !== 'images'`), 'continuou na aba fechada')
  // Volta pelo comando, com o que tinha, e fecha pelo × e pelo botão do meio
  await app.say('/imagem')
  await app.until(`!!document.querySelector('[data-tab="images"]')`, 'a aba voltar')
  await app.evaluate(`document.querySelector('[data-tab="images"] + .cp-tab__x').click()`)
  await gone('images')
  await app.say('/nota compras')
  await app.until(`!!document.querySelector('[data-tab="notes"]')`, 'a aba de notas')
  await mouse('notes', 'auxclick', 1)
  await gone('notes')
  // A primeira não fecha; reabrir traz a última
  await app.say('/quadro')
  await app.until(`!!document.querySelector('[data-tab="board"]')`, 'a aba do quadro')
  await mouse('console', 'auxclick', 1)
  await mouse('console', 'contextmenu', 2)
  await app.answer('reabrir a última fechada')
  await app.until(`${S}.view.tab === 'notes'`, 'reabrir a última')
  ok((await tabs()).startsWith('console'), 'a conversa fechou')
})

await part('recusa', async () => {
  // Um programa atualizado que não conhece mais nenhuma opção
  writeFileSync(world.at('bin', 'pi.cmd'), `@if not "%~1"=="" (echo error: unexpected argument '%~1' found& exit /b 2)\r\n@node "%~dp0agente.cjs" pi\r\n`)
  await app.say('/novo pi')
  await app.answer('Gil')
  await app.answer('Não')
  await waitFor(async () => (await wrote('Gil'))?.includes('pronto'), 20_000)
  await app.sees('não aceitou as opções')
  await app.say('@Gil tudo certo')
  await waitFor(async () => (await wrote('Gil')).includes('Recebi: tudo certo'), 15_000)
  ok((await wrote('Gil')).includes('Recebi: tudo certo'), 'a mensagem se perdeu na reabertura')
  writeFileSync(world.at('bin', 'pi.cmd'), `@node "%~dp0agente.cjs" pi %*\r\n`)
})

await part('paineis', async () => {
  await need('Bia')
  await app.say('@Claude !rode send Bia "oi"')
  await sleep(1500)
  for (const [command, words] of [['/uso', 'Lido só deste computador'], ['/atividade', 'Bia'], ['/pendencias', ''], ['/memoria', 'pasta das suas notas'], ['/config', 'O que aparece na tela'], ['/ajuda', 'Atalhos']]) {
    await app.say(command)
    await app.until(`!!document.querySelector('.cp-side')`, command)
    if (words) await app.sees(words, '.cp-side')
    await sleep(300)
    await shot(`painel-${command.slice(1)}`)
    await app.press('=fechar', '.cp-side')
  }
})

await part('copias', async () => {
  world.git(world.at('loja'), 'commit', '--allow-empty', '-am', 'preço')
  await app.say('/copia menu novo')
  await app.until(`!!${S}.floor`, 'a cópia abrir', 30_000)
  await sleep(1500)
  const branch = await app.evaluate(`${S}.floor.branch`)
  const [tree] = await app.evaluate(`${S}.floor.worktrees`)
  writeFileSync(`${tree.path}/menu.txt`, 'menu\n')
  await app.sees('1 arquivo mudou', '.cp-page', 25_000)
  await shot('copias')
  await app.press('=juntar ao original')
  await app.until(`!!document.querySelector('.dialog')`, 'a janela de juntar')
  await sleep(800)
  await shot('juntar')
  await app.press('.dialog__actions .button--primary:not(:disabled)')
  await waitFor(() => existsSync(world.at('loja', 'menu.txt')), 15_000)
  await shot('juntar-2')
  ok(existsSync(world.at('loja', 'menu.txt')), `a mudança de ${branch} não chegou ao original`)
  await app.until(`!${S}.floor && ${S}.name === 'loja'`, 'voltar ao original', 20_000)
})

await part('corrida', async () => {
  await app.say('/corrida')
  await app.until(`!!document.querySelector('.dialog textarea')`, 'a janela da corrida')
  await app.evaluate(`document.querySelector('.dialog textarea').focus()`)
  await app.type('Fazer um rodapé')
  await sleep(500)
  await shot('corrida')
  await app.press('.dialog__actions .button--primary')
  await app.until(`document.querySelectorAll('.cp-copy').length === 3`, 'duas cópias da corrida', 40_000)
  await shot('corrida-2')
  for (let left = 2; left > 0; left--) {
    await app.press('=descartar')
    await app.answer('descartar')
    await app.until(`document.querySelectorAll('.cp-copy').length < ${left + 1}`, 'descartar a cópia', 30_000)
  }
})

await part('permissoes', async () => {
  // A trava: o comando espera a resposta, e o agente recebe o que foi decidido
  await need('Lia')
  for (const [button, result] of [['=negar', 'barrado'], ['=permitir só esta vez', 'liberado']]) {
    await app.say('@Lia !perigo sudo apt update')
    await app.sees('sudo apt update', '[role="alertdialog"]')
    await shot(`trava-${result}`)
    await app.press(button, '[role="alertdialog"]')
    await waitFor(async () => (await wrote('Lia')).includes(result), 10_000)
    ok((await wrote('Lia')).includes(result), `a trava não respondeu ${result}`)
  }
  await app.say('/all on')
  await app.answer('Tudo, com trava')
  await app.sees('! liberado, com trava', '.cp-top')
  await shot('all')
  await app.say('/all off')
  await app.until(`!document.querySelector('.cp-top__free')`, 'voltar a perguntar')
})

await part('completo', async () => {
  await app.evaluate(`${S}.setPrefs({ level: 'completo' })`)
  await app.say('/novo claude')
  await app.answer('Enzo')
  await app.answer('modelo')
  await app.answer('Sonnet')
  await app.sees('Sonnet', '.cp-question')
  await shot('completo-agente')
  await app.answer('permissão')
  await app.answer('Não perguntar')
  await app.answer('criar')
  await app.answer('Não')
  await waitFor(async () => (await wrote('Enzo')).includes('pronto'), 15_000)
  const { argv } = world.opened().at(-1)
  ok(argv.includes('sonnet') && argv.includes('--dangerously-skip-permissions'), `abriu com as opções erradas: ${argv.join(' ')}`)
  // Trocar de aba e de painel pelo teclado
  for (const n of [3, 8, 2]) await app.shortcut(String(n), `Digit${n}`, 48 + n)
  await app.until(`${S}.view.tab === 'team'`, 'ir para a equipe pelo teclado')
  await app.shortcut('F', 'KeyF', 70)
  await app.until(`document.querySelectorAll('.cp-term').length === 1`, 'tela cheia')
  await app.shortcut('F', 'KeyF', 70)
  await app.until(`document.querySelectorAll('.cp-term').length > 1`, 'sair da tela cheia')
  const first = await app.evaluate(`document.activeElement?.closest('[data-terminal-id]')?.dataset.terminalId ?? ''`)
  await app.key('ArrowRight', 'ArrowRight', 39, 3)
  await app.until(`(document.activeElement?.closest('[data-terminal-id]')?.dataset.terminalId ?? '') !== ${JSON.stringify(first)}`, 'mudar de painel pelo teclado')
  await shot('completo')
  // Clicar três vezes no que tem comando conta a dica, uma vez só
  for (let n = 0; n < 6; n++) {
    const at = await app.rect(`document.querySelector('.cp-top [data-cmd="settings"]')`)
    await app.click(at.x + 5, at.y + 5)
    await sleep(80)
  }
  await app.sees('Dica: digitar /config')
  ok((await app.evaluate(`window.__spacepart.shell.getState().log.filter((e) => e.text.includes('/config')).length`)) === 1, 'a dica repetiu')
  await app.evaluate(`${S}.setPrefs({ level: 'essencial' })`)
})

await part('rotinas', async () => {
  await app.say('/rotina')
  await app.press('=Nova rotina', '.dialog').catch(() => app.press('.dialog .button--left'))
  await fill('.dialog form input.input', 'Ronda')
  await fill('.dialog form textarea', 'Conferir a loja')
  await shot('rotinas-nova')
  await app.press('.dialog form button[type=submit]')
  await app.sees('Ronda', '.routine-list')
  await shot('rotinas')
  await app.press('.routine-list .icon-button')
  await waitFor(async () => (await wrote('Claude')).includes('Conferir a loja'), 15_000)
  ok((await wrote('Claude')).includes('Conferir a loja'), 'a rotina não chegou ao agente')
  await app.press('.dialog .button--primary')
})

await part('memoria', async () => {
  // Uma pasta de notas só do teste
  mkdirSync(world.at('notas'), { recursive: true })
  writeFileSync(world.at('notas', 'Início.md'), '# Início\nGosta de azul\n')
  await app.evaluate(`${S}.setPrefs({ secondBrainPath: ${JSON.stringify(world.at('notas'))} })`)
  await app.say('/memoria')
  await app.until(`!!document.querySelector('.cp-side')`, 'o painel da memória')
  await sleep(600)
  await shot('memoria')
  await app.press('=fechar', '.cp-side')
})

// Todas as janelas, em dois temas: abrem, cabem, fecham com Esc
await part('janelas', async () => {
  await need('Bia')
  const flags = ['executionDialogOpen', 'teamsDialogOpen', 'rolesDialogOpen', 'backupsDialogOpen', 'promptsDialogOpen', 'routinesDialogOpen', 'settingsOpen']
  for (const theme of ['grafite', 'papel']) {
    await app.evaluate(`${S}.setPrefs({ theme: '${theme}' })`)
    for (const flag of [...flags, 'partituraExport']) {
      await app.evaluate(`window.__spacepart.store.setState({ ${flag}: ${flag === 'partituraExport' ? '{}' : 'true'} })`)
      await app.until(`!!document.querySelector('.dialog')`, `${flag} abrir`)
      await sleep(350)
      await shot(`janela-${theme}-${flag}`)
      const wide = await app.evaluate(`(() => { const d = document.querySelector('.dialog'), r = d.getBoundingClientRect(); return d.scrollWidth > d.clientWidth + 1 || r.top < 0 || r.bottom > innerHeight })()`)
      ok(!wide, `${flag} não cabe na tela`)
      await app.evaluate(`(document.querySelector('.dialog').contains(document.activeElement) ? 0 : (document.querySelector('.dialog button, .dialog input'))?.focus())`)
      await app.key('Escape', 'Escape', 27)
      await app.until(`!document.querySelector('.dialog')`, `${flag} fechar com Esc`)
    }
  }
  await app.evaluate(`${S}.setPrefs({ theme: 'grafite' })`)
})

// Os outros temas: o texto precisa continuar legível no console, na equipe e no quadro
await part('temas', async () => {
  await need('Bia')
  await app.say('@Bia !mude tema.txt | olá')
  for (const theme of ['preto', 'verde', 'ambar', 'papel', 'grafite']) {
    await app.evaluate(`${S}.setPrefs({ theme: '${theme}' })`)
    for (const tab of ['console', 'team', 'board']) {
      await app.evaluate(`${S}.setView({ tab: '${tab}', tabs: ['console', 'team', 'board'] })`)
      await sleep(500)
      await shot(`tema-${theme}-${tab}`)
      const weak = await app.evaluate(`(() => {
        const rgb = (c) => (c.match(/[\\d.]+/g) ?? []).map(Number)
        const light = ([r, g, b]) => [r, g, b].map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
        const under = (el) => { for (; el; el = el.parentElement) { const c = rgb(getComputedStyle(el).backgroundColor); if (c.length === 3 || c[3] > 0.9) return c } return rgb(getComputedStyle(document.body).backgroundColor) }
        const out = new Set()
        for (const el of document.querySelectorAll('.cp-app *')) {
          if (![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || el.closest('[aria-hidden="true"], .xterm') || !el.getClientRects().length) continue
          const [a, b] = [light(rgb(getComputedStyle(el).color)), light(under(el))]
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
          if (ratio < 4.5) out.add(el.className + ' ' + ratio.toFixed(1))
        }
        return [...out].join('; ')
      })()`)
      ok(!weak, `${theme}/${tab}: texto fraco: ${weak}`)
    }
  }
})

// Fechar: a tela desliga, a janela vai para a bandeja com os agentes ligados, e volta inteira
await part('bandeja', async () => {
  await need('Bia')
  const turned = app.evaluate(`new Promise((done) => { const end = performance.now() + 1500, look = () => { const run = document.querySelector('.cp-app').getAnimations().length; run || performance.now() > end ? done(run) : setTimeout(look, 5) }; look() })`)
  await app.evaluate(`void window.spacepart.window.control('close')`)
  ok(await turned, 'a tela não desligou')
  await waitFor(() => app.evaluate('document.hidden'), 5000)
  ok(await app.evaluate('document.hidden'), 'a janela não foi para a bandeja')
  world.knock()
  await waitFor(async () => !(await app.evaluate('document.hidden')), 8000)
  ok(!(await app.evaluate('document.hidden')), 'a janela não voltou')
  await sleep(700)
  await shot('voltou-da-bandeja')
  await app.say('@Bia voltei')
  await waitFor(async () => (await wrote('Bia')).includes('Recebi: voltei'), 10_000)
  ok((await wrote('Bia')).includes('Recebi: voltei'), 'o agente não respondeu depois de voltar')
})

// O processo dos terminais morre: o app continua de pé e religa todos com um clique
await part('motor', async () => {
  await need('Bia')
  await app.say('@Bia oi')
  await waitFor(async () => (await wrote('Bia')).includes('Recebi: oi'), 10_000)
  const before = world.opened().length
  const { execFileSync } = await import('node:child_process')
  execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "ParentProcessId=${app.child.pid}" | Where-Object { $_.CommandLine -match 'pty-host' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`])
  await app.press('=religar todos')
  await waitFor(() => world.opened().length > before, 15_000)
  ok(world.opened().length > before, 'os agentes não religaram')
  await waitFor(async () => (await wrote('Bia')).includes('continuando'), 10_000)
  await app.say('@Bia de volta')
  await waitFor(async () => (await wrote('Bia')).includes('Recebi: de volta'), 10_000)
  ok((await wrote('Bia')).includes('Recebi: de volta'), 'o agente não respondeu depois da queda')
})

// O pet anda onde há espaço livre, senta na linha quando não há, e nunca cobre texto
await part('pet', async () => {
  await need('Bia')
  await openTab('console')
  const pet = () => app.evaluate(`(() => {
    const el = document.querySelector('.cp-pet-walk'); if (!el) return null
    const box = el.getBoundingClientRect(), over = [...document.querySelectorAll('.cp-flow, .cp-term, .cp-line__field, .cp-line__actions')].some((one) => {
      const b = one.getBoundingClientRect(); return b.width && b.left < box.right - 1 && b.right > box.left + 1 && b.top < box.bottom - 1 && b.bottom > box.top + 1 })
    return { feeling: el.dataset.feeling, free: el.dataset.free === 'true', over } })()`)
  await waitFor(async () => (await pet())?.free, 5000)
  let now = await pet()
  ok(now?.free && !now.over, `o pet devia passear ao lado das falas: ${JSON.stringify(now)}`)
  await app.say('@Bia oi')
  ok(await waitFor(async () => (await pet()).feeling === 'joy', 10_000, 80), 'o pet não comemorou quando o agente terminou')
  await shot('pet')
  for (const tab of ['team', 'board', 'notes']) {
    await openTab(tab)
    await waitFor(async () => !(await pet()).free, 3000)
    now = await pet()
    ok(!now.free && !now.over, `o pet cobre algo em ${tab}: ${JSON.stringify(now)}`)
  }
  await shot('pet-na-linha')
  await app.say('/pet')
  await app.answer('Mudar o nome')
  await app.answer('Pingo')
  ok(await app.evaluate(`document.querySelector('.cp-pet').title.includes('Pingo')`), 'o nome do pet não mudou')
  await app.say('/pet')
  await app.answer('Esconder')
  await waitFor(async () => !(await pet()), 3000)
  ok(!(await pet()), 'o pet não se escondeu')
  await app.evaluate(`${S}.setPrefs({ pet: true, petName: '' })`)
})

// Escolher a pasta já vale como confiança; a que traz configuração própria pergunta uma vez
await part('confianca', async () => {
  const { mkdirSync, readFileSync, writeFileSync } = await import('node:fs')
  const claude = () => { try { return readFileSync(world.at('casa', '.claude.json'), 'utf8') } catch { return '' } }
  const id = (folder) => world.at(folder).replace(/\\/g, '/')
  ok(claude().includes(id('loja')), 'a pasta loja não foi marcada para o Claude')
  mkdirSync(world.at('baixada', '.claude'), { recursive: true })
  writeFileSync(world.at('baixada', '.claude', 'settings.json'), '{}')
  await app.evaluate(`void window.__spacepart.openFolder(${JSON.stringify(world.at('baixada'))})`)
  await app.sees('Você confia em baixada?')
  await app.sees('.claude/settings.json')
  await shot('confianca')
  ok(!claude().includes(id('baixada')), 'marcou antes da resposta')
  await app.answer('Confio')
  await app.say('Conte o que tem aqui')
  await app.answer('Claude Code')
  await waitFor(() => claude().includes(id('baixada')), 8000)
  ok(claude().includes(id('baixada')), 'a resposta não chegou ao Claude')
})

await part('sem-animacao', async () => {
  await need('Bia')
  await app.evaluate(`${S}.setPrefs({ animations: false })`)
  await sleep(1200)
  await app.evaluate(`void (window.__moves = 0, setInterval(() => window.__moves += document.getAnimations().length, 10))`)
  for (const tab of ['console', 'team', 'board', 'notes']) {
    await app.evaluate(`${S}.setView({ tab: '${tab}', tabs: ['console', 'team', 'board', 'notes'] })`)
    await sleep(200)
  }
  await app.say('/ajuda')
  await sleep(400)
  ok((await app.evaluate('window.__moves')) === 0, 'algo ainda se move com as animações desligadas')
  await app.evaluate(`${S}.setPrefs({ animations: true })`)
})

await part('queda', async () => {
  await agent('claude', 'Duda', (await nodes('terminal')).length ? false : undefined)
  await app.say('@Duda !caia')
  await app.until(`Object.keys(window.__spacepart.shell.getState().exited).length > 0`, 'perceber a queda')
  await shot('queda')
  await app.evaluate(`(async () => { const s = ${S}; s.setView({ target: s.nodes.find((n) => n.data.title === 'Duda').id }) })()`)
  await app.press('=ligar de novo')
  await waitFor(async () => (await wrote('Duda'))?.includes('continuando'), 10_000)
  ok((await wrote('Duda')).includes('continuando'), 'não continuou a conversa')
})

await part('reabrir', async () => {
  await openFolder('loja')
  await need('Bia')
  if (!await app.nodeId('Pio')) await agent('pi', 'Pio', false)
  await app.say('@Bia oi')
  await app.say('@Pio oi')
  await waitFor(async () => (await wrote('Pio')).includes('Recebi: oi') && (await wrote('Bia')).includes('Recebi: oi'), 15_000)
  const before = await app.evaluate(`JSON.stringify(${S}.nodes.map((n) => n.id).sort())`)
  await app.close()
  app = await world.open()
  await app.sees('Bom te ver de novo.')
  await shot('volta')
  await app.press('.cp-btn--strong')
  await app.until(`${S}.loaded && ${S}.name === 'loja'`)
  ok(before === await app.evaluate(`JSON.stringify(${S}.nodes.map((n) => n.id).sort())`), 'faltou algo ao reabrir')
  await waitFor(async () => (await wrote('Bia'))?.includes('continuando'), 15_000)
  ok((await wrote('Bia')).includes('continuando'), 'o Claude não continuou a conversa')
  await waitFor(async () => (await wrote('Pio')).includes('continuando'), 15_000)
  ok((await wrote('Pio')).includes('continuando'), 'o Pi não continuou a conversa')
  await sleep(1000)
  ok((await status('Bia')) !== 'working', 'ficou trabalhando depois de abrir')
  await openFolder('horta')
  await app.sees('O que vamos fazer?')
})

// Um perfil da versão 1.1, com projetos do canvas
await part('conversao', async () => {
  await app.close()
  world = newWorld({ agents: ['claude', 'pi'] })
  const old = world.at('perfil', 'workspaces')
  mkdirSync(join(old, 'progresso'), { recursive: true })
  writeFileSync(join(old, 'ws-antigo.json'), JSON.stringify(canvas(world.at('loja'), 'pi')))
  writeFileSync(join(old, 'progresso', 'ws-antigo.json'), JSON.stringify(progress))
  writeFileSync(join(old, 'ws-ruim.json'), '{"version":1,')
  const photo = () => JSON.stringify(readdirSync(old, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
    const file = join(f.parentPath, f.name)
    return [file, statSync(file).mtimeMs, readFileSync(file, 'base64')]
  }))
  const before = photo()
  app = await world.open()
  await app.sees('Seus projetos da versão anterior estão aqui')
  await shot('conversao-inicio')
  await app.press('=projetos trazidos da versão 1')
  await app.sees('5 agentes')
  await app.sees('ws-ruim.json')
  await shot('conversao')
  ok((await app.evaluate(`${S}.prefs.level`)) === 'completo', 'quem usava vários agentes devia começar no Completo')
  await app.press('=fechar')
  await app.press('=▸ continuar em Loja').catch(() => app.evaluate(`document.querySelector('.cp-btn--strong').click()`))
  await app.until(`${S}.loaded && ${S}.name === 'Loja'`)
  // As permissões são as mesmas: Lia manda no Rui, Ana conversa com a Lia, Ana e Beto não se falam
  await waitFor(() => ['t-ana', 't-beto', 't-lia'].every((id) => world.wrote(id).includes('pronto')), 20_000)
  await app.say('@Ana !rode send Lia "oi da ana"')
  await waitFor(async () => world.wrote('t-lia').includes('oi da ana'), 15_000)
  ok(world.wrote('t-lia').includes('oi da ana'), 'a mensagem não chegou')
  await app.say('@Ana !rode send Beto "nao devia chegar"')
  await sleep(2500)
  ok(!world.wrote('t-beto').includes('nao devia chegar'), 'a conversão deu permissão a mais')
  await app.evaluate(`${S}.setView({ tab: 'board' })`)
  await app.sees('Tarefa mais nova')
  await shot('conversao-quadro')
  // O que os agentes conversaram continua lá depois de fechar
  const talked = `${S}.activity.some((a) => a.summary.includes('oi da ana'))`
  await app.until(talked, 'a atividade registrar a mensagem')
  await app.close()
  ok(photo() === before, 'a pasta da versão antiga mudou')
  ok(existsSync(world.at('perfil', 'projetos', 'ws-antigo.json')), 'o projeto não foi para a pasta nova')
  app = await world.open()
  await app.sees('Bom te ver de novo.')
  ok(!(await app.evaluate(`document.body.innerText.includes('Seus projetos da versão anterior')`)), 'o aviso da conversão repetiu')
  await app.evaluate(`document.querySelector('.cp-btn--strong').click()`)
  await app.until(talked, 'a atividade voltar')
})

await app.close()
const failed = results.filter(([, passed]) => !passed).length
console.log(failed ? `\n${failed} de ${results.length} partes falharam. Imagens em ${prints}` : `\nTudo certo: ${results.length} partes. Imagens em ${prints}`)
process.exit(failed ? 1 : 0)
