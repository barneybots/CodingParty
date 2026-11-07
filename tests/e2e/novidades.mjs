// Verificação das novidades (estado exato, Brain que lidera, tela inicial, andares, bypass, novos
// agentes, skills, janela de instalação e celular). Abre o app num perfil separado, como o
// verificar.mjs, e não chama nenhum agente de IA: "pi" e "kilo" aqui são de mentira (só gravam o que
// recebem). O Claude Code de verdade só é aberto, para conferir os ganchos que ele recebe.
//
//   npm run build && node tests/e2e/novidades.mjs [--manter]
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, sleep, waitFor } from './app.mjs'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const keep = process.argv.includes('--manter')
const ROOT = join(tmpdir(), 'spacepart-novidades')
const P = (...p) => join(ROOT, ...p)
rmSync(ROOT, { recursive: true, force: true })
for (const d of ['perfil/workspaces', 'perfil/sinais', 'proj/.claude/skills/revisar', 'repo', 'fakebin', 'prints']) mkdirSync(P(d), { recursive: true })
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '')
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim()

// Repositório com .env ignorado, configuração do CodingParty e um teste que passa
writeFileSync(P('repo', '.gitignore'), '.env\n')
writeFileSync(P('repo', 'LEIA.md'), 'ok\n')
writeFileSync(P('repo', '.codingparty.json'), JSON.stringify({ teste: 'findstr ok LEIA.md' }))
git(P('repo'), 'init', '-q', '-b', 'main')
git(P('repo'), 'add', '-A')
git(P('repo'), 'commit', '-q', '-m', 'inicio')
writeFileSync(P('repo', '.env'), 'TOKEN=segredo\n')

// Skill do Claude Code no projeto (para o "/" do Composer)
writeFileSync(P('proj', '.claude', 'skills', 'revisar', 'SKILL.md'), '---\nname: revisar\ndescription: Revisa o diff atual\n---\nPasso a passo')

// Agentes de mentira: gravam os argumentos e o que recebem, e mostram uma tela simples
writeFileSync(
  P('fakebin', 'fake-agent.js'),
  `const fs = require('fs'), path = require('path'); const [name, ...args] = process.argv.slice(2)
fs.appendFileSync(path.join(__dirname, name + '-args.txt'), JSON.stringify(args) + '\\n')
process.stdout.write(name + ' falso pronto\\r\\n> '); process.stdin.setEncoding('utf8')
process.stdin.on('data', d => { fs.appendFileSync(path.join(__dirname, name + '-input.txt'), d); process.stdout.write('[recebido]\\r\\n> ') })`
)
for (const n of ['pi', 'kilo']) writeFileSync(P('fakebin', `${n}.cmd`), `@node "%~dp0fake-agent.js" ${n} %*\r\n`)

// Cliente MCP mínimo: lista as ferramentas
writeFileSync(
  P('mcp-client.js'),
  `const { spawn } = require('child_process'), fs = require('fs'), path = require('path')
const child = spawn(process.env.SPACEPART_EXE, [path.join(path.dirname(process.env.SPACEPART_CLI), 'spacepart-mcp.cjs')],
  { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'inherit'] })
let out = ''; child.stdout.on('data', d => (out += d))
const send = m => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })
send({ id: 2, method: 'tools/list' })
setTimeout(() => { child.kill(); fs.writeFileSync(path.join(__dirname, 'mcp.txt'), out) }, 3000)`
)

const term = (id, title, x, y, data = {}) => ({
  id, type: 'terminal', position: { x, y }, width: 620, height: 340, data: { title, kind: 'shell', cwd: P('proj'), ...data }
})
const workspace = (file, name, nodes, edges = []) =>
  writeFileSync(P('perfil', 'workspaces', `${file}.json`), JSON.stringify({ version: 1, name, viewport: { x: 30, y: 30, zoom: 0.6 }, nodes, edges, settings: {} }))
workspace('default', 'Principal', [term('t-lider', 'Lider', 0, 0, { cwd: P('repo') }), term('t-a', 'A', 700, 0), term('t-b', 'B', 700, 420)], [
  { id: 'e1', source: 't-a', target: 't-b', sourceHandle: 'b', targetHandle: 't' }
])
workspace('ws-outro', 'Outro', [term('t-o', 'O', 0, 0)])
writeFileSync(
  P('perfil', 'settings.json'),
  JSON.stringify({
    currentWorkspace: 'default',
    window: { x: 60, y: 40, width: 1500, height: 950, maximized: false },
    prefs: { onboardingDone: true, comfyAutoStart: false, comfyPath: P('sem-comfyui') }
  })
)

const results = []
async function check(name, fn) {
  try {
    const r = await fn()
    const ok = typeof r === 'object' && r !== null ? r.ok : Boolean(r)
    results.push({ ok, name, detail: typeof r === 'object' && r !== null ? r.detail ?? '' : '' })
  } catch (err) {
    results.push({ ok: false, name, detail: String(err.message ?? err).slice(0, 200) })
  }
  const last = results[results.length - 1]
  console.log(`${last.ok ? 'OK    ' : 'FALHOU'} ${name}${last.detail ? ` — ${last.detail}` : ''}`)
}

const app = await launch({
  appDir,
  profileDir: P('perfil'),
  env: { Path: `${P('fakebin')};${process.env.Path ?? process.env.PATH}`, SPACEPART_UPDATE_URL: 'http://127.0.0.1:9/', SPACEPART_UPDATE_ANSWER: 'depois' },
  stderrFile: P('stderr.txt')
})
const store = (expr) => app.evaluate(`(() => { const s = window.__spacepart.store.getState(); return ${expr} })()`)
const shot = (name) => app.screenshot(P('prints', `${name}.png`))
const running = () => app.evaluate('window.spacepart.workspace.running()')
const signal = (id, text) => writeFileSync(P('perfil', 'sinais', `${id}.state`), text)
const label = (title) => app.evaluate(`${app.nodeSel(title)}?.querySelector('.node-tag__state')?.textContent`)

try {
  await waitFor(() => app.evaluate('!!window.__spacepart?.store'), 30_000)
  await sleep(2000)

  // ---------- Tela inicial ----------
  await check('abre no Início sem carregar workspace nem ligar terminal', async () => {
    const st = await store('({ id: s.workspaceId, loaded: s.loaded, dash: s.dashboardOpen })')
    const visible = await app.evaluate(`!!document.querySelector('.dashboard')`)
    const procs = await running()
    await shot('inicio')
    return { ok: st.id === '' && !st.loaded && st.dash && visible && Object.keys(procs).length === 0, detail: JSON.stringify({ ...st, visible, procs }) }
  })
  await check('clicar no workspace no Início abre ele e liga os terminais', async () => {
    await app.evaluate(`[...document.querySelectorAll('.dashboard__ws')].find(r => r.textContent.includes('Principal')).click()`)
    await waitFor(() => store(`s.workspaceId === 'default' && s.nodes.length === 3`), 8000)
    const procs = await waitFor(async () => ((await running()).default >= 3 ? await running() : null), 15_000)
    return { ok: Boolean(procs), detail: JSON.stringify(procs) }
  })
  await app.waitText('Lider', 'PS ', 20_000)
  await app.waitText('B', 'PS ', 20_000)

  // ---------- Mensagem espera o rascunho ----------
  await check('mensagem de outro agente espera você terminar de digitar', async () => {
    await app.focusTerm('B')
    await app.type('echo rascunho-meu')
    await sleep(300)
    await app.typeIn('A', 'spacepart send B "echo msg-do-a"')
    await sleep(4500)
    const during = (await app.text('B')) ?? ''
    const early = during.includes('msg-do-a')
    await app.focusTerm('B')
    await app.enter()
    const arrived = await app.waitText('B', 'msg-do-a', 12_000)
    const after = (await app.text('B')) ?? ''
    return { ok: !early && Boolean(arrived) && !after.includes('rascunho-meuecho'), detail: `chegou antes: ${early}; chegou depois: ${Boolean(arrived)}` }
  })
  await check('etiqueta do mapa afastado guarda a última mensagem do agente', async () => {
    // A mensagem entra na lista logo depois do Enter (que vai 150 ms depois do texto)
    const tag = await waitFor(() => app.evaluate(`document.querySelector('.react-flow__node[data-id="t-b"] .node-tag__last')?.textContent`), 5000)
    if (!tag) {
      const debug = await app.evaluate(`JSON.stringify({ activity: window.__spacepart.store.getState().activity.slice(0, 3).map(a => [a.from, a.to, a.summary]), tag: document.querySelector('.react-flow__node[data-id="t-b"] .node-tag')?.outerHTML?.slice(0, 300) })`)
      return { ok: false, detail: debug }
    }
    return { ok: (tag ?? '').includes('msg-do-a'), detail: tag ?? '(sem etiqueta)' }
  })

  // ---------- Estado exato ----------
  await check('aviso do agente: "esperando você", depois "terminou", e o título da janela conta', async () => {
    await app.focusTerm('A')
    signal('t-b', `waiting ${Date.now()}`)
    const waiting = await waitFor(async () => (await store(`s.stopReason['t-b']`)) === 'waiting', 5000)
    const l1 = await label('B')
    const title1 = await app.evaluate('document.title')
    signal('t-b', `finished ${Date.now()}`)
    const done = await waitFor(async () => (await store(`s.stopReason['t-b']`)) === 'done', 5000)
    const l2 = await label('B')
    return { ok: Boolean(waiting) && l1 === 'Esperando você' && Boolean(done) && l2 === 'Terminou' && /^\(\d+\) CodingParty/.test(title1), detail: `${l1} → ${l2}; título "${title1}"` }
  })

  // ---------- Brain que lidera ----------
  await check('spacepart agente novo cria o agente ligado ao líder, com a tarefa', async () => {
    await app.typeIn('Lider', 'spacepart agente novo pi "tarefa-teste-123" --nome Ajudante')
    const id = await waitFor(() => store(`s.nodes.find(n => n.data.title === 'Ajudante' && n.data.kind === 'pi')?.id`), 10_000)
    const link = id && (await store(`s.edges.some(e => e.source === 't-lider' && e.target === '${id}' && e.data?.kind === 'comanda')`))
    const typed = await waitFor(() => read(P('fakebin', 'pi-input.txt')).includes('tarefa-teste-123'), 20_000)
    const briefed = read(P('fakebin', 'pi-input.txt')).includes('CodingParty')
    return { ok: Boolean(id) && Boolean(link) && Boolean(typed), detail: `nó ${Boolean(id)}, ligação de comando ${Boolean(link)}, tarefa digitada ${Boolean(typed)}, com instruções ${briefed}` }
  })
  await check('spacepart ler e esperar mostram a tela do agente', async () => {
    await app.typeIn('Lider', 'spacepart ler Ajudante')
    const readOk = await app.waitText('Lider', 'pi falso pronto', 10_000)
    await app.typeIn('Lider', 'spacepart esperar Ajudante --max 30')
    const waited = await waitFor(async () => /Ajudante (terminou|está parado)/.test((await app.text('Lider')) ?? ''), 40_000)
    return { ok: Boolean(readOk) && Boolean(waited), detail: `ler ${Boolean(readOk)}, esperar ${Boolean(waited)}` }
  })
  await check('spacepart parar encerra o agente criado', async () => {
    const id = await store(`s.nodes.find(n => n.data.title === 'Ajudante')?.id`)
    await app.typeIn('Lider', 'spacepart parar Ajudante')
    const gone = await app.waitText('Lider', 'foi parado', 10_000)
    const state = await waitFor(async () => ((await label('Ajudante')) === 'Encerrado' ? 'Encerrado' : null), 8000)
    return { ok: Boolean(gone) && state === 'Encerrado', detail: `${id}: ${state ?? (await label('Ajudante'))}` }
  })
  await check('MCP tem as ferramentas novas do líder', async () => {
    await app.typeIn('A', `node "${P('mcp-client.js')}"`)
    const out = await waitFor(() => read(P('mcp.txt')), 15_000)
    const names = ['spacepart_start_agent', 'spacepart_wait_agent', 'spacepart_read_agent', 'spacepart_stop_agent']
    const missing = names.filter((n) => !(out ?? '').includes(n))
    return { ok: Boolean(out) && missing.length === 0, detail: missing.length ? `faltam ${missing.join(', ')}` : '4 ferramentas' }
  })

  // ---------- Bypass, novos agentes e aviso de nuvem ----------
  await check('modo bypass passa o flag do agente e marca o cabeçalho', async () => {
    await store(`s.addTerminal({ title: 'Bypassado', kind: 'pi', cwd: ${JSON.stringify(P('proj'))}, bypass: true, center: { x: 0, y: 900 } })`)
    const args = await waitFor(() => read(P('fakebin', 'pi-args.txt')).split('\n').filter(Boolean).find((l) => l.includes('--approve')), 15_000)
    const chip = await waitFor(() => app.evaluate(`!!${app.nodeSel('Bypassado')}?.querySelector('.host-chip--bypass')`), 5000)
    return { ok: Boolean(args) && Boolean(chip), detail: `args ${args ?? '(sem --approve)'}; chip ${Boolean(chip)}` }
  })
  await check('Novo agente lista os 6 agentes novos, a opção bypass e o aviso de OneDrive', async () => {
    await store('s.openNewAgentDialog()')
    await sleep(500)
    const textNow = await app.evaluate(`document.querySelector('.dialog')?.innerText ?? ''`)
    const kinds = ['Kilo', 'Qwen Code', 'Kimi Code', 'Pi', 'Grok Build', 'Antigravity'].filter((k) => !textNow.includes(k))
    await app.evaluate(`[...document.querySelectorAll('.kind-option')].find(b => b.textContent.includes('Claude Code')).click()`)
    await sleep(200)
    const bypass = await app.evaluate(`(document.querySelector('.dialog')?.innerText ?? '').includes('Sem pedir permissão')`)
    await app.evaluate(`(() => { const i = [...document.querySelectorAll('.dialog input.input')].find(x => x.placeholder.includes('Pasta')); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'C:\\\\Users\\\\x\\\\OneDrive\\\\Desktop\\\\proj'); i.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await sleep(300)
    const warn = await app.evaluate(`document.querySelector('.dialog .field__hint--warn')?.textContent ?? ''`)
    await shot('novo-agente')
    await store('s.closeNewAgentDialog()')
    return { ok: kinds.length === 0 && bypass && warn.includes('OneDrive'), detail: `faltam [${kinds}]; bypass ${bypass}; aviso "${warn.slice(0, 40)}"` }
  })

  // ---------- Skills ----------
  await check('"/" no Composer lista a skill do Claude Code e entra como "leia o arquivo" no Pi', async () => {
    const list = await app.evaluate(`window.spacepart.app.skills('pi', ${JSON.stringify(P('proj'))})`)
    const id = await store(`s.nodes.find(n => n.data.title === 'Bypassado').id`)
    await store(`s.openComposer('${id}')`)
    await sleep(600)
    await app.evaluate(`document.querySelector('.composer__text').focus()`)
    await app.type('/rev')
    const menu = await waitFor(() => app.evaluate(`document.querySelector('.composer__skills')?.innerText ?? ''`), 5000)
    await app.enter()
    await sleep(300)
    const value = await app.evaluate(`document.querySelector('.composer__text').value`)
    await app.evaluate(`window.__spacepart.store.getState().setDraft('${id}', '')`)
    await store('s.closeComposer()')
    return { ok: list.some((s) => s.name === 'revisar' && s.owner === 'claude') && menu.includes('revisar') && value.startsWith('Leia o arquivo'), detail: `${list.length} skill(s); texto "${value.slice(0, 50)}"` }
  })

  // ---------- Instalação e atualizações ----------
  await check('Primeiros passos lista os agentes novos e instala numa janela própria', async () => {
    await store('s.setOnboardingOpen(true)')
    const textNow = await waitFor(async () => {
      const t = await app.evaluate(`document.querySelector('.onboarding')?.innerText ?? ''`)
      return t.includes('Antigravity') ? t : null
    }, 8000)
    const kinds = ['Kilo', 'Qwen Code', 'Kimi Code', 'Pi', 'Grok Build', 'Antigravity'].filter((k) => !(textNow ?? '').includes(k))
    // Um item sem nada para rodar: a janela abre com o erro, sem instalar nada
    const r = await app.evaluate(`window.spacepart.app.setupRun('git', 'update')`)
    await store('s.setOnboardingOpen(false)')
    return { ok: kinds.length === 0 && 'error' in r, detail: `faltam [${kinds}]; ${JSON.stringify(r)}` }
  })
  await check('versões novas dos agentes do npm (OpenCode etc.)', async () => {
    const updates = await app.evaluate(`window.spacepart.app.agentUpdates(true)`)
    return { ok: Array.isArray(updates), detail: updates.map((u) => `${u.label} ${u.current}→${u.latest} (${u.command})`).join('; ') || 'tudo em dia' }
  })
  await check('aviso de limite do plano acima de 80%', async () => {
    writeFileSync(P('perfil', 'limites-claude.json'), JSON.stringify({ at: Date.now(), seven_day: { used_percentage: 85, resets_at: Math.floor(Date.now() / 1000) + 86400 } }))
    const alert = await waitFor(() => app.evaluate(`document.querySelector('.usage-alert')?.innerText ?? ''`), 40_000, 1000)
    const limits = await app.evaluate('window.spacepart.usage.limits()')
    const note = limits.find((l) => l.kind === 'claude')?.note ?? ''
    if (!alert && note.includes('barra de status própria')) return { ok: true, detail: 'pulado: este PC usa uma barra de status própria no Claude Code' }
    return { ok: (alert ?? '').includes('85%'), detail: (alert ?? '').replace(/\n/g, ' ') || note }
  })

  // ---------- Andares ----------
  let floorId = ''
  await check('andar novo copia o .env e mostra o teste esperando aprovação', async () => {
    const result = await app.evaluate(`(async () => { const s = window.__spacepart.store.getState(); return window.spacepart.floor.create(s.workspaceId, s.toFile(), 'teste') })()`)
    floorId = result.meta.id
    const wt = join(dirname(P('repo')), 'repo.andares', 'teste')
    const env = read(join(wt, '.env'))
    const status = await app.evaluate('window.spacepart.floor.status()')
    const test = status[floorId]?.[0]?.test
    return { ok: (result.copied ?? []).includes('.env') && env.includes('segredo') && test?.state === 'untrusted', detail: `copiados ${JSON.stringify(result.copied)}; teste ${test?.state}` }
  })
  await check('aprovar o teste e ele roda quando um agente do andar termina o turno', async () => {
    const repo = P('repo')
    const okTrust = await app.evaluate(`window.spacepart.floor.trust(${JSON.stringify(repo)}, 'findstr ok LEIA.md')`)
    const badTrust = await app.evaluate(`window.spacepart.floor.trust(${JSON.stringify(repo)}, 'del *.*')`)
    // O andar foi criado direto pelo main: a lista da barra lateral precisa ser lida de novo
    await app.evaluate(`(async () => window.__spacepart.store.getState().setWorkspaces(await window.spacepart.workspace.list()))()`)
    await app.switchWorkspace('teste')
    const lider = await waitFor(() => store(`s.nodes.find(n => n.data.title === 'Lider')?.id`), 8000)
    await waitFor(async () => (await running())[floorId] >= 1, 15_000)
    await sleep(1500)
    signal(lider, `finished ${Date.now()}`)
    const state = await waitFor(async () => {
      const st = (await app.evaluate('window.spacepart.floor.status()'))[floorId]?.[0]?.test?.state
      return st === 'pass' || st === 'fail' ? st : null
    }, 20_000, 1000)
    return { ok: okTrust && !badTrust && state === 'pass', detail: `aprovou certo ${okTrust}, recusou outro ${!badTrust}, teste ${state}` }
  })
  await check('barra lateral mostra o que mudou no andar, conflito com outro andar e o botão Revisar', async () => {
    const wt1 = join(dirname(P('repo')), 'repo.andares', 'teste')
    writeFileSync(join(wt1, 'LEIA.md'), 'ok\nmudou no andar 1\n')
    const second = await app.evaluate(`(async () => { const ws = await window.spacepart.workspace.load('default'); return window.spacepart.floor.create('default', ws, 'outro') })()`)
    await app.evaluate(`(async () => window.__spacepart.store.getState().setWorkspaces(await window.spacepart.workspace.list()))()`)
    const wt2 = join(dirname(P('repo')), 'repo.andares', 'outro')
    writeFileSync(join(wt2, 'LEIA.md'), 'ok\nmudou no andar 2\n')
    const chips = await waitFor(async () => {
      const t = await app.evaluate(`[...document.querySelectorAll('.sidebar__ws')].find(r => r.classList.contains('is-active'))?.querySelector('.floor-stats')?.innerText ?? ''`)
      return t.includes('⚠') ? t : null
    }, 25_000, 1000)
    await shot('andar-barra-lateral')
    const review = await app.evaluate(`[...document.querySelectorAll('.floor-stats__review')].length`)
    return { ok: Boolean(chips) && chips.includes('arq.') && review === 1, detail: `${(chips ?? '').replace(/\n/g, ' ')}; revisar ${review}; segundo andar ${second.meta.id}` }
  })

  // ---------- Corrida ----------
  await check('corrida cria um andar por agente, cada um já com a tarefa, e descarta os perdedores', async () => {
    const created = await app.evaluate(`window.spacepart.floor.race('default', { task: 'corrida-xyz', kinds: ['pi', 'kilo'], cwd: ${JSON.stringify(P('repo'))} })`)
    const typed = await waitFor(() => read(P('fakebin', 'pi-input.txt')).includes('corrida-xyz') && read(P('fakebin', 'kilo-input.txt')).includes('corrida-xyz'), 30_000, 1000)
    const files = created.map((m) => JSON.parse(read(P('perfil', 'workspaces', `${m.id}.json`))))
    const raceId = files[0].floor.race.id
    const keepId = created[0].id
    const failures = await app.evaluate(`window.spacepart.floor.discardRace('${raceId}', '${keepId}')`)
    const left = readdirSync(P('perfil', 'workspaces')).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', ''))
    const loserBranch = files[1].floor.branch
    const branches = git(P('repo'), 'branch', '--list', loserBranch)
    return {
      ok: created.length === 2 && Boolean(typed) && left.includes(keepId) && !left.includes(created[1].id) && !branches,
      detail: `${created.length} andares; tarefa chegou nos dois ${Boolean(typed)}; perdedor saiu ${!left.includes(created[1].id)}; branch apagada ${!branches}; falhas ${JSON.stringify(failures)}`
    }
  })

  // ---------- Descarregar o aberto ----------
  await check('descarregar o workspace aberto fica no Início, sem abrir outro', async () => {
    await app.switchWorkspace('Principal')
    await waitFor(async () => (await running()).default >= 1, 10_000)
    await sleep(5500)
    await app.evaluate(`[...document.querySelectorAll('.sidebar__ws')].find(r => r.classList.contains('is-active')).querySelector('[aria-label^="Descarregar"]').click()`)
    const closed = await waitFor(() => store(`s.workspaceId === '' && s.dashboardOpen && s.pendingWorkspace?.id === 'default'`), 8000)
    const procs = await running()
    await shot('descarregado')
    return { ok: Boolean(closed) && !procs.default, detail: JSON.stringify(procs) }
  })

  // ---------- Celular ----------
  await check('celular: liga, mostra o QR e responde pedidos assinados', async () => {
    const st = await app.evaluate('window.spacepart.app.phone.set(true)')
    if (st.error) return { ok: false, detail: st.error }
    const secret = st.url.split('#')[1]
    const page = await fetch(st.shownUrl + '/')
    const body = JSON.stringify({ op: 'list' })
    const t = String(Date.now())
    const nonce = crypto.randomBytes(16).toString('hex')
    const sig = crypto.createHmac('sha256', Buffer.from(secret, 'hex')).update(`${t}.${nonce}.${body}`).digest('hex')
    const res = await fetch(st.shownUrl + '/api', { method: 'POST', headers: { 'X-Time': t, 'X-Nonce': nonce, 'X-Sig': sig, 'X-Client': 'teste' }, body })
    const unsigned = await fetch(st.shownUrl + '/api', { method: 'POST', body })
    const after = await app.evaluate('window.spacepart.app.phone.status()')
    await app.evaluate('window.spacepart.app.phone.set(false)')
    return {
      ok: Boolean(st.qr?.startsWith('data:image/png')) && page.status === 200 && res.status === 200 && unsigned.status === 401 && after.phones === 1,
      detail: `${st.shownUrl}; página ${page.status}; assinado ${res.status}; sem assinatura ${unsigned.status}; conectados ${after.phones}`
    }
  })

  await check('log sem erros', async () => {
    const log = read(P('perfil', 'logs', 'spacepart.log'))
    const errors = log.split('\n').filter((l) => l.includes('[ERRO]'))
    return { ok: errors.length === 0, detail: errors.slice(0, 3).join(' | ') }
  })
} finally {
  await app.close()
  // Os andares de teste ficam ao lado do repositório
  try {
    for (const wt of git(P('repo'), 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).slice(1)) {
      git(P('repo'), 'worktree', 'remove', '--force', wt.slice(9))
    }
  } catch {
    // limpeza
  }
  if (!keep) rmSync(ROOT, { recursive: true, force: true })
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length} de ${results.length} passaram${keep ? ` (arquivos em ${ROOT})` : ''}`)
  process.exitCode = failed.length ? 1 : 0
}
