// Prints do visual (temas, cartões, barra de título) num perfil separado, só com shells: nenhum
// agente de IA é aberto. Uso: npm run build && node tests/e2e/prints.mjs [--exe <SpacePart.exe>]
// Os prints ficam em %TEMP%\spacepart-prints.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, sleep, waitFor } from './app.mjs'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const argv = process.argv.slice(2)
const exe = argv.includes('--exe') ? resolve(argv[argv.indexOf('--exe') + 1]) : undefined
const ROOT = join(tmpdir(), 'spacepart-prints')
const P = (...p) => join(ROOT, ...p)
rmSync(ROOT, { recursive: true, force: true })
for (const d of ['perfil/workspaces', 'proj', 'prints']) mkdirSync(P(d), { recursive: true })

const term = (id, title, x, y, w = 620, h = 380, data = {}) => ({
  id, type: 'terminal', position: { x, y }, width: w, height: h, data: { title, kind: 'shell', cwd: P('proj'), ...data }
})
// Parecido com o print do usuário: um terminal sozinho, um grupo com três (cor neon antiga) e uma nota
writeFileSync(
  P('perfil', 'workspaces', 'default.json'),
  JSON.stringify({
    version: 1,
    name: 'Workspace padrão',
    viewport: { x: 120, y: 160, zoom: 0.45 },
    nodes: [
      term('t-brain', 'Brain', 0, 0, 1500, 880, { roleId: 'cerebro' }),
      { id: 'g-workers', type: 'frame', position: { x: 1560, y: -10 }, width: 1960, height: 760, data: { title: 'Workers', color: '#22e5ff' } },
      term('t-1', 'Agente 1', 1580, 50, 1000, 330, { roleId: 'programador' }),
      term('t-2', 'Agente 2', 1580, 400, 1000, 330, { roleId: 'testador' }),
      term('t-3', 'Agente 3', 2620, 50, 880, 680, { roleId: 'revisor' }),
      { id: 'n-plano', type: 'note', position: { x: 0, y: 940 }, width: 520, height: 260, data: { title: 'Plano', text: 'Tarefas da semana\n- revisar o login\n- testes do quadro' } }
    ],
    edges: [
      { id: 'e1', source: 't-brain', target: 't-1', sourceHandle: 'r', targetHandle: 'l' },
      { id: 'e2', source: 't-brain', target: 't-3', sourceHandle: 'r', targetHandle: 'l', data: { kind: 'comanda' } },
      { id: 'e3', source: 't-brain', target: 'n-plano', sourceHandle: 'b', targetHandle: 't' }
    ],
    settings: { lastKind: 'shell' }
  })
)
writeFileSync(P('perfil', 'settings.json'), JSON.stringify({ currentWorkspace: 'default', prefs: { theme: 'grafite', onboardingDone: true } }))

const app = await launch({ appDir, exe, profileDir: P('perfil'), port: 9334 })
const shot = (name) => app.screenshot(P('prints', `${name}.png`))
const store = (expr) => app.evaluate(`(() => { const s = window.__spacepart.store.getState(); return ${expr} })()`)
try {
  await waitFor(() => store('s.nodes.length').catch(() => 0), 20_000)
  await sleep(3500)
  console.log('tema ao abrir:', await store('s.prefs.theme + "/" + s.prefs.accent'), '· cor do grupo:', await store(`s.nodes.find(n => n.id === 'g-workers').data.color`))
  await shot('1-grafite-cartoes')
  await app.evaluate(`window.__spacepart.store.getState().setPrefs({ accent: 'vermelho' })`)
  await sleep(500)
  await shot('2-grafite-vermelho-cartoes')
  // Zoom de perto num terminal
  await store(`(window.__spacepart.zoomTo ?? (() => {}))()`)
  await app.shortcut(')', 'Digit0', 48)
  await sleep(300)
  await app.evaluate(`document.querySelector('.react-flow__node[data-id="t-1"] .node-header')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)
  await sleep(1200)
  await shot('3-grafite-vermelho-perto')
  await app.evaluate(`window.__spacepart.store.getState().setPrefs({ accent: 'branco' })`)
  await sleep(400)
  await shot('4-grafite-branco-perto')
  await app.evaluate(`window.__spacepart.store.getState().setSettingsOpen(true)`)
  await sleep(500)
  await shot('5-configuracoes')
  await app.evaluate(`document.querySelector('[data-theme-id="preto"]').click()`)
  await sleep(400)
  await shot('6-preto-configuracoes')
  await app.evaluate(`document.querySelector('[data-theme-id="claro"]').click(); document.querySelector('[data-accent-id="azul"]').click()`)
  await sleep(400)
  await shot('7-claro-azul-configuracoes')
  await app.evaluate(`window.__spacepart.store.getState().setSettingsOpen(false)`)
  await sleep(300)
  await shot('8-claro-azul')
  await app.evaluate(`window.__spacepart.store.getState().setPrefs({ theme: 'grafite', accent: 'branco' })`)
  await app.shortcut('L', 'KeyL', 76)
  await sleep(600)
  await shot('9-painel-atividade')
  await app.shortcut('L', 'KeyL', 76)
  console.log('prints em', P('prints'))
} finally {
  await app.close()
}
