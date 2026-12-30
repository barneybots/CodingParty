// Mede abertura, memória, troca de aba e fluidez com 12 agentes de mentira escrevendo ao mesmo tempo.
//   node tests/e2e/medir.mjs [pasta do app a medir]     (depois de npm run build)
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launch, sleep, waitFor } from './app.mjs'
import { appDir, newWorld } from './mundo.mjs'

const dir = process.argv[2] ? resolve(process.argv[2]) : appDir
const world = newWorld({ agents: ['claude'] })
const ids = Array.from({ length: 12 }, (_, i) => `t-agente${i}`)
// Um projeto da versão 1.1, que as duas versões abrem
mkdirSync(world.at('perfil', 'workspaces'), { recursive: true })
writeFileSync(world.at('perfil', 'workspaces', 'ws-doze.json'), JSON.stringify({
  version: 1, name: 'Doze', viewport: { x: 0, y: 0, zoom: 0.6 }, edges: [], settings: { lastCwd: world.at('loja') },
  nodes: ids.map((id, i) => ({ id, type: 'terminal', position: { x: (i % 4) * 480, y: Math.floor(i / 4) * 360 }, width: 460, height: 340, data: { title: `A${i}`, kind: 'claude', cwd: world.at('loja') } }))
}))
writeFileSync(world.at('perfil', 'settings.json'), JSON.stringify({ closeChoiceSeen: true, lastWorkspace: 'ws-doze', prefs: { onboardingDone: true, comfyAutoStart: false, language: 'pt' } }))

const began = Date.now()
const app = await launch({
  appDir: dir, profileDir: world.at('perfil'), stderrFile: world.at('erros.txt'),
  env: { USERPROFILE: world.at('casa'), Path: `${world.at('bin')};${process.env.Path ?? process.env.PATH}`, SPACEPART_UPDATE_URL: 'http://127.0.0.1:9/' }
})
const S = 'window.__spacepart.store.getState()'
const result = {}
try {
  await waitFor(() => app.evaluate(`document.querySelectorAll('button').length > 3`).catch(() => false), 30_000, 30)
  result['abrir (s)'] = (Date.now() - began) / 1000
  // O nome do projeto, na tela inicial das duas versões
  await waitFor(async () => {
    if (await app.evaluate(`${S}.nodes.length >= 12`)) return true
    const at = await app.evaluate(`(() => { const el = [...document.querySelectorAll('button, span, div')].filter((el) => el.offsetParent && /^\\W*(Doze|continuar em Doze)/i.test(el.textContent.trim())).at(-1); const r = el?.getBoundingClientRect(); return r && { x: r.left + 10, y: r.top + r.height / 2 } })()`)
    if (at) await app.click(at.x, at.y)
    await sleep(3000)
  }, 20_000)
  result.agentes = await app.evaluate(`${S}.nodes.filter((n) => n.type === 'terminal').length`)
  await waitFor(() => world.opened().length >= 12, 40_000)
  result.abertos = world.opened().length
  if (await app.evaluate(`!!document.querySelector('.cp-app')`)) await app.evaluate(`${S}.setView({ tab: 'team', tabs: ['console', 'team', 'board'] })`)
  await sleep(4000)
  const memory = () => {
    const list = JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | Select ProcessId,ParentProcessId,Name,WorkingSetSize | ConvertTo-Json -Compress'], { encoding: 'utf8', maxBuffer: 2e7 }))
    const mine = new Set([app.child.pid])
    for (let size = 0; size !== mine.size;) {
      size = mine.size
      for (const one of list) if (mine.has(one.ParentProcessId)) mine.add(one.ProcessId)
    }
    return Math.round(list.filter((one) => mine.has(one.ProcessId) && /electron|codingparty/i.test(one.Name)).reduce((sum, one) => sum + one.WorkingSetSize, 0) / 1048576)
  }
  result['memória parado (MB)'] = memory()
  // Quadros desenhados por segundo e a maior travada, enquanto os 12 escrevem
  await app.evaluate(`${JSON.stringify(ids)}.forEach((id) => window.spacepart.pty.write(id, '!fale 14\\r'))`)
  await sleep(2500)
  const frames = `new Promise((done) => { const gaps = []; let last = performance.now(); const end = last + 5000; const step = (now) => { gaps.push(now - last); last = now; now < end ? requestAnimationFrame(step) : done(gaps.sort((a, b) => a - b)) }; requestAnimationFrame(step) })`
  const gaps = await app.evaluate(frames)
  result['quadros/s com 12 escrevendo'] = Math.round(gaps.length / 5)
  result['95% dos quadros em (ms)'] = Math.round(gaps[Math.floor(gaps.length * 0.95)])
  result['maior travada (ms)'] = Math.round(gaps.at(-1))
  if (await app.evaluate(`!!document.querySelector('.cp-app')`)) {
    // Da tecla até a letra na tela
    await app.evaluate(`window.__late = []; document.querySelector('.cp-line__field').focus(); addEventListener('keydown', (e) => { const at = e.timeStamp; requestAnimationFrame(() => requestAnimationFrame(() => window.__late.push(performance.now() - at))) }, true)`)
    for (const letter of 'digitando enquanto todos trabalham') {
      await app.key(letter, 'KeyA', 65, 0, letter)
      await sleep(40)
    }
    const late = (await app.evaluate('window.__late')).sort((a, b) => a - b)
    result['tecla até a tela, mediana (ms)'] = Math.round(late[Math.floor(late.length / 2)])
    result['tecla até a tela, pior (ms)'] = Math.round(late.at(-1))
    const times = []
    for (let n = 0; n < 10; n++) {
      times.push(await app.evaluate(`new Promise((done) => { const at = performance.now(); ${S}.setView({ tab: '${n % 2 ? 'team' : 'console'}' }); requestAnimationFrame(() => requestAnimationFrame(() => done(performance.now() - at))) })`))
      await sleep(250)
    }
    result['trocar de aba (ms)'] = times.map(Math.round).join(' ')
  }
  result['memória trabalhando (MB)'] = memory()
  await app.screenshot(join(world.root, 'medida.png'))
  result.imagem = join(world.root, 'medida.png')
} finally {
  await app.close()
}
console.log(JSON.stringify(result, null, 2))
process.exit(0)
