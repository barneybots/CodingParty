// Verificação de ponta a ponta do CodingParty: abre o app num perfil separado, usa os recursos
// como uma pessoa faria e confere o resultado. Não manda nada para agentes de IA (não gasta
// limite de ninguém): as conversas são entre shells, e os agentes só são abertos.
//
//   npm run verificar                                   app de desenvolvimento (faz o build antes)
//   node tests/e2e/verificar.mjs --exe <CodingParty.exe>  app empacotado
//   ... --manter                                        não apaga os arquivos de teste no fim
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { crc32, deflateSync } from 'node:zlib'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launch, sleep, waitFor } from './app.mjs'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const argv = process.argv.slice(2)
const exe = argv.includes('--exe') ? resolve(argv[argv.indexOf('--exe') + 1]) : undefined
const keep = argv.includes('--manter')

const ROOT = join(tmpdir(), 'spacepart-verificacao')
const P = (...p) => join(ROOT, ...p)
rmSync(ROOT, { recursive: true, force: true })
for (const d of ['perfil/workspaces', 'proj', 'repo', 'site', 'fakebin', 'prints']) mkdirSync(P(d), { recursive: true })

// ---------- Arquivos de apoio ----------
const read = (file) => {
  if (!existsSync(file)) return ''
  const buf = readFileSync(file)
  return (buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le') : buf.toString('utf8')).replace(/^﻿/, '')
}
const ps = (cmd, sta = false) =>
  execFileSync('powershell.exe', ['-NoProfile', ...(sta ? ['-STA'] : []), '-Command', cmd], { encoding: 'utf8' }).trim()

// Repositório git para os andares
execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: P('repo') })
writeFileSync(P('repo', 'LEIA.md'), 'repo de teste\n')
execFileSync('git', ['add', '-A'], { cwd: P('repo') })
execFileSync('git', ['-c', 'user.name=teste', '-c', 'user.email=teste@teste', 'commit', '-q', '-m', 'inicial'], { cwd: P('repo') })

// Página de login para o portal
writeFileSync(
  P('site', 'index.html'),
  `<!doctype html><html><head><meta charset="utf-8"><title>Login de teste</title></head><body>
<h1>Entrar no sistema</h1><form id="f"><input id="email" type="email" placeholder="E-mail">
<button type="submit">Entrar</button></form><p id="msg"></p>
<script>document.getElementById('f').addEventListener('submit', e => { e.preventDefault();
document.getElementById('msg').textContent = 'Bem-vindo, ' + document.getElementById('email').value })</script></body></html>`
)

// ssh/docker/wsl falsos: gravam argumentos e o que recebem
writeFileSync(
  P('fakebin', 'fake-remote.js'),
  `const fs = require('fs'), path = require('path'); const [name, ...args] = process.argv.slice(2)
fs.writeFileSync(path.join(__dirname, name + '-args.json'), JSON.stringify({ args, WSLENV: process.env.WSLENV || '' }))
process.stdout.write(name + ' falso conectado\\r\\n$ '); process.stdin.setEncoding('utf8')
process.stdin.on('data', d => { fs.appendFileSync(path.join(__dirname, name + '-input.txt'), d); process.stdout.write('[recebido]\\r\\n$ ') })`
)
for (const n of ['ssh', 'docker', 'wsl']) writeFileSync(P('fakebin', `${n}.cmd`), `@node "%~dp0fake-remote.js" ${n} %*\r\n`)

// Cliente MCP mínimo (como o Claude Code faz), rodado dentro de um terminal do app
writeFileSync(
  P('mcp-client.js'),
  `const { spawn } = require('child_process'), fs = require('fs'), path = require('path')
const child = spawn(process.env.SPACEPART_EXE, [path.join(path.dirname(process.env.SPACEPART_CLI), 'spacepart-mcp.cjs')],
  { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'inherit'] })
let out = ''; child.stdout.on('data', d => (out += d))
const send = m => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })
send({ id: 2, method: 'tools/list' })
send({ id: 3, method: 'tools/call', params: { name: 'spacepart_list', arguments: {} } })
send({ id: 4, method: 'tools/call', params: { name: 'spacepart_portal', arguments: { portal: 'Site', action: 'read' } } })
setTimeout(() => { child.kill(); fs.writeFileSync(path.join(__dirname, 'mcp.txt'), out) }, 4000)`
)

// ComfyUI de mentira: responde como a API dele (estado, modelos, fila, histórico, imagem) e
// guarda as receitas recebidas. Cada pedido "gera" em ~1,5 s uma imagem 96 × 96 em degradê.
function gradientPng(size = 96) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const rows = []
  for (let y = 0; y < size; y++) {
    rows.push(0)
    for (let x = 0; x < size; x++) rows.push(40 + x * 2, 60 + y, 160)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.from(rows))),
    chunk('IEND', Buffer.alloc(0))
  ])
}
const comfy = { prompts: [], png: gradientPng() }
const comfyServer = createServer((req, res) => {
  const reply = (data, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  const url = new URL(req.url, 'http://x')
  if (url.pathname === '/system_stats') return reply({ devices: [{ name: 'cuda:0 NVIDIA GeForce GTX 1660 Ti : cudaMallocAsync', vram_total: 6442450944 }] })
  // Formato novo do object_info (COMBO com options)
  if (url.pathname === '/object_info/CheckpointLoaderSimple') {
    return reply({ CheckpointLoaderSimple: { input: { required: { ckpt_name: ['COMBO', { options: ['modelo-teste.safetensors', 'outro.safetensors', 'AbsoluteReality-teste.safetensors'] }] } } } })
  }
  if (url.pathname === '/queue' && req.method === 'GET') return reply({ queue_running: [], queue_pending: [] })
  if (url.pathname === '/prompt' && req.method === 'POST') {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      const id = `p${comfy.prompts.length + 1}`
      comfy.prompts.push({ id, at: Date.now(), workflow: JSON.parse(body).prompt })
      reply({ prompt_id: id, number: comfy.prompts.length, node_errors: {} })
    })
    return
  }
  if (url.pathname.startsWith('/history/')) {
    const job = comfy.prompts.find((p) => p.id === decodeURIComponent(url.pathname.slice(9)))
    if (!job || Date.now() - job.at < 1500) return reply({})
    return reply({ [job.id]: { status: { status_str: 'success', completed: true }, outputs: { 9: { images: [{ filename: `CodingParty_${job.id}.png`, subfolder: '', type: 'output' }] } } } })
  }
  // Repositório de versões de mentira: anuncia a 9.9.9 (o app só confere; a resposta é "depois")
  if (url.pathname === '/atualizacao/latest.yml') {
    res.writeHead(200, { 'Content-Type': 'text/yaml' })
    return res.end(
      "version: 9.9.9\nfiles:\n  - url: CodingParty-Setup-9.9.9.exe\n    sha512: AAAA\n    size: 1\npath: CodingParty-Setup-9.9.9.exe\n" +
        "sha512: AAAA\nreleaseDate: '2026-10-26T00:00:00.000Z'\nreleaseNotes: Versão de teste\n"
    )
  }
  if (url.pathname === '/view') {
    res.writeHead(200, { 'Content-Type': 'image/png' })
    return res.end(comfy.png)
  }
  reply({ error: 'não existe' }, 404)
})
await new Promise((r) => comfyServer.listen(0, '127.0.0.1', r))
const comfyUrl = `http://127.0.0.1:${comfyServer.address().port}`

// ---------- Workspaces de teste ----------
const term = (id, title, x, y, data = {}, size = { width: 620, height: 340 }) => ({
  id, type: 'terminal', position: { x, y }, ...size, data: { title, kind: 'shell', cwd: P('proj'), ...data }
})
const workspace = (file, name, nodes, edges = [], viewport = { x: 30, y: 30, zoom: 0.55 }) =>
  writeFileSync(P('perfil', 'workspaces', `${file}.json`), JSON.stringify({ version: 1, name, viewport, nodes, edges, settings: { lastKind: 'codex' } }))
const edge = (id, a, b, ha = 'r', hb = 'l') => ({ id, source: a, target: b, sourceHandle: ha, targetHandle: hb })

workspace('default', 'Principal', [
  term('t-lead', 'Lead', 0, 0, { cwd: P('repo') }),
  term('t-dev', 'Dev', 700, 0, { roleId: 'revisor' }),
  { id: 'n-plano', type: 'note', position: { x: 0, y: 420 }, width: 300, height: 180, data: { title: 'Plano', text: '' } },
  { id: 'p-site', type: 'portal', position: { x: 1400, y: 0 }, width: 640, height: 400, data: { title: 'Site', url: pathToFileURL(P('site', 'index.html')).href } },
  { id: 'g-equipe', type: 'frame', position: { x: -40, y: 660 }, width: 1400, height: 480, data: { title: 'Equipe', color: '#a855f7' } },
  term('t-ana', 'Ana', 0, 740),
  term('t-bia', 'Bia', 700, 740)
], [
  edge('e1', 't-lead', 't-dev'),
  edge('e2', 't-lead', 'n-plano', 'b', 't'),
  edge('e3', 't-dev', 'p-site'),
  edge('e3b', 't-lead', 'p-site', 't', 't'),
  edge('e4', 't-ana', 't-bia'),
  edge('e5', 't-ana', 't-lead', 't', 'b')
])
const agent = (id, title, kind, x) => term(id, title, x, 0, { kind }, { width: 640, height: 400 })
workspace('ws-agentes', 'Agentes', [
  agent('t-claude', 'Claude', 'claude', 0),
  agent('t-opencode', 'OpenCode', 'opencode', 700),
  agent('t-freebuff', 'Freebuff', 'freebuff', 1400),
  agent('t-codex', 'Codex', 'codex', 2100)
], [], { x: 40, y: 200, zoom: 0.35 })
workspace('ws-canvas', 'Canvas', [], [], { x: 0, y: 0, zoom: 1 })
workspace('ws-remotos', 'Remotos', [
  term('t-base', 'Base', 0, 0),
  term('t-ssh', 'Servidor', 700, 0, { kind: 'claude', cwd: '/srv/app', host: { type: 'ssh', target: 'leo@servidor' } }),
  term('t-docker', 'Caixa', 700, 420, { cwd: '', host: { type: 'docker', container: 'web' } }),
  term('t-wsl', 'Linux', 1400, 0, { kind: 'codex', cwd: '/home/leo', host: { type: 'wsl', distro: 'Ubuntu' } })
], [edge('e1', 't-base', 't-ssh')])
workspace('ws-mouse', 'Mouse', [term('t-alvo', 'Alvo', 0, 0, {}, { width: 900, height: 520 })], [], { x: 40, y: 40, zoom: 0.7 })
// Fluxo: Chefe manda no Prog; Programar = Prog, Revisar = Rev (se falhar, volta a Programar);
// Rev só lê a nota
const stages = [
  { id: 's-todo', name: 'A fazer' },
  { id: 's-prog', name: 'Programar', owner: 't-prog', done: 'código pronto' },
  { id: 's-rev', name: 'Revisar', owner: 't-rev', done: 'sem problemas', onFail: 's-prog' },
  { id: 's-fim', name: 'Feito' }
]
workspace('ws-fluxo', 'Fluxo', [
  term('t-chefe', 'Chefe', 0, 0),
  term('t-prog', 'Prog', 700, 0),
  term('t-rev', 'Rev', 1400, 0),
  { id: 'q-quadro', type: 'board', position: { x: 300, y: 420 }, width: 1000, height: 400, data: { title: 'Entregas', stages, tasks: [], nextId: 1 } },
  { id: 'n-regras', type: 'note', position: { x: 1450, y: 420 }, width: 280, height: 180, data: { title: 'Regras', text: 'não mexer' } }
], [
  { ...edge('f1', 't-chefe', 't-prog'), data: { kind: 'comanda' } },
  edge('f2', 'q-quadro', 't-chefe', 't', 'b'),
  edge('f3', 'q-quadro', 't-prog', 't', 'b'),
  edge('f4', 'q-quadro', 't-rev', 't', 'b'),
  { ...edge('f5', 't-rev', 'n-regras', 'b', 't'), data: { readOnly: true } }
], { x: 20, y: 20, zoom: 0.7 })
// Banda salva com três shells; "Fora" e a nota estão ligados à banda (vale para todos)
workspace('ws-banda', 'Banda', [
  term('t-b1', 'B1', 0, 0),
  term('t-b2', 'B2', 700, 0),
  term('t-b3', 'B3', 1400, 0),
  term('t-fora', 'Fora', -800, 0),
  { id: 'b-banda', type: 'band', position: { x: 0, y: 0 }, width: 1000, height: 520, data: { title: 'Trio', members: ['t-b1', 't-b2', 't-b3'], active: 't-b1' } },
  { id: 'n-banda', type: 'note', position: { x: 1100, y: 0 }, width: 280, height: 180, data: { title: 'Combinado', text: 'regra-da-banda' } }
], [edge('g1', 't-fora', 'b-banda'), edge('g2', 'b-banda', 'n-banda')], { x: 900, y: 120, zoom: 0.7 })
// Encaixe ao arrastar: B será arrastada para perto da borda esquerda de A
workspace('ws-encaixe', 'Encaixe', [
  { id: 'n-a', type: 'note', position: { x: 0, y: 0 }, width: 300, height: 180, data: { title: 'Caixa A', text: '' } },
  { id: 'n-b', type: 'note', position: { x: 500, y: 320 }, width: 300, height: 180, data: { title: 'Caixa B', text: '' } }
], [], { x: 60, y: 60, zoom: 1 })
// Gerador de imagens: Artista ligado a Capa; Solto não está ligado a ninguém
const generator = (id, title, x, y, data = {}) => ({
  id, type: 'generator', position: { x, y }, width: 440, height: 620,
  data: { title, prompt: '', negative: 'blurry', checkpoint: '', width: 512, height: 768, steps: 20, cfg: 7, seed: -1, images: [], ...data }
})
workspace('ws-imagens', 'Imagens', [
  term('t-artista', 'Artista', 0, 0),
  generator('i-capa', 'Capa', 700, 0, { prompt: 'a lighthouse at dusk' }),
  generator('i-solto', 'Solto', 1200, 0)
], [edge('i1', 't-artista', 'i-capa')], { x: 20, y: 20, zoom: 0.8 })
// Preferências de uma versão antiga (tema Neon, sem cor de destaque): devem virar o tema novo.
// A janela abre sempre no mesmo lugar e tamanho, na tela principal: com outro monitor ligado, o
// Windows podia abri-la nele, com outro tamanho, e os cliques dos testes erravam o alvo.
writeFileSync(
  P('perfil', 'settings.json'),
  JSON.stringify({
    currentWorkspace: 'default',
    window: { x: 60, y: 40, width: 1500, height: 950, maximized: false },
    prefs: { theme: 'neon', terminalFontSize: 13, comfyUrl, comfyAutoStart: false, comfyPath: P('sem-comfyui'), onboardingDone: true }
  })
)

// ---------- Verificação ----------
const results = []
async function check(name, fn) {
  const started = Date.now()
  try {
    const r = await fn()
    const ok = typeof r === 'object' && r !== null ? r.ok : Boolean(r)
    results.push({ ok, name, detail: typeof r === 'object' && r !== null ? r.detail ?? '' : '', ms: Date.now() - started })
  } catch (err) {
    results.push({ ok: false, name, detail: String(err.message ?? err).slice(0, 160), ms: Date.now() - started })
  }
  const last = results[results.length - 1]
  console.log(`${last.ok ? 'OK    ' : 'FALHOU'} ${name}${last.detail ? ` — ${last.detail}` : ''}`)
}

// Os testes usam a área de transferência: guarda o texto ou a imagem de quem usa o computador
const savedClipboard = ps('Get-Clipboard -Raw')
// Com / no caminho: as barras invertidas se perdem no caminho até o PowerShell
const savedImage = join(tmpdir(), 'spacepart-verificacao-clipboard.png').replace(/\\/g, '/')
rmSync(savedImage, { force: true })
if (!savedClipboard) {
  ps(
    `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $i = [System.Windows.Forms.Clipboard]::GetImage(); if ($i) { $i.Save('${savedImage}', [System.Drawing.Imaging.ImageFormat]::Png) }`,
    true
  )
}
const app = await launch({
  appDir,
  exe,
  profileDir: P('perfil'),
  env: {
    Path: `${P('fakebin')};${process.env.Path ?? process.env.PATH}`,
    SPACEPART_PARTITURA_DIR: P('partituras'),
    // Atualização: confere no servidor de mentira e responde "depois" sozinho
    SPACEPART_UPDATE_URL: `${comfyUrl}/atualizacao/`,
    SPACEPART_UPDATE_ANSWER: 'depois'
  }
})
const shot = (name) => app.screenshot(P('prints', `${name}.png`))
// Escolha de agente da Equipe pronta (components/AgentPicker.tsx): abre o menu e clica no tipo
const pickAgent = async (label, name) => {
  await app.evaluate(`document.querySelector('.agent-pick[aria-label="${label}"]').click()`)
  await sleep(150)
  await app.evaluate(`[...document.querySelectorAll('.agent-pick__option')].find(o => o.textContent.trim() === '${name}').click()`)
  await sleep(150)
}
const store = (expr) => app.evaluate(`(() => { const s = window.__spacepart.store.getState(); return ${expr} })()`)

try {
  // ---------- Abertura ----------
  await check('tela de carregamento aparece ao abrir', async () => {
    await sleep(2500)
    return { ok: app.splashSeen(), detail: app.splashSeen() ? '' : 'não apareceu' }
  })
  await check('abre o workspace salvo', async () => {
    // A janela pode aparecer antes de a interface terminar de carregar
    await waitFor(() => app.evaluate(`!!window.__spacepart?.store`), 20_000)
    const n = await waitFor(() => store('s.nodes.length'), 10_000)
    return { ok: n === 7, detail: `${n} nós` }
  })
  await check('abre na tela inicial, com o resumo de todos os workspaces, e Esc vai para o canvas', async () => {
    const tiles = () => app.evaluate(`[...document.querySelectorAll('.dashboard__tile-value')].map(e => e.textContent).join('/')`)
    await waitFor(async () => (await tiles()).startsWith('9/21/'), 8000)
    const values = await tiles()
    const rows = await app.evaluate(`document.querySelectorAll('.dashboard__ws').length`)
    const first = await app.evaluate(`document.querySelector('.dashboard__ws .dashboard__row-name')?.textContent`)
    const agents = await app.evaluate(`document.querySelectorAll('.dashboard__agent').length`)
    await sleep(500)
    await shot('tela-inicial')
    await app.key('Escape', 'Escape', 27)
    const closed = await waitFor(() => app.evaluate(`!document.querySelector('.dashboard')`), 3000)
    return {
      ok: values.startsWith('9/21/') && rows === 9 && first === 'Principal' && agents === 4 && Boolean(closed),
      detail: `resumo ${values}; ${rows} workspaces, o primeiro é ${first}; ${agents} agentes; fechou ${Boolean(closed)}`
    }
  })
  // Logo no começo: depois de um window.confirm respondido pelo protocolo de depuração, as teclas de
  // verdade param de chegar à janela (com a confirmação nativa, respondida no teclado, isso não acontece)
  await check('zoom pelo teclado: Ctrl - diminui; Ctrl + (com e sem Shift e no numérico) aumenta; Ctrl 0 volta', async () => {
    // Teclas de verdade, pelo Windows: as do protocolo de depuração não passam pelo before-input-event.
    // Só aperta com a janela do app na frente, para nada cair em outro programa.
    const title = await app.evaluate('document.title')
    const pressReal = (...vks) =>
      ps(`Add-Type @'
using System; using System.Runtime.InteropServices;
public static class K {
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
}
'@
[void](New-Object -ComObject WScript.Shell).AppActivate('${title.replace(/'/g, "''")}')
Start-Sleep -Milliseconds 250
$p = 0; [void][K]::GetWindowThreadProcessId([K]::GetForegroundWindow(), [ref]$p)
if ((Get-Process -Id $p).ProcessName -notin 'electron', 'CodingParty') { Write-Output 'fora-da-frente'; exit 0 }
$keys = @(${vks.join(',')})
foreach ($k in $keys) { [K]::keybd_event([byte]$k, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 30 }
[array]::Reverse($keys)
foreach ($k in $keys) { [K]::keybd_event([byte]$k, 0, 2, [UIntPtr]::Zero); Start-Sleep -Milliseconds 30 }`)
    const [CTRL, SHIFT, EQUAL, MINUS, ADD, SUBTRACT, ZERO] = [0x11, 0x10, 0xbb, 0xbd, 0x6b, 0x6d, 0x30]
    const ratio = () => app.evaluate('window.devicePixelRatio')
    const start = await ratio()
    const press = async (up, ...vks) => {
      const from = await ratio()
      if (pressReal(...vks)) throw new Error('a janela do app não veio para a frente')
      return Boolean(await waitFor(async () => (up ? (await ratio()) > from : (await ratio()) < from), 2000, 50))
    }
    const steps = {
      'Ctrl -': await press(false, CTRL, MINUS),
      'Ctrl - de novo': await press(false, CTRL, MINUS),
      'Ctrl =': await press(true, CTRL, EQUAL),
      'Ctrl Shift +': await press(true, CTRL, SHIFT, EQUAL),
      'Ctrl + numérico': await press(true, CTRL, ADD),
      'Ctrl - numérico': await press(false, CTRL, SUBTRACT)
    }
    pressReal(CTRL, EQUAL)
    await sleep(200)
    const away = await ratio()
    pressReal(CTRL, ZERO)
    const reset = await waitFor(async () => (await ratio()) === start, 2000, 50)
    const failed = Object.entries(steps).filter(([, ok]) => !ok).map(([name]) => name)
    return {
      ok: failed.length === 0 && away !== start && Boolean(reset),
      detail: `${failed.length ? `falharam: ${failed.join(', ')}; ` : ''}zoom ${away.toFixed(2)} volta para ${start} com Ctrl 0: ${Boolean(reset)}`
    }
  })
  await check('tema antigo (Neon) vira o Grafite com destaque branco, e as cores neon salvas viram sóbrias', async () => {
    const prefs = await store(`s.prefs.theme + '/' + s.prefs.accent`)
    const html = await app.evaluate(`document.documentElement.dataset.theme + '/' + document.documentElement.dataset.accent`)
    const bg = await app.evaluate(`getComputedStyle(document.querySelector('.app__main')).backgroundColor`)
    const group = await store(`s.nodes.find(n => n.id === 'g-equipe').data.color`)
    return {
      ok: prefs === 'grafite/branco' && html === 'grafite/branco' && bg === 'rgb(26, 26, 29)' && group === '#9b8afb',
      detail: `preferência ${prefs}, página ${html}, fundo ${bg}, grupo ${group}`
    }
  })
  await check('botões da janela inteiros e alinhados na pílula do canto superior direito', async () => {
    const r = await app.evaluate(`(() => {
      const box = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, cy: (b.top + b.bottom) / 2 } }
      const bar = box(document.querySelector('.hud--right'))
      const settings = box(document.querySelector('.hud__settings'))
      const buttons = [...document.querySelectorAll('.window-controls__button')].map(box)
      return { bar, settings, buttons, width: innerWidth, labels: [...document.querySelectorAll('.window-controls__button')].map(b => b.title) }
    })()`)
    const inside = r.buttons.every((b) => b.l >= 0 && b.r <= r.width + 0.5 && b.t >= r.bar.t - 0.5 && b.b <= r.bar.b + 0.5)
    const aligned = r.buttons.every((b) => Math.abs(b.cy - r.settings.cy) <= 1)
    const lastAtEdge = r.width - r.buttons[2].r <= 20
    // Maximizar e voltar: o botão do meio troca de nome
    await app.evaluate(`document.querySelectorAll('.window-controls__button')[1].click()`)
    const maximized = await waitFor(() => app.evaluate(`document.querySelectorAll('.window-controls__button')[1].title === 'Restaurar'`), 5000)
    await app.evaluate(`document.querySelectorAll('.window-controls__button')[1].click()`)
    const restored = await waitFor(() => app.evaluate(`document.querySelectorAll('.window-controls__button')[1].title === 'Maximizar'`), 5000)
    await sleep(600)
    await app.screenshot(P('prints', 'controles-flutuantes.png'))
    return {
      ok: r.buttons.length === 3 && inside && aligned && lastAtEdge && Boolean(maximized) && Boolean(restored),
      detail: `${r.labels.join(', ')}; dentro ${inside}, alinhados ${aligned}, no canto ${lastAtEdge}, maximiza ${Boolean(maximized)}, restaura ${Boolean(restored)}`
    }
  })

  await waitFor(async () => ((await app.text('Lead')) ?? '').includes('PS '), 15_000)
  await sleep(1500)

  // ---------- AgentBus e CLI ----------
  await check('spacepart list mostra papel e portal', async () => {
    await app.typeIn('Lead', 'spacepart list')
    const ok = await app.waitText('Lead', 'Portals ligados')
    const t = await app.text('Lead')
    return { ok: ok && t.includes('papel: Revisor'), detail: ok ? '' : t.slice(-200) }
  })
  const activityFor = (id, summary) => waitFor(() => store(
    `s.activity.some(a => a.to === ${JSON.stringify(id)} && a.summary.includes(${JSON.stringify(summary)}))`
  ))
  await check('spacepart send registra texto sem executá-lo no shell', async () => {
    await app.typeIn('Lead', `spacepart send Dev 'echo PONG-dev'`)
    const logged = await activityFor('t-dev', 'PONG-dev')
    return logged && !((await app.text('Dev')) ?? '').includes('PONG-dev')
  })
  await check('spacepart note escreve na nota', async () => {
    await app.typeIn('Lead', `spacepart note 'nota-ok'`)
    return waitFor(() => store(`s.nodes.find(n => n.id === 'n-plano').data.text.includes('nota-ok')`))
  })
  await check('spacepart send todos chega a todos os ligados', async () => {
    await app.typeIn('Ana', `spacepart send todos 'echo TODOS-ok'`)
    return { ok: (await activityFor('t-bia', 'TODOS-ok')) && (await activityFor('t-lead', 'TODOS-ok')) }
  })

  // ---------- Portal ----------
  await check('portal: ler numera os elementos', async () => {
    // A página pode ainda estar carregando logo depois de abrir o app: tenta de novo
    for (let attempt = 1; attempt <= 3; attempt++) {
      await app.typeIn('Lead', 'cls; spacepart portal Site ler')
      if (await app.waitText('Lead', 'botão "Entrar"', 6000)) return { ok: true, detail: attempt > 1 ? `na ${attempt}ª tentativa` : '' }
    }
    return { ok: false, detail: ((await app.text('Lead')) ?? '').slice(-200) }
  })
  await check('portal: digitar e clicar funcionam', async () => {
    await app.typeIn('Lead', 'spacepart portal Site digitar E-mail x@teste.com')
    await app.waitText('Lead', 'Digitei em')
    await app.typeIn('Lead', 'spacepart portal Site clicar Entrar')
    await app.waitText('Lead', 'Cliquei em')
    await app.typeIn('Lead', 'cls; spacepart portal Site ler')
    return app.waitText('Lead', 'Bem-vindo, x@teste.com')
  })
  await check('portal: print salva um PNG', async () => {
    await app.typeIn('Lead', 'cls; spacepart portal Site print')
    await app.waitText('Lead', 'Print salvo em')
    const path = (await app.text('Lead')).match(/Print salvo em: (.+\.png)/)?.[1]?.trim()
    return { ok: Boolean(path && existsSync(path)), detail: path ? '' : 'sem caminho' }
  })

  // ---------- MCP ----------
  await check('servidor MCP: ferramentas, list e portal', async () => {
    await app.typeIn('Lead', `node "${P('mcp-client.js')}"`)
    const out = await waitFor(() => read(P('mcp.txt')), 15_000)
    return {
      ok: out.includes('"serverInfo"') && out.includes('spacepart_portal') && out.includes('papel: Revisor') && out.includes('Login de teste'),
      detail: out ? '' : 'sem resposta'
    }
  })

  // ---------- Composer, paleta, atividade ----------
  await check('Composer envia para o terminal', async () => {
    await app.focusTerm('Lead')
    await app.shortcut(' ', 'Space', 32)
    await sleep(400)
    await app.type('echo COMPOSER-ok')
    await app.key('Enter', 'Enter', 13, 2, '\r')
    return app.waitText('Lead', 'COMPOSER-ok\n')
  })
  await check('paleta leva ao terminal', async () => {
    await app.palette('ir para dev')
    const focused = await app.evaluate(`document.activeElement?.closest('.react-flow__node')?.querySelector('.node-title')?.textContent`)
    return { ok: focused === 'Dev', detail: `foco em ${focused}` }
  })
  await check('painel de atividade registra mensagens, nota e portal', async () => {
    const kinds = await store(`[...new Set(s.activity.map(a => a.kind))].sort().join(',')`)
    await app.shortcut('l', 'KeyL', 76)
    await sleep(500)
    const items = await app.evaluate(`document.querySelectorAll('.activity__item').length`)
    await shot('atividade')
    await app.shortcut('l', 'KeyL', 76)
    return { ok: ['composer', 'message', 'note', 'portal'].every((k) => kinds.includes(k)) && items >= 5, detail: `${items} itens: ${kinds}` }
  })

  // ---------- Copiar/colar e fonte ----------
  await check('Ctrl+V cola no terminal', async () => {
    ps(`Set-Clipboard -Value 'echo COLADO-ok'`)
    await app.focusTerm('Bia')
    await app.key('v', 'KeyV', 86, 2)
    await sleep(300)
    await app.enter()
    return app.waitText('Bia', 'COLADO-ok\n')
  })
  await check('fonte maior diminui as colunas do terminal', async () => {
    const width = async () => {
      await app.typeIn('Bia', 'cls; "LARGURA=$($Host.UI.RawUI.WindowSize.Width)"')
      await sleep(1200)
      // O histórico guarda medições anteriores: vale a última
      return Number([...(await app.text('Bia')).matchAll(/^LARGURA=(\d+)/gm)].pop()?.[1])
    }
    const before = await width()
    await app.evaluate(`window.__spacepart.store.getState().setPrefs({ terminalFontSize: 17 })`)
    await sleep(800)
    const after = await width()
    await app.evaluate(`window.__spacepart.store.getState().setPrefs({ terminalFontSize: 13 })`)
    return { ok: after < before, detail: `${before} → ${after} colunas` }
  })

  // ---------- Grupo e atenção ----------
  await check('arrastar o grupo leva junto os nós de dentro', async () => {
    const pos = (id) => store(`JSON.stringify(s.nodes.find(n => n.id === '${id}').position)`)
    // Visão geral: a paleta pode ter aproximado a câmera e deixado o grupo fora da tela
    await app.shortcut(')', 'Digit0', 48)
    await sleep(700)
    const [anaBefore, leadBefore, groupBefore] = [await pos('t-ana'), await pos('t-lead'), await pos('g-equipe')]
    const header = await app.rect(`document.querySelector('.group-node__header .node-title')`)
    const start = { x: header.x + header.w / 2, y: header.y + header.h / 2 }
    const hit = await app.evaluate(`document.elementFromPoint(${start.x}, ${start.y})?.className`)
    await app.drag(start, { x: start.x + 80, y: start.y + 30 })
    await sleep(400)
    const [anaAfter, leadAfter, groupAfter] = [await pos('t-ana'), await pos('t-lead'), await pos('g-equipe')]
    return {
      ok: anaBefore !== anaAfter && leadBefore === leadAfter,
      detail: `grupo ${groupBefore} → ${groupAfter}; Ana ${anaBefore} → ${anaAfter}; clique em "${hit}"`
    }
  })
  await check('agente que trabalha e para pede atenção', async () => {
    await app.typeIn('Dev', '1..7 | % { "linha $_"; Start-Sleep -Milliseconds 700 }')
    await sleep(400)
    await app.focusTerm('Lead')
    const ok = await waitFor(() => store(`s.attention['t-dev'] === true`), 15_000)
    return { ok: Boolean(ok), detail: ok ? '' : 'sem aviso' }
  })
  await shot('principal')

  // ---------- Andar (git worktree) ----------
  await check('andar: cria worktree e o terminal roda nela', async () => {
    await app.palette('novo andar')
    await app.type('teste andar')
    await app.evaluate(`document.querySelector('.dialog button[type=submit]').click()`)
    const badge = await waitFor(() => app.evaluate(`document.querySelector('.floor-badge')?.textContent`), 15_000)
    await waitFor(async () => ((await app.text('Lead')) ?? '').includes('PS '), 15_000)
    await app.typeIn('Lead', 'cls; (Get-Location).Path')
    const inWorktree = await app.waitText('Lead', 'repo.andares')
    const list = execFileSync('git', ['-C', P('repo'), 'worktree', 'list'], { encoding: 'utf8' })
    // Pastas fora do git geram um aviso no diálogo, que espera "Fechar"
    const notice = await app.evaluate(`document.querySelector('.dialog__notice')?.textContent ?? ''`)
    if (notice) await app.evaluate(`[...document.querySelectorAll('.dialog .button')].find(b => b.textContent === 'Fechar')?.click()`)
    return {
      ok: Boolean(badge) && inWorktree && list.includes('spacepart/teste-andar'),
      detail: `${badge ?? 'sem selo'}${notice ? ' · avisou das pastas fora do git' : ''}`
    }
  })
  await check('andar apagado remove a worktree e mantém a branch', async () => {
    await app.evaluate(`[...document.querySelectorAll('.sidebar__ws')].find(r => r.textContent.includes('teste andar')).querySelector('.icon-button--danger').click()`)
    const gone = await waitFor(() => !execFileSync('git', ['-C', P('repo'), 'worktree', 'list'], { encoding: 'utf8' }).includes('repo.andares'), 15_000)
    const branch = execFileSync('git', ['-C', P('repo'), 'branch'], { encoding: 'utf8' }).includes('spacepart/teste-andar')
    return { ok: Boolean(gone) && branch, detail: `${app.dialogs.length} confirmações` }
  })

  // Apagar o andar leva a outro workspace: as próximas verificações usam os terminais do Principal
  await app.switchWorkspace('Principal')
  await check('andar aterrissa: o commit entra na branch, e a worktree e a branch saem', async () => {
    // O elevador marca a página enquanto viaja: guarda cada viagem para conferir no fim
    await app.evaluate(`(() => {
      window.__viagens = []
      new MutationObserver(() => {
        const v = document.documentElement.dataset.travel
        if (v) window.__viagens.push(v)
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-travel'] })
    })()`)
    await app.palette('novo andar')
    await app.type('pouso')
    await app.evaluate(`document.querySelector('.dialog button[type=submit]').click()`)
    await waitFor(() => app.evaluate(`document.querySelector('.floor-badge')?.textContent?.includes('pouso') === true`), 15_000)
    await app.evaluate(`[...document.querySelectorAll('.dialog .button')].find(b => b.textContent === 'Fechar')?.click()`)
    const worktree = execFileSync('git', ['-C', P('repo'), 'worktree', 'list', '--porcelain'], { encoding: 'utf8' })
      .split(/\r?\n/)
      .find((l) => l.startsWith('worktree ') && l.includes('pouso'))
      ?.slice('worktree '.length)
    if (!worktree) return { ok: false, detail: 'sem worktree' }
    writeFileSync(join(worktree, 'pouso.txt'), 'veio do andar')
    execFileSync('git', ['-C', worktree, 'add', 'pouso.txt'])
    execFileSync('git', ['-C', worktree, '-c', 'user.name=Teste', '-c', 'user.email=teste@example.com', 'commit', '-m', 'pouso'])
    await app.palette('aterrissar este andar')
    const ready = await waitFor(
      () => app.evaluate(`[...document.querySelectorAll('.dialog .button--primary')].some(b => b.textContent === 'Aterrissar' && !b.disabled)`),
      15_000
    )
    await app.evaluate(`[...document.querySelectorAll('.dialog .button--primary')].find(b => b.textContent === 'Aterrissar')?.click()`)
    const landed = await waitFor(() => existsSync(P('repo', 'pouso.txt')), 15_000)
    const gone = await waitFor(() => !execFileSync('git', ['-C', P('repo'), 'worktree', 'list'], { encoding: 'utf8' }).includes('pouso'), 15_000)
    // A branch sai logo depois da worktree
    const branch = !(await waitFor(() => !execFileSync('git', ['-C', P('repo'), 'branch'], { encoding: 'utf8' }).includes('spacepart/pouso'), 5000))
    // Se falhou, a janela continua aberta com o motivo: fecha para não cobrir as próximas verificações
    const failure = await app.evaluate(`document.querySelector('.dialog__error')?.textContent ?? ''`)
    await app.evaluate(`[...document.querySelectorAll('.dialog .button')].find(b => ['Fechar', 'Cancelar'].includes(b.textContent))?.click()`)
    const trips = await app.evaluate(`window.__viagens.join(',')`)
    const elevator = trips.includes('up') && trips.includes('land')
    return {
      ok: Boolean(ready && landed && gone) && !branch && elevator,
      detail: `pronto ${Boolean(ready)} · juntou ${Boolean(landed)} · worktree saiu ${Boolean(gone)} · branch ficou ${branch} · viagens ${trips}${failure ? ` · ${failure}` : ''}`
    }
  })
  await check('árvore de arquivos lista a pasta e pode ser ligada a um agente', async () => {
    const root = JSON.stringify(P('repo'))
    const id = await store(`s.addTree({ x: 0, y: 2400 }, ${root})`)
    const listed = await waitFor(() => app.evaluate(`[...document.querySelectorAll('.tree-row__name')].some(e => e.textContent === 'pouso.txt')`), 10_000)
    const inTopology = await store(`s.topology().files.some(f => f.id === ${JSON.stringify(id)} && f.path === ${root})`)
    await store(`s.removeNodes([${JSON.stringify(id)}])`)
    return { ok: Boolean(listed) && inTopology, detail: `listou ${Boolean(listed)} · na topologia ${inTopology}` }
  })
  await check('prompt salvo entra no Composer com $', async () => {
    await store(`s.setPrefs({ savedPrompts: [{ id: 'pr-teste', name: 'Promptzinho', text: 'texto do prompt salvo' }] })`)
    const lead = await store(`s.nodes.find(n => n.data.title === 'Lead').id`)
    await store(`s.openComposer(${JSON.stringify(lead)})`)
    await sleep(300)
    await app.type('$prompt')
    await sleep(200)
    await app.key('Enter', 'Enter', 13, 0, '\r')
    await sleep(200)
    const draft = await store(`s.drafts[${JSON.stringify(lead)}] ?? ''`)
    await store(`(s.setDraft(${JSON.stringify(lead)}, ''), s.closeComposer(), s.setPrefs({ savedPrompts: [] }))`)
    return { ok: draft === 'texto do prompt salvo', detail: JSON.stringify(draft) }
  })
  await check('rotina manda os passos ao agente, um depois do outro', async () => {
    const [lead, wsId] = await Promise.all([store(`s.nodes.find(n => n.data.title === 'Lead').id`), store(`s.workspaceId`)])
    await app.evaluate(
      `window.spacepart.routines.save(${JSON.stringify({ id: 'ro-teste', name: 'Teste', workspaceId: wsId, targetId: lead, targetTitle: 'Lead', text: 'Start-Sleep -Seconds 2; echo ROTINA-1\n&&\necho ROTINA-2', intervalMin: 60, paused: true, nextRunAt: Date.now() + 3_600_000 })})`
    )
    // O terminal pode estar ocupado: a rotina não interrompe, então pede de novo até ir
    const first = await waitFor(async () => {
      await app.evaluate(`window.spacepart.routines.runNow('ro-teste')`)
      return ((await app.text('Lead')) ?? '').includes('ROTINA-1\n')
    }, 20_000, 1000)
    const second = await waitFor(async () => ((await app.text('Lead')) ?? '').includes('ROTINA-2\n'), 30_000, 500)
    await app.evaluate(`window.spacepart.routines.remove('ro-teste')`)
    return { ok: Boolean(first && second), detail: `passo 1 ${Boolean(first)} · passo 2 ${Boolean(second)}` }
  })
  await check('descarregar encerra o processo e recarregar traz de volta', async () => {
    // Um terminal só para isto: descarregar leva o histórico junto, e as próximas verificações usam o dos outros
    const id = await store(`s.addTerminal({ title: 'Descarga', kind: 'shell', cwd: ${JSON.stringify(P('repo'))}, center: { x: 0, y: 3000 } })`)
    await waitFor(async () => ((await app.text('Descarga')) ?? '').includes('PS '), 15_000)
    const count = () => app.evaluate(`window.spacepart.workspace.running().then(r => Object.values(r).reduce((a, b) => a + b, 0))`)
    const before = await count()
    await store(`s.setUnloaded(['${id}'], true)`)
    const placeholder = await waitFor(() => app.evaluate(`Boolean(document.querySelector('.react-flow__node[data-id="${id}"] .term-unloaded'))`), 5000)
    const fewer = await waitFor(async () => (await count()) === before - 1, 5000)
    await store(`s.setUnloaded(['${id}'], false)`)
    const back = await waitFor(async () => ((await app.text('Descarga')) ?? '').includes('PS '), 15_000)
    await store(`s.removeNodes(['${id}'])`)
    return { ok: Boolean(placeholder && fewer && back), detail: `aviso ${Boolean(placeholder)} · processo saiu ${Boolean(fewer)} · voltou ${Boolean(back)}` }
  })
  await check('painel de uso: a barra de status grava os limites e o painel mostra limites e tokens', async () => {
    const resets = Math.floor(Date.now() / 1000) + 3 * 3600
    writeFileSync(
      P('status-line.json'),
      JSON.stringify({
        context_window: { used_percentage: 8 },
        rate_limits: { five_hour: { used_percentage: 29, resets_at: resets }, seven_day: { used_percentage: 39, resets_at: resets + 5 * 86400 } }
      })
    )
    await app.typeIn('Lead', `cls; Get-Content -Raw '${P('status-line.json')}' | spacepart status-line`)
    const printed = await app.waitText('Lead', 'semana 39%', 8000)
    await app.evaluate(`document.querySelector('.usage-button').click()`)
    const percents = await waitFor(async () => {
      const list = await app.evaluate(`[...document.querySelectorAll('.usage-limit__percent')].map(e => e.textContent).join(',')`)
      return list.includes('29%') && list.includes('39%') ? list : null
    }, 8000)
    // A soma dos tokens roda em outro processo e lê o histórico de verdade: nada sai do computador
    const summed = await waitFor(() => app.evaluate(`document.querySelector('.usage-pop') && !document.querySelector('.usage-pop__refresh--busy')`), 60_000, 500)
    await sleep(800)
    // As barras precisam aparecer de verdade: com altura, e preenchidas conforme a porcentagem
    const bars = await app.evaluate(`[...document.querySelectorAll('.usage-limit')].filter(l => l.textContent.includes('%')).every(l => {
      const [bar, fill] = [l.querySelector('.usage-bar').getBoundingClientRect(), l.querySelector('.usage-bar__fill').getBoundingClientRect()]
      return bar.height >= 5 && fill.width > 0 && fill.width < bar.width
    })`)
    await shot('painel-de-uso')
    await app.evaluate(`document.querySelector('.usage-button').click()`)
    const closed = await waitFor(() => app.evaluate(`!document.querySelector('.usage-pop')`), 3000)
    return { ok: Boolean(printed && percents && summed && closed && bars), detail: `barra de status ${Boolean(printed)} · limites ${percents ?? 'nenhum'} · barras visíveis ${bars} · somou ${Boolean(summed)} · fechou ${Boolean(closed)}` }
  })
  await check('borda viva em quem trabalha, e a mensagem viaja pelo cabo', async () => {
    await app.typeIn('Lead', `cls; 1..8 | % { echo trabalhando; Start-Sleep -Milliseconds 700 }`)
    const working = await waitFor(() => app.evaluate(`Boolean(document.querySelector('.term-node.is-working'))`), 8000)
    const path = await app.evaluate(`document.querySelector('.term-node.is-working') ? getComputedStyle(document.querySelector('.term-node.is-working'), '::after').offsetPath : ''`)
    const edge = await store(`s.edges[0] && [s.edges[0].source, s.edges[0].target]`)
    await store(`s.pulse('${edge[0]}', '${edge[1]}', 'mensagem de teste que viaja')`)
    const parcel = await waitFor(() => app.evaluate(`document.querySelector('.neon-edge__parcel text')?.textContent ?? ''`), 1000, 50)
    return { ok: Boolean(working) && /^(rect|inset)\(/.test(String(path)) && Boolean(parcel), detail: `trabalhando ${Boolean(working)} · caminho ${path} · etiqueta "${parcel}"` }
  })
  await check('dicas dos botões ficam dentro da janela e por cima da barra de seleção', async () => {
    const tipOf = async (selector) => {
      await app.evaluate(`document.dispatchEvent(new MouseEvent('mousedown'))`)
      await app.evaluate(`${selector}.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`)
      await waitFor(() => app.evaluate(`Boolean(document.querySelector('.tip-layer.is-placed'))`), 2000, 50)
      const tip = await app.evaluate(`(() => {
        const el = document.querySelector('.tip-layer.is-placed')
        if (!el) return null
        const r = el.getBoundingClientRect()
        return { text: el.textContent, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, onBody: el.parentElement === document.body, z: Number(getComputedStyle(el).zIndex) }
      })()`)
      await app.evaluate(`document.dispatchEvent(new MouseEvent('mousedown'))`)
      return tip
    }
    // Na beira esquerda, com o texto mais comprido da barra lateral
    const edge = await tipOf(`document.querySelector('.sidebar__footer [data-tip]')`)
    // Com algo selecionado, a dica da barra de cima cai em cima da barra de seleção
    const lead = await store(`s.nodes.find(n => n.data.title === 'Lead').id`)
    await store(`s.onNodesChange([{ type: 'select', id: '${lead}', selected: true }])`)
    await waitFor(() => app.evaluate(`Boolean(document.querySelector('.selection-bar'))`), 2000)
    const barZ = await app.evaluate(`Number(getComputedStyle(document.querySelector('.selection-bar')).zIndex)`)
    const over = await tipOf(`document.querySelector('.toolbar [data-tip]')`)
    await shot('dica-sobre-selecao')
    await store(`s.onNodesChange([{ type: 'select', id: '${lead}', selected: false }])`)
    const ok = edge?.inside && edge.onBody && over?.inside && over.onBody && over.z > barZ
    return { ok: Boolean(ok), detail: `beira: "${edge?.text}" dentro ${edge?.inside} · seleção: "${over?.text}" z ${over?.z} acima de ${barZ}` }
  })
  await check('a interface não sai do app ao tentar navegar', async () => {
    const before = await app.evaluate(`location.href`)
    await app.evaluate(`(location.href = 'data:text/html,fora', true)`)
    await sleep(500)
    const after = await app.evaluate(`location.href`)
    return { ok: before === after, detail: after.slice(0, 60) }
  })

  // ---------- Troca de workspace e agentes reais ----------
  await check('agentes abrem (Claude, OpenCode, Freebuff) e o ausente explica como instalar', async () => {
    await app.switchWorkspace('Agentes')
    // Cada agente tem o seu tempo para abrir (o OpenCode divide o banco de dados com outras
    // instâncias abertas e às vezes passa de 15 s): espera cada um mostrar algo, até 30 s
    const shown = (t) => async () => ((await app.text(t)) ?? '').trim().length > 0
    await Promise.all(['Claude', 'OpenCode', 'Freebuff', 'Codex'].map((t) => waitFor(shown(t), 30_000, 500)))
    await sleep(1000)
    const texts = Object.fromEntries(await Promise.all(['Claude', 'OpenCode', 'Freebuff', 'Codex'].map(async (t) => [t, (await app.text(t)) ?? ''])))
    const missing = (t) => texts[t].includes('não foi encontrado')
    const opened = ['Claude', 'OpenCode', 'Freebuff'].filter((t) => texts[t].trim() && !missing(t))
    return {
      ok: opened.length === 3 && missing('Codex'),
      detail: `abriram: ${opened.join(', ') || 'nenhum'}; Codex ${missing('Codex') ? 'mostra instalação' : 'sem aviso'}`
    }
  })
  await check('OpenCode abre com as instruções e o MCP do CodingParty', async () => {
    const file = P('perfil', 'mcp', 't-opencode.opencode.json')
    if (!existsSync(file)) return { ok: false, detail: 'sem configuração do OpenCode' }
    const config = JSON.parse(read(file))
    const briefing = read(config.instructions?.[0] ?? '')
    // O mesmo comando que o OpenCode usa para ligar o servidor MCP, falando com o app de verdade
    const list = execFileSync('cmd.exe', ['/d', '/c', 'opencode', 'mcp', 'list'], {
      cwd: P('proj'),
      env: { ...process.env, OPENCODE_CONFIG: file },
      encoding: 'utf8',
      timeout: 60_000
    }).replace(/\x1b\[[0-9;]*m/g, '')
    const connected = /spacepart\s+connected/.test(list)
    return {
      ok: briefing.includes('Você está rodando dentro do CodingParty') && connected,
      detail: `instruções ${briefing ? 'ok' : 'faltando'}; MCP ${connected ? 'conectado' : 'falhou'}`
    }
  })
  await check('canvas afastado: o nó continua o terminal, com etiqueta legível (sem cartões)', async () => {
    const cards = await app.evaluate(`document.querySelectorAll('.agent-card').length`)
    const far = await app.evaluate(`document.querySelector('.space').classList.contains('is-far')`)
    const tags = await app.evaluate(`[...document.querySelectorAll('.node-tag')].filter(t => getComputedStyle(t).display !== 'none').length`)
    const terms = await app.evaluate(`document.querySelectorAll('.react-flow__node .term-node .xterm').length`)
    // Letra da etiqueta no tamanho de leitura na tela (o tamanho compensa o zoom)
    const onScreen = await app.evaluate(`(() => {
      const tag = document.querySelector('.node-tag__title')
      return tag ? Math.round(tag.getBoundingClientRect().height * 10) / 10 : 0
    })()`)
    await shot('agentes-afastado')
    return {
      ok: cards === 0 && far && tags === 4 && terms === 4 && onScreen >= 13 && onScreen <= 20,
      detail: `${cards} cartões, afastado ${far}, ${tags} etiquetas, ${terms} terminais, etiqueta de ${onScreen}px na tela`
    }
  })
  await check('OpenCode estreito avisa e se alarga com um clique', async () => {
    // Estreito de propósito: em 480px não cabem as 80 colunas de que o OpenCode precisa
    await store(`s.setNodeWidth('t-opencode', 480)`)
    const sel = `.react-flow__node[data-id="t-opencode"] .narrow-chip`
    const warned = await waitFor(() => app.evaluate(`!!document.querySelector('${sel}')`), 10_000)
    const before = await store(`s.nodes.find(n => n.id === 't-opencode').width`)
    await app.evaluate(`document.querySelector('${sel}')?.click()`)
    const gone = await waitFor(() => app.evaluate(`!document.querySelector('${sel}')`), 10_000)
    const after = await store(`s.nodes.find(n => n.id === 't-opencode').width`)
    return { ok: Boolean(warned) && Boolean(gone) && after > before, detail: `${before}px → ${after}px` }
  })
  await check('visão de conversa mostra a conversa do Claude Code formatada', async () => {
    // Conversa de exemplo no lugar onde este Claude Code gravaria a dele (ele já terminou de
    // abrir e nunca recebe mensagem, então não mexe no arquivo); apagada no fim
    const sid = JSON.parse(read(P('perfil', 'sessoes-claude.json')) || '{}')['t-claude']
    const dir = join(homedir(), '.claude', 'projects', P('proj').replace(/[^a-zA-Z0-9]/g, '-'))
    mkdirSync(dir, { recursive: true })
    const at = new Date().toISOString()
    const row = (o) => JSON.stringify({ ...o, timestamp: at })
    writeFileSync(
      join(dir, `${sid}.jsonl`),
      [
        row({ type: 'user', message: { role: 'user', content: 'Faça a tabela.' } }),
        row({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'u1', name: 'Bash', input: { command: 'ls' } }] } }),
        row({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'u1', content: 'resultado-ls' }] } }),
        row({ type: 'assistant', message: { content: [{ type: 'text', text: '| A | B |\n|---|---|\n| **1** | 2 |\n\n<img src=x onerror="window.__xss=1">' }] } })
      ].join('\n')
    )
    try {
      await app.evaluate(`document.querySelector('.react-flow__node[data-id="t-claude"] button[title^="Ver como conversa"]').click()`)
      const shown = await waitFor(() => app.evaluate(`!!document.querySelector('.chat-md table td strong')`), 8000)
      await app.evaluate(`document.querySelector('.chat-tool__head').click()`)
      await sleep(300)
      const tool = await app.evaluate(`document.querySelector('.chat-tool__result')?.textContent`)
      const safe = await app.evaluate(`window.__xss === undefined && !document.querySelector('.chat-md img[onerror]')`)
      await app.evaluate(`document.querySelector('.react-flow__node[data-id="t-claude"] button[title="Voltar ao terminal"]').click()`)
      await sleep(400)
      const back = await app.evaluate(`getComputedStyle(document.querySelector('[data-terminal-id="t-claude"]')).display !== 'none'`)
      return { ok: Boolean(shown) && tool === 'resultado-ls' && safe && back, detail: `tabela ${Boolean(shown)}, ferramenta ${tool === 'resultado-ls'}, sem script ${safe}, terminal de volta ${back}` }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  await check('voltar ao workspace mostra o histórico do terminal', async () => {
    await app.switchWorkspace('Principal')
    return app.waitText('Lead', 'repo', 8000)
  })
  await check('modo foco abre o terminal grande, com histórico, e volta', async () => {
    await store(`s.setFocused('t-dev')`)
    await sleep(800)
    const open = await app.evaluate(`!!document.querySelector('.focus-view [data-terminal-id="t-dev"]')`)
    // O mesmo processo: o histórico aparece e o que se digita lá chega ao shell
    const history = await waitFor(async () => (await app.text('Dev'))?.includes('PONG-dev'), 5000)
    await app.evaluate(`document.querySelector('.focus-view .xterm-helper-textarea').focus()`)
    await app.type('echo FOCO-OK')
    await app.enter()
    const typed = await waitFor(async () => (await app.text('Dev'))?.includes('FOCO-OK'), 5000)
    await shot('modo-foco')
    await app.shortcut('F', 'KeyF', 70)
    await sleep(800)
    const closed = await app.evaluate(`!document.querySelector('.focus-view') && !!document.querySelector('.react-flow__node[data-id="t-dev"] .xterm')`)
    return { ok: open && Boolean(history) && Boolean(typed) && closed, detail: `abriu ${open}, histórico ${Boolean(history)}, digitou ${Boolean(typed)}, voltou ${closed}` }
  })
  await check('Mesa: o grupo abre em grade, em tamanho real, e o terminal funciona lá', async () => {
    await app.evaluate(`document.querySelector('.react-flow__node[data-id="g-equipe"] .group-node__mesa').click()`)
    const open = await waitFor(() => app.evaluate(`document.querySelectorAll('.mesa .mesa-pane .xterm').length === 2`), 6000)
    await sleep(700)
    // Sem o zoom do canvas: o terminal tem na tela o tamanho que tem de verdade
    const scale = await app.evaluate(`(() => {
      const el = document.querySelector('.mesa [data-pane-id="t-ana"] .xterm-screen')
      return Math.round((el.getBoundingClientRect().width / el.offsetWidth) * 100) / 100
    })()`)
    const away = await app.evaluate(`!!document.querySelector('.react-flow__node[data-id="t-ana"] .term-node__away')`)
    await app.evaluate(`document.querySelector('.mesa [data-pane-id="t-bia"] .xterm-helper-textarea').focus()`)
    await app.type('echo MESA-OK')
    await app.enter()
    const typed = await waitFor(async () => (await app.text('Bia'))?.includes('MESA-OK'), 5000)
    // Lado a lado: os dois painéis na mesma altura, cada um com metade da largura
    const side = await app.evaluate(`(() => {
      const [a, b] = ['t-ana', 't-bia'].map(id => document.querySelector('.mesa [data-pane-id="' + id + '"]').getBoundingClientRect())
      return Math.abs(a.top - b.top) < 2 && Math.abs(a.width - b.width) < 4 && a.width > 400
    })()`)
    await shot('mesa')
    return {
      ok: Boolean(open) && scale === 1 && away && Boolean(typed) && side,
      detail: `abriu ${Boolean(open)}, escala ${scale}, aviso no mapa ${away}, digitou ${Boolean(typed)}, lado a lado ${side}`
    }
  })
  await check('Mesa: arranjo em linhas, divisória e painel sozinho', async () => {
    await app.evaluate(`document.querySelector('.mesa__layout[title="Linhas"]').click()`)
    await sleep(700)
    const stacked = await app.evaluate(`(() => {
      const [a, b] = ['t-ana', 't-bia'].map(id => document.querySelector('.mesa [data-pane-id="' + id + '"]').getBoundingClientRect())
      return b.top > a.bottom - 2 && Math.abs(a.left - b.left) < 2
    })()`)
    // Divisória: arrasta 120px para baixo e o de cima cresce
    const gutter = await app.rect(`document.querySelector('.mesa__gutter--h')`)
    const before = await app.rect(`document.querySelector('.mesa [data-pane-id="t-ana"]')`)
    const mid = { x: gutter.x + gutter.w / 2, y: gutter.y + gutter.h / 2 }
    await app.drag(mid, { x: mid.x, y: mid.y + 120 })
    await sleep(300)
    const after = await app.rect(`document.querySelector('.mesa [data-pane-id="t-ana"]')`)
    const grew = after.h > before.h + 100
    // Painel sozinho (Ctrl+Shift+F com o cursor nele) e de volta
    await app.evaluate(`document.querySelector('.mesa [data-pane-id="t-ana"] .xterm-helper-textarea').focus()`)
    await app.shortcut('F', 'KeyF', 70)
    await sleep(600)
    const max = await store(`s.mesa?.max`)
    const hidden = await app.evaluate(`getComputedStyle(document.querySelector('.mesa [data-pane-id="t-bia"]')).visibility === 'hidden'`)
    await app.shortcut('F', 'KeyF', 70)
    await sleep(500)
    const back = await store(`s.mesa?.max === null`)
    await shot('mesa-linhas')
    return {
      ok: stacked && grew && max === 't-ana' && hidden && back,
      detail: `empilhados ${stacked}, divisória ${Math.round(before.h)}→${Math.round(after.h)}px, sozinho ${max}, outro escondido ${hidden}, voltou ${back}`
    }
  })
  await check('Mesa: Ctrl+Shift+M volta ao mapa e os terminais voltam aos nós', async () => {
    await app.shortcut('M', 'KeyM', 77)
    const closed = await waitFor(() => app.evaluate(`!document.querySelector('.mesa')`), 4000)
    await sleep(500)
    const back = await app.evaluate(`['t-ana', 't-bia'].every(id => !!document.querySelector('.react-flow__node[data-id="' + id + '"] .xterm'))`)
    const kept = await waitFor(async () => (await app.text('Bia'))?.includes('MESA-OK'), 4000)
    // A mesa lembra o arranjo do grupo
    const saved = await app.evaluate(`Object.keys(localStorage).filter(k => k.startsWith('spacepart.mesa.')).map(k => JSON.parse(localStorage.getItem(k)).layout).join(',')`)
    return {
      ok: Boolean(closed) && back && Boolean(kept) && saved.includes('linhas'),
      detail: `fechou ${Boolean(closed)}, nós de volta ${back}, histórico ${Boolean(kept)}, arranjo guardado ${saved}`
    }
  })
  await check('arquivo solto no canvas vira nó com prévia; no terminal, digita o caminho', async () => {
    writeFileSync(P('proj', 'leia.md'), '# Leia\nconteudo-do-arquivo')
    const drop = async (x, y, files) => {
      const data = { items: [], files, dragOperationsMask: 1 }
      for (const type of ['dragEnter', 'dragOver', 'drop']) await app.send('Input.dispatchDragEvent', { type, x, y, data })
    }
    const pane = await app.rect(`document.querySelector('.react-flow__pane')`)
    await drop(pane.x + 140, pane.y + pane.h - 140, [P('proj', 'leia.md')])
    const node = await waitFor(() => store(`s.nodes.find(n => n.type === 'file')?.data.title`), 5000)
    const preview = await waitFor(() => app.evaluate(`document.querySelector('.file-node__text')?.textContent.includes('conteudo-do-arquivo')`), 5000)
    const term = await app.rect(`document.querySelector('[data-terminal-id="t-dev"]')`)
    await drop(term.x + term.w / 2, term.y + term.h / 2, [P('proj', 'leia.md')])
    const typed = await app.waitText('Dev', 'leia.md', 5000)
    // Limpa a linha onde o caminho foi digitado (Ctrl+C sem seleção cancela a linha no PowerShell)
    await app.focusTerm('Dev')
    await app.key('c', 'KeyC', 67, 2)
    await sleep(500)
    // Ligado a um agente, aparece no spacepart list dele
    const fileId = await store(`s.nodes.find(n => n.type === 'file').id`)
    await store(`s.link('${fileId}', 't-dev')`)
    await sleep(400)
    await app.typeIn('Dev', 'spacepart list')
    const listed = await app.waitText('Dev', 'Arquivos ligados a você', 8000)
    await store(`s.removeNodes(['${fileId}'])`)
    return { ok: node === 'leia.md' && Boolean(preview) && Boolean(typed) && Boolean(listed), detail: `nó ${node}, prévia ${Boolean(preview)}, caminho no terminal ${Boolean(typed)}, no list ${Boolean(listed)}` }
  })
  await check('Configurações trocam o tema e a cor de destaque (e guardam a escolha)', async () => {
    const bg = () => app.evaluate(`getComputedStyle(document.querySelector('.app__main')).backgroundColor`)
    // Fundo do botão principal da barra de ferramentas: segue a cor de destaque
    const accent = () => app.evaluate(`getComputedStyle(document.querySelector('.toolbar__button--primary')).backgroundColor`)
    const pick = async (selector) => {
      await app.evaluate(`document.querySelector('${selector}').click()`)
      await sleep(400)
    }
    await store(`s.setSettingsOpen(true)`)
    await sleep(400)
    const grafite = await bg()
    const branco = await accent()
    await pick('[data-accent-id="vermelho"]')
    const vermelho = await accent()
    await shot('tema-grafite-vermelho')
    await pick('[data-theme-id="preto"]')
    const preto = await bg()
    await pick('[data-theme-id="claro"]')
    const claro = await bg()
    const claroVermelho = await accent()
    await shot('tema-claro')
    const saved = JSON.parse(read(P('perfil', 'settings.json'))).prefs
    await pick('[data-theme-id="grafite"]')
    await pick('[data-accent-id="branco"]')
    await store(`s.setSettingsOpen(false)`)
    const back = (await bg()) === grafite && (await accent()) === branco
    return {
      ok:
        grafite === 'rgb(26, 26, 29)' &&
        preto === 'rgb(0, 0, 0)' &&
        branco === 'rgb(242, 242, 243)' &&
        vermelho === 'rgb(229, 72, 77)' &&
        new Set([preto, grafite, claro]).size === 3 &&
        claroVermelho === 'rgb(198, 42, 47)' &&
        saved?.theme === 'claro' &&
        saved?.accent === 'vermelho' &&
        back,
      detail: `fundo ${grafite} · ${preto} · ${claro}; destaque ${branco} → ${vermelho} (claro ${claroVermelho}); salvo ${saved?.theme}/${saved?.accent}; voltou ${back}`
    }
  })

  // ---------- Canvas: equipe pronta, regente, desenhos ----------
  await app.switchWorkspace('Canvas')
  await check('atualização: confere antes de abrir, e Sobre mostra a versão nova e o criador', async () => {
    const atStart = read(P('perfil', 'logs', 'spacepart.log')).includes('Atualização 9.9.9 disponível: depois')
    await store(`s.setSettingsOpen(true)`)
    await sleep(400)
    const creator = await app.evaluate(`document.querySelector('.about__creator')?.textContent ?? ''`)
    const link = await app.evaluate(`document.querySelector('.about__creator a')?.href ?? ''`)
    await app.evaluate(`[...document.querySelectorAll('.about .button')].find(b => b.textContent.includes('Procurar'))?.click()`)
    const found = await waitFor(() => app.evaluate(`document.querySelector('.about .field__hint')?.textContent ?? ''`), 10_000)
    await app.evaluate(`document.querySelector('.about')?.scrollIntoView()`)
    await shot('sobre')
    await store(`s.setSettingsOpen(false)`)
    return {
      ok: atStart && creator.includes("Barney'Dev") && link.startsWith('https://lowrender.xyz') && String(found).includes('9.9.9'),
      detail: `no início ${atStart}, criador "${creator}", link ${link}, procurar: ${found}`
    }
  })
  await check('primeiros passos: lista os agentes, o Node.js e o Git, com o que está instalado', async () => {
    await store(`s.setOnboardingOpen(true)`)
    const rows = await waitFor(() => app.evaluate(`document.querySelectorAll('.setup-row__mark.is-ok, .setup-row__mark.is-missing').length`), 8000)
    const names = await app.evaluate(`[...document.querySelectorAll('.setup-row__name')].map(e => e.textContent).join(', ')`)
    const credit = await app.evaluate(`document.querySelector('.onboarding__by')?.textContent ?? ''`)
    await shot('primeiros-passos')
    await store(`s.setOnboardingOpen(false)`)
    return {
      ok: rows >= 6 && /Claude Code/.test(names) && /Node\.js/.test(names) && /Git/.test(names) && credit.includes("Barney'Dev"),
      detail: `${rows} itens conferidos: ${names}`
    }
  })
  await check('geração de imagens: a janela de instalar mostra os modelos e o tamanho', async () => {
    await store(`s.openImageSetup()`)
    await sleep(500)
    const models = await app.evaluate(`[...document.querySelectorAll('.image-setup__model-name')].map(e => e.textContent).join(' | ')`)
    const hint = await app.evaluate(`document.querySelector('.image-setup .field__hint')?.textContent ?? ''`)
    await shot('instalar-imagens')
    await store(`s.closeImageSetup()`)
    return { ok: models.includes('MeinaMix') && models.includes('AbsoluteReality') && /GB/.test(hint), detail: `${models}; ${hint.slice(0, 90)}` }
  })
  await check('equipe pronta cria grupo, agentes e ligações', async () => {
    await app.evaluate(`document.querySelector('.choice--primary').click()`)
    await sleep(400)
    await app.evaluate(`[...document.querySelectorAll('.teams2__card')].find(c => c.textContent.startsWith('Dupla')).click()`)
    // Todos como Codex, depois só o Programador como OpenCode
    await pickAgent('Mesmo agente para todos', 'Codex')
    await sleep(200)
    await pickAgent('Tipo de Programador', 'OpenCode')
    await sleep(200)
    await shot('equipe-por-agente')
    await app.evaluate(`document.querySelector('.dialog button[type=submit]').click()`)
    await sleep(1500)
    const counts = await store(`[s.nodes.filter(n => n.type === 'frame').length, s.nodes.filter(n => n.type === 'terminal').length, s.edges.length].join(',')`)
    const kinds = await store(`s.nodes.filter(n => n.type === 'terminal').map(n => n.data.title + ':' + n.data.kind).join(',')`)
    return { ok: counts === '1,2,1' && kinds === 'Líder:codex,Programador:opencode', detail: `grupos, terminais, ligações = ${counts}; ${kinds}` }
  })
  await check('regente entra ligado a todos do grupo', async () => {
    await app.evaluate(`document.querySelector('.group-node__action').click()`)
    await sleep(800)
    const r = await store(`[s.nodes.some(n => n.data.roleId === 'regente'), s.edges.length].join(',')`)
    return { ok: r === 'true,3', detail: r }
  })
  await check('desenhos: retângulo, seta, caneta e texto', async () => {
    const pane = await app.rect(`document.querySelector('.react-flow')`)
    const x0 = pane.x + 110
    // Abaixo das pílulas flutuantes do alto (o canvas ocupa a janela toda)
    const y0 = pane.y + 80
    const tool = async (i) => {
      if (await app.evaluate(`!!document.querySelector('.draw-tools--collapsed')`)) {
        await app.evaluate(`document.querySelector('.draw-tools--collapsed button').click()`)
      }
      await sleep(200)
      await app.evaluate(`[...document.querySelectorAll('.draw-tools__button')][${i}].click()`)
      await sleep(250)
    }
    await tool(1)
    // O que estiver sob o mouse no começo do arrasto (para diagnosticar se algo cobrir o canvas)
    const under = await app.evaluate(`document.elementFromPoint(${x0}, ${y0})?.className`)
    await app.drag({ x: x0, y: y0 }, { x: x0 + 120, y: y0 + 50 })
    await sleep(200)
    await tool(3)
    await app.drag({ x: x0 + 150, y: y0 + 25 }, { x: x0 + 250, y: y0 + 25 })
    await tool(4)
    await app.drag({ x: x0 + 280, y: y0 + 40 }, { x: x0 + 380, y: y0 + 40 }, 14, (t) => ({ x: x0 + 280 + 100 * t, y: y0 + 40 - Math.sin(t * 6.28) * 18 }))
    await app.key('Escape', 'Escape', 27)
    await tool(5)
    await app.click(x0 + 420, y0 + 10)
    await sleep(300)
    await app.type('Texto ok')
    await app.evaluate(`document.activeElement.blur()`)
    await sleep(300)
    const shapes = await store(`s.nodes.filter(n => n.type === 'shape').map(n => n.data.shape).join(',')`)
    await shot('canvas')
    const ok = shapes === 'rect,arrow,pen,text'
    return { ok, detail: ok ? shapes : `${shapes} (sob o mouse no retângulo: ${under})` }
  })

  // ---------- Partituras ----------
    const setSelect = (selector, value) =>
    app.evaluate(`(() => {
      const s = document.querySelector(${JSON.stringify(selector)})
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)})
      s.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
  const dropFile = async (file) => {
    const pane = await app.rect(`document.querySelector('.react-flow__pane')`)
    const data = { items: [], files: [file], dragOperationsMask: 1 }
    for (const type of ['dragEnter', 'dragOver', 'drop']) await app.send('Input.dispatchDragEvent', { type, x: pane.x + 60, y: pane.y + 60, data })
  }
  await check('galeria: partitura cria equipe com quadro, responsáveis e comando', async () => {
    await store(`s.setTeamsDialogOpen(true)`)
    await sleep(500)
    await app.evaluate(`[...document.querySelectorAll('.teams2__card')].find(c => c.textContent.includes('Cérebro econômico')).click()`)
    await sleep(300)
    // Shells no lugar dos agentes: nada é aberto nem gasta tokens
    for (const name of ['Cérebro', 'Programador', 'Testador']) await pickAgent(`Tipo de ${name}`, 'Shell')
    await sleep(200)
    await app.evaluate(`document.querySelector('.dialog button[type=submit]').click()`)
    await sleep(1500)
    const r = await store(`(() => {
      const board = s.nodes.find(n => n.type === 'board' && n.data.title === 'Entregas')
      const owner = (name) => s.nodes.find(n => n.id === board?.data.stages.find(x => x.name === name)?.owner)?.data.title
      return { prog: owner('Programar'), test: owner('Testar'), comandas: s.edges.filter(e => e.data?.kind === 'comanda').length, plano: s.nodes.some(n => n.type === 'note' && n.data.title === 'Plano') }
    })()`)
    // Nomes ganham número quando já existe um igual no workspace (Programador 2)
    return { ok: /^Programador/.test(r.prog ?? '') && /^Testador/.test(r.test ?? '') && r.comandas === 2 && r.plano, detail: JSON.stringify(r) }
  })
  await check('exportar grupo como partitura e abrir de volta (papel diferente entra com outro nome)', async () => {
    mkdirSync(P('partituras'), { recursive: true })
    const groupId = await store(`s.nodes.find(n => n.type === 'frame' && n.data.title.startsWith('Cérebro econômico')).id`)
    await store(`s.setPartituraExport({ groupId: '${groupId}' })`)
    await sleep(400)
    await app.evaluate(`document.querySelector('.dialog button[type=submit]').click()`)
    const file = await waitFor(() => (existsSync(P('partituras', 'Cérebro econômico.spacepart')) ? P('partituras', 'Cérebro econômico.spacepart') : ''), 5000)
    await store(`s.setPartituraExport(null)`)
    const saved = JSON.parse(read(file) || '{}')
    const exported = `${saved.equipe?.members?.length} agentes, ${saved.equipe?.extras?.length} itens, papéis ${(saved.papeis ?? []).map((p) => p.id).join('+')}`
    // Alguém mudou as instruções do Cérebro: ao abrir, entra como outro papel (o seu fica igual)
    const cerebro = saved.papeis.find((p) => p.id === 'cerebro')
    cerebro.instructions = 'Instruções alteradas por outra pessoa.'
    writeFileSync(P('partituras', 'alterada.spacepart'), JSON.stringify(saved))
    const before = await store(`s.nodes.filter(n => n.type === 'terminal').length`)
    await dropFile(P('partituras', 'alterada.spacepart'))
    const opened = await waitFor(() => app.evaluate(`document.querySelector('.dialog__title')?.textContent.startsWith('Abrir partitura')`), 5000)
    const status = await app.evaluate(`[...document.querySelectorAll('.partitura__role')].find(r => r.textContent.includes('Cérebro'))?.querySelector('.partitura__status')?.textContent`)
    await shot('partitura-abrir')
    await app.evaluate(`document.querySelector('.dialog button[type=submit]').click()`)
    await sleep(1500)
    const after = await store(`s.nodes.filter(n => n.type === 'terminal').length`)
    const roles = await store(`[s.roles.find(r => r.id === 'cerebro')?.instructions.startsWith('Você é o cérebro'), s.roles.some(r => r.id === 'cerebro-partitura' && r.instructions.startsWith('Instruções alteradas'))].join(',')`)
    const usesNew = await store(`s.nodes.some(n => n.type === 'terminal' && n.data.roleId === 'cerebro-partitura')`)
    return {
      ok: saved.equipe?.members?.length === 3 && Boolean(opened) && after - before === 3 && roles === 'true,true' && usesNew && /diferente/.test(status ?? ''),
      detail: `${exported}; aberta ${Boolean(opened)} (${status}); +${after - before} agentes; papéis ${roles}`
    }
  })
  await check('partitura inválida é recusada', async () => {
    writeFileSync(
      P('partituras', 'ruim.spacepart'),
      JSON.stringify({
        formato: 'spacepart-partitura',
        versao: 1,
        nome: 'Ruim',
        equipe: { members: [{ key: 'm0', title: 'A', kind: 'shell' }], extras: [{ key: 'x0', type: 'portal', data: { title: 'P', url: 'javascript:alert(1)' } }], links: [] },
        papeis: []
      })
    )
    const before = app.dialogs.length
    await dropFile(P('partituras', 'ruim.spacepart'))
    const warned = await waitFor(() => app.dialogs.slice(before).find((d) => d.includes('Não deu para abrir a partitura')), 5000)
    const noDialog = await app.evaluate(`!document.querySelector('.dialog__title')?.textContent.startsWith('Abrir partitura')`)
    return { ok: Boolean(warned) && noDialog, detail: warned ?? 'sem aviso' }
  })

  // ---------- Fluxo: ligações com significado, quadro de tarefas, papéis e equipes salvas ----------
  // Espera o terminal terminar de receber o que o app escreveu nele antes de digitar
  const settle = () => sleep(1500)
  await check('ligação de comando: o comandado só responde', async () => {
    await app.switchWorkspace('Fluxo')
    await waitFor(async () => ((await app.text('Prog')) ?? '').includes('PS '), 15_000)
    await app.typeIn('Prog', 'spacepart send Chefe "oi"')
    const blocked = await app.waitText('Prog', 'manda em você', 8000)
    await app.typeIn('Chefe', 'spacepart send Prog "# ordem-do-chefe"')
    await activityFor('t-prog', 'ordem-do-chefe')
    await settle()
    await app.typeIn('Prog', 'spacepart send Chefe "# resposta-ok"')
    const replied = await activityFor('t-chefe', 'resposta-ok')
    return { ok: Boolean(blocked) && Boolean(replied), detail: `bloqueou ${Boolean(blocked)}, respondeu ${Boolean(replied)}` }
  })
  await check('ligação só leitura: lê a nota, não escreve', async () => {
    await app.typeIn('Rev', 'spacepart note "tentativa"')
    const denied = await app.waitText('Rev', 'só de leitura', 8000)
    await app.typeIn('Rev', 'spacepart notes')
    const read = await app.waitText('Rev', 'não mexer', 8000)
    return { ok: Boolean(denied) && Boolean(read), detail: `escrita negada ${Boolean(denied)}, leitura ${Boolean(read)}` }
  })
  const boardTask = () => store(`s.nodes.find(n => n.id === 'q-quadro').data.tasks[0]`)
  await check('quadro: shell recebe tarefa manual e o fluxo respeita a tentativa', async () => {
    await app.typeIn('Chefe', 'spacepart tarefa nova "Pagina inicial" --detalhe "index simples"')
    const assigned = await waitFor(boardTask)
    if (!assigned || assigned.attempt.state !== 'manual') return false
    if (((await app.text('Prog')) ?? '').includes('Pagina inicial')) return false
    const done = `spacepart tarefa pronta 1 "index feito" --tentativa ${assigned.attempt.id}`
    await app.typeIn('Prog', done)
    const review = await waitFor(async () => {
      const t = await boardTask()
      return t.stage === 's-rev' && t
    })
    if (!review) return false
    await app.typeIn('Prog', done)
    const blocked = await app.waitText('Prog', 'outro responsável')
    await app.typeIn('Rev', `spacepart tarefa falhou 1 "falta o titulo" --tentativa ${review.attempt.id}`)
    const returned = await waitFor(async () => {
      const t = await boardTask()
      return t.stage === assigned.stage && t.attempt.id !== assigned.attempt.id
    })
    await shot('quadro')
    return Boolean(blocked && returned)
  })
  await check('arrastar no quadro abre outra tentativa', async () => {
    const before = await boardTask()
    if (!before) return false
    await store(`window.spacepart.bus.boardAction(s.workspaceId, 'q-quadro', { type: 'move', taskId: 1, stage: 's-rev' })`)
    return waitFor(async () => {
      const t = await boardTask()
      return t.stage === 's-rev' && t.attempt.id !== before.attempt.id
    })
  })
  await check('confete quando todas as tarefas do quadro chegam ao fim', async () => {
    const [wsId, board] = await Promise.all([store(`s.workspaceId`), store(`(() => { const b = s.nodes.find(n => n.type === 'board'); return { id: b.id, first: b.data.stages[0].id, last: b.data.stages.at(-1).id, next: b.data.nextId } })()`)])
    await app.evaluate(`window.spacepart.bus.boardAction('${wsId}', '${board.id}', { type: 'create', title: 'Festa', stage: '${board.first}' })`)
    await waitFor(() => store(`s.nodes.find(n => n.id === '${board.id}').data.tasks.some(t => t.id === ${board.next})`), 3000)
    await app.evaluate(`window.spacepart.bus.boardAction('${wsId}', '${board.id}', { type: 'move', taskId: 1, stage: '${board.last}' })`)
    await app.evaluate(`window.spacepart.bus.boardAction('${wsId}', '${board.id}', { type: 'move', taskId: ${board.next}, stage: '${board.last}' })`)
    const confetti = await waitFor(() => app.evaluate(`document.querySelectorAll('.confetti-piece').length > 0`), 3000, 30)
    await app.evaluate(`window.spacepart.bus.boardAction('${wsId}', '${board.id}', { type: 'remove', taskId: ${board.next} })`)
    return { ok: Boolean(confetti), detail: `confete ${Boolean(confetti)}` }
  })
  await check('papel com permissões vira bloqueio no OpenCode e nas instruções', async () => {
    await app.evaluate(`(async () => {
      const roles = window.__spacepart.store.getState().roles
      const auditor = { id: 'auditor', name: 'Auditor', color: '#ff4d7e', instructions: 'Audita.', permissions: { edit: false, web: false, admin: false } }
      await window.spacepart.roles.save([...roles, auditor])
      window.__spacepart.store.getState().setRoles([...roles, auditor])
    })()`)
    const id = await store(`s.addTerminal({ title: 'Auditor', kind: 'opencode', cwd: '', roleId: 'auditor', center: { x: 700, y: 1000 } })`)
    const file = P('perfil', 'mcp', `${id}.opencode.json`)
    await waitFor(() => existsSync(file), 15_000)
    const permission = JSON.parse(read(file) || '{}').permission ?? {}
    const briefing = read(P('perfil', 'instrucoes', `${id}.md`))
    const ok = permission.edit === 'deny' && permission.webfetch === 'deny' && permission.bash?.['*RunAs*'] === 'deny' && briefing.includes('Restrições do seu papel')
    await store(`s.removeNodes(['${id}'])`)
    return { ok, detail: JSON.stringify(permission) }
  })
  await check('equipe salva volta com quadro, responsável e ligação de comando', async () => {
    // Agrupa Chefe, Prog e o quadro e salva como equipe
    await store(`(() => {
      const st = window.__spacepart.store
      st.setState({ nodes: st.getState().nodes.map(n => ({ ...n, selected: ['t-chefe', 't-prog', 'q-quadro'].includes(n.id) })) })
      return st.getState().groupSelection()
    })()`)
    const groupId = await store(`s.nodes.find(n => n.type === 'frame').id`)
    await store(`s.setSaveTeamFrom('${groupId}')`)
    await sleep(400)
    await app.evaluate(`(() => {
      const i = document.querySelector('.dialog input')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Equipe do teste')
      i.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await sleep(200)
    await app.evaluate(`document.querySelector('.dialog button[type=submit]').click()`)
    await sleep(1500)
    await store(`s.setTeamsDialogOpen(true)`)
    await sleep(600)
    await app.evaluate(`[...document.querySelectorAll('.teams2__card')].find(c => c.textContent.includes('Equipe do teste')).click()`)
    await sleep(300)
    await app.evaluate(`document.querySelector('.dialog button[type=submit]').click()`)
    await sleep(1500)
    const r = await store(`(() => {
      const boards = s.nodes.filter(n => n.type === 'board')
      const nb = boards.find(b => b.id !== 'q-quadro')
      const owner = nb?.data.stages.find(x => x.name === 'Programar').owner
      return { boards: boards.length, dono: s.nodes.find(n => n.id === owner)?.data.title, comandas: s.edges.filter(e => e.data?.kind === 'comanda').length, tarefas: nb?.data.tasks.length }
    })()`)
    return { ok: r.boards === 2 && r.dono === 'Prog 2' && r.comandas === 2 && r.tarefas === 0, detail: JSON.stringify(r) }
  })

  // ---------- Bandas ----------
  const showInBand = async (id) => {
    await store(`s.setBandActive('b-banda', '${id}')`)
    await waitFor(() => app.evaluate(`!!document.querySelector('.band-node [data-terminal-id="${id}"] .xterm-helper-textarea')`), 5000)
    await sleep(600)
  }
  const typeInBand = async (id, line) => {
    await app.evaluate(`document.querySelector('.band-node [data-terminal-id="${id}"] .xterm-helper-textarea').focus()`)
    await app.type(line)
    await app.enter()
  }
  await check('banda abre com os membros dentro e mostra o ativo', async () => {
    await app.switchWorkspace('Banda')
    const hidden = await store(`s.nodes.filter(n => n.hidden).map(n => n.id).sort().join(',')`)
    const shown = await waitFor(() => app.evaluate(`!!document.querySelector('.band-node [data-terminal-id="t-b1"] .xterm')`), 8000)
    const list = await app.evaluate(`[...document.querySelectorAll('.band-member__name')].map(e => e.textContent).join(',')`)
    await shot('banda')
    return { ok: hidden === 't-b1,t-b2,t-b3' && Boolean(shown) && list === 'B1,B2,B3', detail: `escondidos ${hidden}; lista ${list}` }
  })
  await check('membro que não está à vista recebe mensagem (o processo dele roda)', async () => {
    await waitFor(async () => ((await app.text('Fora')) ?? '').includes('PS '), 15_000)
    await app.typeIn('Fora', 'spacepart send B3 "# chegou-no-b3"')
    await app.waitText('Fora', 'Mensagem enviada para B3', 8000)
    await sleep(1500)
    await showInBand('t-b3')
    return activityFor('t-b3', 'chegou-no-b3')
  })
  await check('ligação com a banda vale para todos os membros', async () => {
    await showInBand('t-b2')
    await typeInBand('t-b2', 'spacepart notes')
    return app.waitText('B2', 'regra-da-banda', 8000)
  })
  await check('painel da equipe lista os agentes por banda', async () => {
    await app.shortcut('E', 'KeyE', 69)
    await sleep(500)
    const names = await app.evaluate(`[...document.querySelectorAll('.team-panel__name')].map(e => e.textContent).join(',')`)
    await shot('painel-equipe')
    await app.shortcut('E', 'KeyE', 69)
    return { ok: names === 'B1,B2,B3,Fora', detail: names }
  })
  await check('spacepart banda: um agente cria uma banda', async () => {
    await app.typeIn('Fora', 'spacepart banda "Dupla" B1 B2')
    const bands = await waitFor(
      () => store(`s.nodes.filter(n => n.type === 'band').map(b => b.data.title + ':' + b.data.members.length).sort().join(',')`).then((r) => (r === 'Dupla:2,Trio:1' ? r : '')),
      8000
    )
    return { ok: Boolean(bands), detail: bands || (await store(`s.nodes.filter(n => n.type === 'band').map(b => b.data.title + ':' + b.data.members.length).join(',')`)) }
  })
  await check('desfazer a banda devolve os terminais ao canvas', async () => {
    for (const id of await store(`s.nodes.filter(n => n.type === 'band').map(n => n.id)`)) await store(`s.dissolveBand('${id}')`)
    await sleep(800)
    const r = await store(`[s.nodes.filter(n => n.type === 'band').length, s.nodes.filter(n => n.hidden).length, document.querySelectorAll('.react-flow__node-terminal').length].join(',')`)
    return { ok: r === '0,0,4', detail: `bandas, escondidos, terminais à vista = ${r}` }
  })

  // ---------- Economia e segurança ----------
  await check('trava de segurança: regras de administrador, registro e apagar', async () => {
    const outText = execFileSync(process.execPath, [join(appDir, 'tests', 'guard.test.cjs')], { encoding: 'utf8' }).trim()
    return { ok: outText.startsWith('todas as'), detail: outText }
  })
  await check('trava de segurança: comando arriscado espera a aprovação', async () => {
    const ask = (cmd) => `'{"tool_name":"Bash","tool_input":{"command":"${cmd}"},"cwd":"C:\\\\proj"}' | spacepart guard; "SAIDA=$LASTEXITCODE"`
    const answer = async (label) => {
      await waitFor(() => app.evaluate(`!!document.querySelector('.guard-card')`), 15_000)
      await app.evaluate(`[...document.querySelectorAll('.guard-card button')].find(b => b.textContent.startsWith(${JSON.stringify(label)})).click()`)
    }
    await app.typeIn('Fora', 'cls')
    await sleep(600)
    await app.typeIn('Fora', ask('Start-Process powershell -Verb RunAs'))
    await answer('Bloquear')
    const blocked = await app.waitText('Fora', 'SAIDA=2', 10_000)
    await app.typeIn('Fora', 'cls')
    await sleep(600)
    await app.typeIn('Fora', ask('reg delete HKCU\\\\\\\\Software\\\\\\\\X /f'))
    await answer('Permitir')
    const allowed = await app.waitText('Fora', 'SAIDA=0', 10_000)
    await app.typeIn('Fora', 'cls')
    await sleep(600)
    await app.typeIn('Fora', ask('npm run build'))
    const direct = await app.waitText('Fora', 'SAIDA=0', 10_000)
    const noCard = await app.evaluate(`!document.querySelector('.guard-card')`)
    return { ok: Boolean(blocked && allowed && direct) && noCard, detail: `bloqueou ${Boolean(blocked)}, permitiu ${Boolean(allowed)}, seguro direto ${Boolean(direct) && noCard}` }
  })
  await check('Claude Code e OpenCode abrem com a trava de segurança', async () => {
    const hook = JSON.parse(read(P('perfil', 'mcp', 't-claude.guard.json')) || '{}').hooks?.PreToolUse?.[0]?.hooks?.[0]
    const oc = JSON.parse(read(P('perfil', 'mcp', 't-opencode.opencode.json')) || '{}').permission?.bash ?? {}
    const ok = hook?.args?.includes('guard') && oc['*RunAs*'] === 'ask' && oc['reg delete*'] === 'ask'
    return { ok, detail: `gancho ${hook?.command} ${hook?.args?.at(-1)}; OpenCode ${Object.keys(oc).length} regras` }
  })
  await check('painel de economia mostra consumo e avisos', async () => {
    await store(`s.setUsage([{ id: 't-fora', kind: 'claude', tokens: 172000, percent: 86, handsOn: 5 }])`)
    await store(`s.setTerminalRole('t-fora', 'lider')`)
    await store(`s.setSidePanel('economy')`)
    await sleep(500)
    const rows = await app.evaluate(`document.querySelectorAll('.economy-row').length`)
    const alerts = await app.evaluate(`document.querySelectorAll('.economy-alert').length`)
    await shot('economia')
    await store(`s.setTerminalRole('t-fora', undefined)`)
    return { ok: rows === 1 && alerts === 2, detail: `${rows} agente medido, ${alerts} avisos` }
  })
  await check('painel do segundo cérebro lista as notas e põe uma no canvas', async () => {
    mkdirSync(P('cofre', 'Projetos'), { recursive: true })
    writeFileSync(P('cofre', 'Início.md'), '# Início')
    writeFileSync(P('cofre', 'Projetos', 'Diário.md'), 'registro-de-hoje')
    await store(`s.setPrefs({ secondBrainPath: ${JSON.stringify(P('cofre'))} })`)
    await store(`s.setSidePanel('brain')`)
    await waitFor(() => app.evaluate(`document.querySelectorAll('.brain-note').length === 2`), 8000)
    await app.evaluate(`[...document.querySelectorAll('.brain-note__head')].find(b => b.textContent.includes('Diário')).click()`)
    await waitFor(() => app.evaluate(`document.querySelector('.brain-note__preview')?.textContent === 'registro-de-hoje'`), 5000)
    await app.evaluate(`[...document.querySelectorAll('.brain-note__actions button')].find(b => b.textContent === 'Pôr no canvas').click()`)
    await sleep(500)
    const copied = await store(`s.nodes.find(n => n.type === 'note' && n.data.title === 'Diário')?.data.text`)
    const outside = await app.evaluate(`window.spacepart.brain.read('..\\\\perfil\\\\settings.json')`)
    await store(`s.setSidePanel(null)`)
    return { ok: copied === 'registro-de-hoje' && outside === '', detail: `copiada ${copied === 'registro-de-hoje'}, fora da pasta bloqueado ${outside === ''}` }
  })

  // ---------- Gerador de imagens (ComfyUI de mentira) ----------
  const capa = (expr) => store(`(d => ${expr})(s.nodes.find(n => n.id === 'i-capa').data)`)
  await check('gerador: o ComfyUI aparece conectado, com a placa e os modelos', async () => {
    await app.switchWorkspace('Imagens')
    const status = await waitFor(() => store(`s.comfy?.ok && s.comfy`), 8000)
    const label = await waitFor(() => app.evaluate(`document.querySelector('.gen-node__comfy.is-ok')?.textContent`), 5000)
    const options = await app.evaluate(`[...${app.nodeSel('Capa')}.querySelectorAll('.gen-node__select option')].map(o => o.value)`)
    return {
      ok: Boolean(status) && status.device === 'NVIDIA GeForce GTX 1660 Ti' && status.vramMB === 6144 && label === 'ComfyUI' && options.includes('outro.safetensors'),
      detail: `${status?.device} ${status?.vramMB} MB, modelos ${status?.checkpoints?.join(', ')}, rótulo ${label}`
    }
  })
  await check('gerador: o botão Gerar manda a receita e mostra a imagem no nó', async () => {
    await app.evaluate(`${app.nodeSel('Capa')}.querySelector('.gen-node__go').click()`)
    const running = await waitFor(() => app.evaluate(`!!${app.nodeSel('Capa')}.querySelector('.gen-node__progress')`), 3000)
    const images = await waitFor(() => capa('d.images.length === 1 && d.images'), 10_000)
    const shown = await waitFor(() => app.evaluate(`${app.nodeSel('Capa')}.querySelector('.gen-node__image')?.naturalWidth`), 5000)
    await shot('gerador')
    const w = comfy.prompts[0]?.workflow ?? {}
    const recipe = w['4']?.inputs.ckpt_name === 'modelo-teste.safetensors' && w['6']?.inputs.text === 'a lighthouse at dusk' &&
      w['10']?.inputs.stop_at_clip_layer === -2 &&
      w['7']?.inputs.text === 'blurry' && w['5']?.inputs.height === 768 && w['3']?.inputs.seed >= 0
    const saved = images && images[0].startsWith(P('perfil', 'imagens')) && existsSync(images[0]) && readFileSync(images[0]).equals(comfy.png)
    return {
      ok: Boolean(running) && recipe && saved && shown === 96,
      detail: `andamento ${Boolean(running)}, receita ${recipe}, arquivo ${saved ? 'salvo' : images?.[0]}, prévia ${shown}px`
    }
  })
  await check('spacepart gerar: o agente pede e recebe o caminho da imagem', async () => {
    await waitFor(async () => ((await app.text('Artista')) ?? '').includes('PS '), 15_000)
    await app.typeIn('Artista', `spacepart gerar Capa 'a red fox in the snow' --tamanho 768x512 --seed 42`)
    const queued = await app.waitText('Artista', 'Pedido enviado ao gerador Capa')
    // Enquanto gera: o agente está "esperando a imagem" e a ligação com o gerador corre
    const waiting = await waitFor(
      () => app.evaluate(`!!${app.nodeSel('Artista')}.querySelector('.status-dot--image') && !!document.querySelector('.neon-edge__flow')`),
      3000,
      100
    )
    const done = await waitFor(() => store(`s.activity.some(a => a.kind === 'image' && a.summary === 'imagem pronta' && a.toTitle === 'Artista')`), 15_000)
    const w = comfy.prompts[1]?.workflow ?? {}
    const recipe = w['6']?.inputs.text === 'a red fox in the snow' && w['5']?.inputs.width === 768 && w['3']?.inputs.seed === 42
    const node = await capa(`({ n: d.images.length, prompt: d.prompt, first: d.images[0] })`)
    return {
      ok: queued && waiting && done && recipe && node.n === 2 && node.prompt === 'a red fox in the snow' && existsSync(node.first),
      detail: `fila ${queued}, esperando ${waiting}, pronta ${done}, receita ${recipe}, ${node.n} imagens, prompt "${node.prompt}"`
    }
  })
  await check('spacepart gerar: gerador não ligado é recusado', async () => {
    await app.typeIn('Artista', `spacepart gerar Solto 'nada'`)
    const refused = await app.waitText('Artista', 'não está ligado a você')
    return { ok: refused && comfy.prompts.length === 2, detail: `${comfy.prompts.length} pedidos no ComfyUI` }
  })
  await check('spacepart gerar --modelo realista: o agente escolhe o modelo pelo estilo', async () => {
    await app.typeIn('Artista', 'spacepart list')
    const listed = await app.waitText('Artista', 'AbsoluteReality-teste.safetensors — realista')
    await app.typeIn('Artista', `spacepart gerar Capa 'portrait photo of an old fisherman' --modelo realista`)
    const ckpt = await waitFor(() => comfy.prompts[2]?.workflow['4']?.inputs.ckpt_name, 8000)
    await app.typeIn('Artista', `spacepart gerar Capa 'nada' --modelo inexistente`)
    const refused = await app.waitText('Artista', 'Não achei o modelo "inexistente"')
    return { ok: listed && ckpt === 'AbsoluteReality-teste.safetensors' && refused, detail: `lista ${listed}, modelo ${ckpt}, recusa ${refused}` }
  })
  await check('canvas afastado: gerador continua mostrando a imagem, sem cartão', async () => {
    // Afasta pelo botão da barra (80% → bem afastado)
    for (let i = 0; i < 3; i++) {
      await app.evaluate(`document.querySelector('.toolbar__icon[aria-label="Diminuir zoom"]').click()`)
      await sleep(350)
    }
    const cards = await app.evaluate(`document.querySelectorAll('.gen-card, .agent-card').length`)
    const img = await waitFor(() => app.evaluate(`!!${app.nodeSel('Capa')}?.querySelector('.gen-node__image')`), 5000)
    const far = await app.evaluate(`document.querySelector('.space').classList.contains('is-far')`)
    await shot('gerador-afastado')
    await app.evaluate(`document.querySelector('.toolbar__zoom').click()`)
    await sleep(400)
    return { ok: cards === 0 && Boolean(img) && far, detail: `${cards} cartões, imagem no nó ${Boolean(img)}, afastado ${far}` }
  })
  await check('gerador: com o ComfyUI fora do ar, o nó explica o que fazer', async () => {
    await store(`s.setPrefs({ comfyUrl: 'http://127.0.0.1:9' })`)
    await store(`s.refreshComfy(true)`)
    const off = await waitFor(() => app.evaluate(`${app.nodeSel('Solto')}.querySelector('.gen-node__comfy.is-off')?.textContent`), 8000)
    const help = await app.evaluate(`${app.nodeSel('Solto')}.querySelector('.gen-node__empty--help')?.textContent ?? ''`)
    await shot('gerador-sem-comfyui')
    await store(`s.setPrefs({ comfyUrl: ${JSON.stringify(comfyUrl)} })`)
    await store(`s.refreshComfy(true)`)
    return { ok: off === 'ComfyUI desligado' && help.includes('não respondeu'), detail: `${off}; ${help.slice(0, 80)}` }
  })

  // ---------- Remotos ----------
  await check('SSH, Docker e WSL iniciam com os argumentos certos', async () => {
    await app.switchWorkspace('Remotos')
    await waitFor(() => ['ssh', 'docker', 'wsl'].every((n) => existsSync(P('fakebin', `${n}-args.json`))), 15_000)
    const args = (n) => JSON.parse(read(P('fakebin', `${n}-args.json`)) || '{"args":[]}')
    const ssh = args('ssh').args
    const docker = args('docker').args
    const wsl = args('wsl')
    const ok =
      JSON.stringify(ssh) === JSON.stringify(['-t', 'leo@servidor', "cd '/srv/app' && exec claude"]) &&
      docker.slice(0, 4).join(' ') === 'exec -it web sh' &&
      wsl.args.slice(0, 7).join(' ') === '-d Ubuntu --cd /home/leo -- bash -lc' &&
      wsl.WSLENV.includes('SPACEPART_BIN/p')
    return { ok, detail: ok ? '' : JSON.stringify({ ssh, docker: docker.slice(0, 4), wsl: wsl.args.slice(0, 7) }) }
  })
  await check('nada é digitado sozinho nos agentes remotos', async () => {
    await sleep(3000)
    return { ok: !existsSync(P('fakebin', 'ssh-input.txt')) && !existsSync(P('fakebin', 'wsl-input.txt')) }
  })
  await check('primeira mensagem leva as instruções; remoto sem dica de resposta', async () => {
    await waitFor(async () => ((await app.text('Base')) ?? '').includes('PS '), 10_000)
    await app.typeIn('Base', `spacepart send Servidor 'oi servidor'`)
    // A mensagem pode chegar em pedaços: espera o fim dela
    const got = (await waitFor(() => {
      const t = read(P('fakebin', 'ssh-input.txt'))
      return t.includes('oi servidor') ? t : ''
    }, 10_000)) || read(P('fakebin', 'ssh-input.txt'))
    return {
      ok: got.includes('terminal remoto do CodingParty') && got.includes('[CodingParty] Mensagem de Base: oi servidor'),
      detail: got ? '' : `Base: ${((await app.text('Base')) ?? '').slice(-160)} | Servidor: ${((await app.text('Servidor')) ?? '').slice(-100)}`
    }
  })

  // ---------- Encaixe ao arrastar ----------
  // Arrasta a nota pelo título; antes de soltar, conta as guias de alinhamento na tela.
  // O primeiro movimento (1 px) só dá início ao arraste no React Flow: o resto vale inteiro.
  const dragNote = async (title, dx, dy, modifiers = 0, print) => {
    const header = await app.rect(`${app.nodeSel(title)}.querySelector('.node-title')`)
    const from = { x: header.x + header.w / 2, y: header.y + header.h / 2 }
    const start = { x: from.x + 1, y: from.y + 1 }
    const to = { x: start.x + dx, y: start.y + dy }
    const path = (t) => (t <= 1 / 16 ? start : { x: start.x + (dx * (t - 1 / 16) * 16) / 15, y: start.y + (dy * (t - 1 / 16) * 16) / 15 })
    return app.drag(from, to, 16, path, {
      modifiers,
      beforeRelease: async () => {
        await sleep(150)
        if (print) await shot(print)
        return app.evaluate(`document.querySelectorAll('.snap-guide').length`)
      }
    })
  }
  const notePos = (id) => store(`(({ x, y }) => ({ x, y }))(s.nodes.find(n => n.id === '${id}').position)`)
  await check('arrastar encaixa na borda de outro nó e mostra a guia', async () => {
    await app.switchWorkspace('Encaixe')
    // Solta a 5 px da borda esquerda de A (zoom 100%): encaixa em x = 0
    const guides = await dragNote('Caixa B', -495, 100, 0, 'encaixe-guias')
    await sleep(400)
    const b = await notePos('n-b')
    return { ok: b.x === 0 && b.y === 420 && guides > 0, detail: `B em ${b.x},${b.y}; ${guides} guias durante o arraste` }
  })
  await check('com Ctrl o arraste fica livre, sem encaixe', async () => {
    // A 4 px da borda: sem Ctrl voltaria para x = 0
    const guides = await dragNote('Caixa B', 4, 0, 2)
    await sleep(400)
    const b = await notePos('n-b')
    return { ok: Math.abs(b.x - 4) < 0.5 && b.y === 420 && guides === 0, detail: `B em ${b.x},${b.y}; ${guides} guias` }
  })

  // ---------- Mouse com zoom ----------
  // 70%: abaixo de 60% o terminal vira cartão
  // ---------- Desfazer, cópias e salvamento ----------
  await check('Ctrl+Z desfaz a nota criada e Ctrl+Y põe de volta', async () => {
    const notes = () => store(`s.nodes.filter(n => n.type === 'note').length`)
    const before = await notes()
    await store(`s.addNote({ x: 3000, y: 3000 })`)
    await sleep(700)
    await app.evaluate(`document.activeElement?.blur()`)
    await app.key('z', 'KeyZ', 90, 2)
    const undone = await waitFor(async () => (await notes()) === before, 3000)
    await app.key('y', 'KeyY', 89, 2)
    const redone = await waitFor(async () => (await notes()) === before + 1, 3000)
    // Seleção não vira passo: desfazer de novo tira a nota, não a seleção
    await store(`s.onNodesChange([{ type: 'select', id: s.nodes[0].id, selected: true }])`)
    await sleep(600)
    await app.key('z', 'KeyZ', 90, 2)
    const again = await waitFor(async () => (await notes()) === before, 3000)
    return { ok: Boolean(undone && redone && again), detail: `notas ${before} → +1 → desfez ${Boolean(undone)} → refez ${Boolean(redone)} → seleção ignorada ${Boolean(again)}` }
  })
  await check('salvamentos seguidos não falham nem deixam arquivos .tmp', async () => {
    await app.evaluate(`(() => { const s = window.__spacepart.store.getState(); for (let i = 0; i < 40; i++) window.spacepart.workspace.save(s.workspaceId, s.toFile()) })()`)
    await sleep(2000)
    const tmp = ps(`(Get-ChildItem -LiteralPath '${P('perfil', 'workspaces')}' -Filter *.tmp).Count`)
    const id = await store('s.workspaceId')
    const saved = JSON.parse(read(P('perfil', 'workspaces', `${id}.json`))).nodes.length
    const live = await store('s.nodes.length')
    return { ok: tmp === '0' && saved === live, detail: `${tmp} .tmp; ${saved} nós no disco, ${live} no canvas` }
  })
  await check('cópia de segurança do dia aparece e a janela lista ela', async () => {
    const backups = await app.evaluate(`window.spacepart.workspace.backups(window.__spacepart.store.getState().workspaceId)`)
    await store('s.setBackupsDialogOpen(true)')
    const listed = await waitFor(() => app.evaluate(`document.querySelectorAll('.backup-list__row').length`), 3000)
    await store('s.setBackupsDialogOpen(false)')
    return { ok: backups.length >= 1 && listed === backups.length, detail: `${backups.map((b) => `${b.name} (${b.nodes} itens)`).join(', ')}; ${listed} na janela` }
  })
  await check('ZCode aparece entre os agentes do novo terminal', async () => {
    await store('s.openNewAgentDialog()')
    const shown = await waitFor(() => app.evaluate(`document.querySelector('.dialog')?.innerText.includes('ZCode')`), 3000)
    await store('s.closeNewAgentDialog()')
    return { ok: Boolean(shown), detail: shown ? '' : 'não apareceu na janela' }
  })

  // ---------- Visual 0.6: barra lateral, seleção, andares, cabos e marca ----------
  await check('marca: a janela se chama CodingParty e o logo é o computador de festa', async () => {
    await app.switchWorkspace('Principal')
    const title = await app.evaluate('document.title')
    const logo = await app.evaluate(`!!document.querySelector('.sidebar__logo .logo__hat')`)
    return { ok: title === 'CodingParty' && logo, detail: `título ${title}, chapéu no logo ${logo}` }
  })
  await check('barra lateral: lista os workspaces e os agentes, e recolhe com Ctrl+Shift+S', async () => {
    const workspaces = await app.evaluate(`document.querySelectorAll('.sidebar__ws').length`)
    const listed = await store('s.workspaces.length')
    const agents = await app.evaluate(`document.querySelectorAll('.sidebar__agent').length`)
    const terminals = await store(`s.nodes.filter(n => n.type === 'terminal').length`)
    await app.shortcut('S', 'KeyS', 83)
    await sleep(400)
    const hidden = await app.evaluate(`!document.querySelector('.sidebar') && !!document.querySelector('.hud__expand')`)
    await app.shortcut('S', 'KeyS', 83)
    await sleep(400)
    const back = await app.evaluate(`!!document.querySelector('.sidebar')`)
    return {
      ok: workspaces === listed && agents === terminals && hidden && back,
      detail: `${workspaces}/${listed} workspaces, ${agents}/${terminals} agentes, recolheu ${hidden}, voltou ${back}`
    }
  })
  await check('ligações são cabos que pendem (curva com caimento)', async () => {
    const d = await app.evaluate(`document.querySelector('.neon-edge__line')?.getAttribute('d') ?? ''`)
    const nums = (d.match(/-?[\d.]+/g) ?? []).map(Number)
    // M sx,sy C c1x,c1y c2x,c2y tx,ty: os pontos de controle ficam abaixo das pontas
    const sags = nums.length === 8 && nums[3] > Math.min(nums[1], nums[7]) && nums[5] > Math.min(nums[1], nums[7])
    return { ok: d.includes('C') && sags, detail: d.slice(0, 80) || 'sem ligação' }
  })
  await check('seleção: a barra de ações aparece e "Arrumar em grade" alinha os nós', async () => {
    const ids = await store(`s.nodes.filter(n => n.type !== 'frame' && !n.hidden).slice(0, 2).map(n => n.id)`)
    if (ids.length < 2) return { ok: false, detail: 'menos de dois nós neste workspace' }
    // Separa os dois em alturas diferentes e seleciona
    await store(`s.setPositions(new Map([['${ids[0]}', { x: 0, y: 0 }], ['${ids[1]}', { x: 900, y: 260 }]]))`)
    await store(`s.onNodesChange(s.nodes.map(n => ({ type: 'select', id: n.id, selected: ${JSON.stringify(ids)}.includes(n.id) })))`)
    const bar = await waitFor(() => app.evaluate(`!!document.querySelector('.selection-bar')`), 3000)
    await app.evaluate(`document.querySelector('.selection-bar [aria-label="Arrumar em grade"]').click()`)
    await sleep(900)
    const ys = await store(`${JSON.stringify(ids)}.map(id => Math.round(s.nodes.find(n => n.id === id).position.y))`)
    await store(`s.onNodesChange(s.nodes.map(n => ({ type: 'select', id: n.id, selected: false })))`)
    const gone = await waitFor(() => app.evaluate(`!document.querySelector('.selection-bar')`), 3000)
    return { ok: Boolean(bar) && ys[0] === ys[1] && Boolean(gone), detail: `barra ${Boolean(bar)}, alturas ${ys.join(' e ')}, sumiu ao tirar a seleção ${Boolean(gone)}` }
  })
  await check('andares em 3D: abre com o térreo, e Esc fecha', async () => {
    await app.evaluate(`document.querySelector('.zoombar [aria-label="Andares em 3D"]').click()`)
    const planes = await waitFor(() => app.evaluate(`document.querySelectorAll('.floor-plane').length`), 4000)
    const ground = await app.evaluate(`[...document.querySelectorAll('.floor-plane__name')].some(e => e.textContent === 'Térreo')`)
    await sleep(700)
    await shot('andares-3d')
    await app.key('Escape', 'Escape', 27)
    const closed = await waitFor(() => app.evaluate(`!document.querySelector('.floors')`), 3000)
    return { ok: planes >= 1 && ground && Boolean(closed), detail: `${planes} andares, térreo ${ground}, fechou ${Boolean(closed)}` }
  })
  await check('Composer abre junto do terminal', async () => {
    const id = await store(`s.nodes.find(n => n.type === 'terminal' && !n.hidden)?.id`)
    await store(`s.openComposer('${id}')`)
    await sleep(500)
    const anchored = await app.evaluate(`document.querySelector('.composer')?.classList.contains('composer--anchored')`)
    await store('s.closeComposer()')
    return { ok: Boolean(anchored), detail: anchored ? '' : 'ficou no meio da tela' }
  })

  await check('com zoom de 70%, duplo clique seleciona a palavra certa', async () => {
    await app.switchWorkspace('Mouse')
    await waitFor(async () => ((await app.text('Alvo')) ?? '').includes('PS '), 10_000)
    await app.typeIn('Alvo', 'cls; "TAM $($Host.UI.RawUI.WindowSize.Width) $($Host.UI.RawUI.WindowSize.Height)"')
    const size = await waitFor(async () => /TAM (\d+) (\d+)/.exec((await app.text('Alvo')) ?? ''), 8000)
    if (!size) return { ok: false, detail: `sem o tamanho do terminal: ${JSON.stringify(((await app.text('Alvo')) ?? '').slice(-200))}` }
    const [cols, rows] = [Number(size[1]), Number(size[2])]
    await app.typeIn('Alvo', `cls; (' ' * 52) + 'ALVO'`)
    await app.waitText('Alvo', 'ALVO')
    await sleep(500)
    const screen = await app.rect(`${app.nodeSel('Alvo')}.querySelector('.xterm-screen')`)
    const x = screen.x + (screen.w / cols) * 53.5
    const y = screen.y + (screen.h / rows) * 0.5
    const hit = await app.evaluate(`document.elementFromPoint(${x}, ${y})?.className`)
    await app.click(x, y, 2)
    await sleep(300)
    await app.key('c', 'KeyC', 67, 2)
    await sleep(500)
    const copied = ps('Get-Clipboard -Raw')
    return { ok: copied === 'ALVO', detail: `copiado ${JSON.stringify(copied)}; ${cols}x${rows}; clique em "${hit}"` }
  })

  await check('tela inicial: volta pelo atalho, leva até o agente e troca de workspace', async () => {
    const open = () => app.evaluate(`!!document.querySelector('.dashboard')`)
    await app.shortcut('H', 'KeyH', 72)
    const opened = await waitFor(open, 3000)
    await app.evaluate(`document.querySelector('.dashboard__agent').click()`)
    const toAgent = await waitFor(async () => !(await open()), 3000)
    await app.evaluate(`document.querySelector('.sidebar__home').click()`)
    await waitFor(open, 3000)
    await waitFor(() => app.evaluate(`[...document.querySelectorAll('.dashboard__ws')].length === 9`), 5000)
    await app.evaluate(`[...document.querySelectorAll('.dashboard__ws')].find(b => b.textContent.includes('Canvas')).click()`)
    const switched = await waitFor(() => store(`s.name === 'Canvas' && !s.dashboardOpen`), 5000)
    // Nó criado pela paleta com a tela aberta nasce no canvas: a tela sai da frente
    await store('s.setDashboardOpen(true)')
    await waitFor(open, 3000)
    await store(`s.addNote({ x: 0, y: 0 })`)
    const leftForNote = await waitFor(async () => !(await open()), 3000)
    return {
      ok: Boolean(opened && toAgent && switched && leftForNote),
      detail: `abriu ${Boolean(opened)}, foi ao agente ${Boolean(toAgent)}, trocou ${Boolean(switched)}, saiu com nó novo ${Boolean(leftForNote)}`
    }
  })
} finally {
  await app.close()
  comfyServer.close()
  // Devolve o que estava na área de transferência: o texto, a imagem ou nada
  if (savedClipboard) ps(`Set-Clipboard -Value '${savedClipboard.replace(/'/g, "''")}'`)
  else if (existsSync(savedImage)) {
    ps(
      `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $i = [System.Drawing.Image]::FromFile('${savedImage}'); [System.Windows.Forms.Clipboard]::SetImage($i); $i.Dispose()`,
      true
    )
    rmSync(savedImage, { force: true })
  } else ps('Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::Clear()', true)
}

await check('log sem erros', async () => {
  const errors = read(P('perfil', 'logs', 'spacepart.log')).split('\n').filter((l) => l.includes('[ERRO]'))
  return { ok: errors.length === 0, detail: errors.slice(0, 2).join(' | ').slice(0, 200) }
})

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length} de ${results.length} verificações passaram.${keep ? ` Arquivos em ${ROOT}` : ''}`)
if (!keep && failed.length === 0) rmSync(ROOT, { recursive: true, force: true })
else if (failed.length) console.log(`Prints e arquivos de teste ficaram em ${ROOT}`)
process.exitCode = failed.length ? 1 : 0
