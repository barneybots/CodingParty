import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AgentLink } from '../../src/main/agent-link'
import { Changes } from '../../src/main/changes'
import { SendQueue } from '../../src/main/queue'
import { Snapshots } from '../../src/main/snapshots'
import { Talks } from '../../src/main/talks'
import { readTextFile, writeTextFile } from '../../src/main/workshop'
import { attachmentsIn } from '../../src/renderer/src/shell/attachments'
import { paint } from '../../src/renderer/src/shell/paint'
import { hunksOf, screenOptions } from '../../src/renderer/src/shell/reading'

const root = mkdtempSync(join(tmpdir(), 'codingparty-trabalho-'))
test.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=Teste', '-c', 'user.email=teste@exemplo.test', ...args], { encoding: 'utf8' }).trim()
const folder = (name, files = {}, repo = false) => {
  const dir = join(root, name)
  mkdirSync(dir)
  for (const [file, text] of Object.entries(files)) put(dir, file, text)
  if (repo) {
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'user.name', 'Teste')
    git(dir, 'config', 'user.email', 'teste@exemplo.test')
    git(dir, 'config', 'core.autocrlf', 'false')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'inicio')
  }
  return dir
}
const put = (dir, file, text) => {
  mkdirSync(join(dir, file, '..'), { recursive: true })
  writeFileSync(join(dir, file), text)
}
const read = (dir, file) => readFileSync(join(dir, file), 'utf8')

for (const repo of [false, true]) test(`voltar no tempo ${repo ? 'num projeto com Git' : 'numa pasta sem Git'}: tudo volta, e a volta tem volta`, async () => {
  const dir = folder(`volta-${repo}`, { 'a.txt': 'um\r\n', 'ação com espaço.txt': 'dois\n', 'sub/c.bin': Buffer.from([0, 1, 2, 255]), 'some.txt': 'fica\n' }, repo)
  const status = repo && git(dir, 'status', '--porcelain')
  const shots = new Snapshots(join(root, `fotos-${repo}`))
  const shot = await shots.take('agente', dir, 'troque tudo')
  assert.ok(shot)
  put(dir, 'a.txt', 'mudou\n')
  put(dir, 'ação com espaço.txt', 'mudou\n')
  put(dir, 'sub/c.bin', Buffer.from([9]))
  put(dir, 'novo/fundo.txt', 'novo\n')
  put(dir, '.env', 'SEGREDO=1\n')
  put(dir, 'node_modules/x/index.js', '1')
  rmSync(join(dir, 'some.txt'))
  // Um projeto com Git próprio dentro da pasta não é apagado
  mkdirSync(join(dir, 'outro'))
  put(dir, 'outro/x.txt', 'x\n')
  git(join(dir, 'outro'), 'init', '-q')
  git(join(dir, 'outro'), 'add', '-A')
  git(join(dir, 'outro'), 'commit', '-q', '-m', 'x')
  const { files, others } = await shots.preview(shot.id, () => ['Bia'])
  assert.deepEqual(others, ['Bia'])
  assert.deepEqual(files.map(({ path, state }) => [path, state]).filter(([path]) => path !== 'outro').sort(), [['a.txt', 'changed'], ['ação com espaço.txt', 'changed'], ['novo/fundo.txt', 'removed'], ['some.txt', 'added'], ['sub/c.bin', 'changed']].sort())
  const undo = await shots.restore(shot.id, 'agente')
  assert.equal(read(dir, 'a.txt'), 'um\r\n')
  assert.equal(read(dir, 'ação com espaço.txt'), 'dois\n')
  assert.deepEqual([...readFileSync(join(dir, 'sub/c.bin'))], [0, 1, 2, 255])
  assert.equal(read(dir, 'some.txt'), 'fica\n')
  assert.equal(existsSync(join(dir, 'novo/fundo.txt')), false)
  assert.equal(read(dir, '.env'), 'SEGREDO=1\n')
  assert.ok(existsSync(join(dir, 'node_modules/x/index.js')) && existsSync(join(dir, 'outro/x.txt')))
  await shots.restore(undo.id, 'agente')
  assert.equal(read(dir, 'a.txt'), 'mudou\n')
  assert.equal(read(dir, 'novo/fundo.txt'), 'novo\n')
  assert.equal(existsSync(join(dir, 'some.txt')), false)
  // O Git do projeto nunca é tocado
  if (repo) {
    assert.equal(git(dir, 'log', '--oneline').split('\n').length, 1)
    assert.equal(git(dir, 'diff', '--cached', '--name-only'), '')
    assert.equal(status, '')
  } else assert.equal(existsSync(join(dir, '.git')), false)
  // Lembradas quando o app abre de novo
  assert.equal(new Snapshots(join(root, `fotos-${repo}`)).list('agente')[0].text, 'troque tudo')
})

test('mudanças: lista, descarta só o escolhido, um trecho só, e salva só o marcado', async () => {
  const long = Array.from({ length: 40 }, (_, n) => `linha ${n + 1}`)
  const dir = folder('mudancas', { 'longo.txt': long.join('\n') + '\n', '[id].txt': 'id\n', 'i.txt': 'i\n', 'fica.txt': 'antes\n' }, true)
  const changes = new Changes(new Snapshots(join(root, 'fotos-mudancas')))
  put(dir, 'longo.txt', long.with(1, 'topo').with(37, 'fundo').join('\n') + '\n')
  for (const name of ['[id].txt', 'i.txt', 'fica.txt', 'novo.txt']) put(dir, name, 'depois\n')
  const work = { kind: 'work' }
  const state = await changes.state(dir, work)
  assert.equal(state.branch, 'main')
  assert.deepEqual(state.files.map((file) => file.path).sort(), ['[id].txt', 'fica.txt', 'i.txt', 'longo.txt', 'novo.txt'])
  assert.match(await changes.diff(dir, work, 'novo.txt'), /^\+depois$/m)
  const hunks = hunksOf(await changes.diff(dir, work, 'longo.txt'))
  assert.equal(hunks.length, 2)
  assert.equal(hunks[1].lines.find((line) => line.sign === '+').at, 38)
  await changes.discardHunk(dir, hunks[1].patch)
  assert.match(read(dir, 'longo.txt'), /topo[\s\S]*linha 38/)
  assert.doesNotMatch(read(dir, 'longo.txt'), /fundo/)
  await changes.discard(dir, ['[id].txt', 'novo.txt'])
  assert.equal(read(dir, '[id].txt'), 'id\n')
  assert.equal(read(dir, 'i.txt'), 'depois\n')
  assert.deepEqual(globalThis.cpTrash, [join(dir, 'novo.txt')])
  git(dir, 'add', 'i.txt')
  await changes.commit(dir, 'só um', ['fica.txt'])
  assert.equal(git(dir, 'show', '--name-only', '--format=%s', 'HEAD'), 'só um\n\nfica.txt')
  assert.deepEqual((await changes.state(dir, work)).files.map((file) => file.path), ['i.txt', 'longo.txt'])
  put(dir, '.env', 'A=1')
  put(dir, '.env.example', 'A=')
  put(dir, 'chave.txt', `token ghp_${'a'.repeat(36)}`)
  assert.deepEqual(await changes.risky(dir, ['.env', '.env.example', 'chave.txt', 'i.txt']), ['.env', 'chave.txt'])
  await changes.newBranch(dir, 'Botão novo!')
  assert.equal((await changes.state(dir, work)).branch, 'Botao-novo')
})

test('fila: um por vez, na ordem, só com o agente livre; o que sobrou espera a pessoa', async () => {
  const file = join(root, 'fila.json')
  const sent = []
  let free = false
  const deps = { free: () => free, submit: async (id, text) => void sent.push([id, text]), changed: () => undefined }
  const queue = new SendQueue(file, deps)
  queue.add('a', { id: '1', text: 'um', full: 'um inteiro' })
  queue.add('a', { id: '2', text: 'dois' })
  await sleep(900)
  assert.deepEqual(sent, [])
  free = true
  await sleep(900)
  // Livre por um instante, antes de mostrar que começou: não manda os dois
  assert.deepEqual(sent, [['a', 'um inteiro']])
  queue.started('a')
  await sleep(900)
  assert.deepEqual(sent, [['a', 'um inteiro'], ['a', 'dois']])
  // O limite de uso acabou: o que estava na fila espera a pessoa
  queue.add('c', { id: '4', text: 'espere' })
  queue.hold('c')
  await sleep(900)
  assert.equal(sent.length, 2)
  free = false
  queue.add('b', { id: '3', text: 'sobrou' })
  queue.stop()
  free = true
  const again = new SendQueue(file, deps)
  await sleep(900)
  assert.equal(sent.length, 2)
  assert.equal(again.all().b[0].held, true)
  again.stop()
})

test('permissões: só entra com o código, a resposta chega no formato do agente e nada é aprovado sozinho', async () => {
  let asks = []
  const waiting = []
  const live = []
  const link = new AgentLink({ tokenFor: (id) => `codigo-${id}`, live: (id, text) => live.push(text), asksChanged: (now) => (asks = now), waiting: (id, on) => waiting.push(on) })
  await link.start()
  const post = (body, token = 'codigo-a', signal) => fetch(link.urlFor('a'), { method: 'POST', headers: { 'x-spacepart-token': token }, body: JSON.stringify(body), signal })
  const bash = { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm test' }, permission_suggestions: [{ type: 'addRules', behavior: 'allow', destination: 'localSettings', rules: [{ toolName: 'Bash', ruleContent: 'npm test' }] }, { type: 'setMode', mode: 'bypassPermissions', destination: 'session' }] }
  const arrived = async () => {
    while (!asks.length) await sleep(10)
    return asks[0]
  }
  assert.equal((await post(bash, 'errado')).status, 403)
  const decision = async (body, answer) => {
    const reply = post(body)
    link.answer((await arrived()).id, answer)
    return (await (await reply).json()).hookSpecificOutput.decision
  }
  assert.deepEqual(await decision(bash, { allow: true }), { behavior: 'allow' })
  // "Sempre" nunca desliga todas as perguntas
  assert.deepEqual(await decision(bash, { allow: true, always: true }), { behavior: 'allow', updatedPermissions: [bash.permission_suggestions[0]] })
  assert.deepEqual(await decision(bash, { allow: false, reason: 'agora não' }), { behavior: 'deny', message: 'agora não' })
  const question = { hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'Cor?', header: 'Cor', options: [{ label: 'Azul' }] }] } }
  assert.deepEqual((await decision(question, { allow: true, answers: { 'Cor?': ['Azul'] } })).updatedInput.answers, { 'Cor?': 'Azul' })
  assert.deepEqual(waiting.slice(-2), [true, false])
  // Respondida no terminal: o cartão sai, e o app não diz nada
  const gone = new AbortController()
  const cut = post(bash, 'codigo-a', gone.signal).catch(() => 'cortou')
  await arrived()
  gone.abort()
  assert.equal(await cut, 'cortou')
  for (let n = 0; asks.length && n < 100; n++) await sleep(10)
  assert.equal(asks.length, 0)
  for (const [index, delta] of ['Olá', ', mundo'].entries()) await post({ hook_event_name: 'MessageDisplay', message_id: 'm', index, delta })
  await sleep(150)
  assert.equal(live.at(-1), 'Olá, mundo')
  // O app fechou com um pedido aberto: resposta vazia, e o agente segue perguntando sozinho
  const last = post(bash)
  await arrived()
  link.stop()
  assert.deepEqual(await (await last).json(), {})
})

test('conversas: nome pelo primeiro pedido e busca sem acento', async () => {
  const file = join(root, 'conversa.jsonl')
  const line = (type, content) => JSON.stringify({ type, timestamp: '2026-12-30T12:00:00.000Z', message: { role: type, content } })
  writeFileSync(file, [line('user', 'Conserte o botão\nde sair'), line('assistant', [{ type: 'text', text: 'A função estava quebrada.' }])].join('\n') + '\n')
  const node = { id: 't', type: 'terminal', data: { kind: 'claude', title: 'Bia', cwd: root } }
  const talks = new Talks({ list: () => [{ id: 'p', name: 'Loja', modified: 1 }], read: () => ({ nodes: [node], settings: {} }), source: () => ({ kind: 'claude', file }) })
  assert.equal(talks.list()[0].talks[0].topic, 'Conserte o botão de sair')
  assert.equal(talks.list()[0].folder, root)
  assert.equal((await talks.search('funcao estava'))[0].id, 't')
  assert.deepEqual(await talks.search('nada disso'), [])
})

test('editor: não passa por cima do que mudou no disco', async () => {
  const path = join(root, 'texto.txt')
  writeFileSync(path, 'um')
  const opened = await readTextFile(path)
  assert.ok(await writeTextFile(path, 'dois', opened.stamp))
  await sleep(20)
  writeFileSync(path, 'do agente')
  assert.equal(await writeTextFile(path, 'três', opened.stamp), null)
  assert.equal(readFileSync(path, 'utf8'), 'do agente')
})

test('leituras: opções na tela do agente e imagens no pedido', () => {
  assert.deepEqual(screenOptions('1. antiga\n2. outra\n\nRodar?\n│ › 1. Yes, proceed (y) │\n│   2. No │').map(({ key, label, marked }) => [key, label, marked]), [['1', 'Yes, proceed (y)', true], ['2', 'No', false]])
  // Uma lista no texto da resposta não vira botão
  assert.deepEqual(screenOptions('1. abra\n2. feche'), [])
  // As cores nunca mudam o texto
  const plain = (html) => html.replace(/<[^>]+>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
  for (const [text, path] of [["const a = 'x<b>' // http://x.y & fim\n`aberta ${1}\n", 'a.ts'], ['# nota\nif x == "a": return 1.5\n', 'a.py'], ['<!-- a --><p class="b">é</p>', 'a.html'], ['a { color: #fff } /* sem fim', 'a.css'], ['solto', 'LEIA']]) assert.equal(plain(paint(text, path)), text)
  assert.match(paint('return "https://a.b/c" // fim', 'a.js'), /tone="word">return<.*tone="text">"https:\/\/a\.b\/c"<.*tone="note">\/\/ fim</)
  assert.deepEqual(attachmentsIn('[imagem: C:\\a b\\x.png] veja isto'), { words: 'veja isto', images: ['C:\\a b\\x.png'] })
})
