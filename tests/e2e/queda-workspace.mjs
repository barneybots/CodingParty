// Tenta reproduzir a queda ao apagar um workspace que não está aberto, com os terminais dele
// rodando. Num perfil separado, sem mandar mensagem aos agentes (não gasta limite). A saída de erro
// do app vai para um arquivo: uma queda nativa escreve o motivo ali, e não no log do app.
//
// node tests/e2e/queda-workspace.mjs
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launch, sleep, waitFor } from './app.mjs'

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const ROOT = join(tmpdir(), 'spacepart-queda')
const P = (...p) => join(ROOT, ...p)
const ROUNDS = 9
const SETTLE_MS = 12_000

rmSync(ROOT, { recursive: true, force: true })
mkdirSync(P('perfil', 'workspaces'), { recursive: true })
mkdirSync(P('proj'), { recursive: true })

const installed = (bin) => {
  try {
    execFileSync('where', [bin], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

const term = (id, title, kind, x) => ({
  id,
  type: 'terminal',
  position: { x, y: 0 },
  width: 640,
  height: 380,
  data: { title, kind, cwd: P('proj') }
})
const workspace = (file, name, nodes) =>
  writeFileSync(P('perfil', 'workspaces', `${file}.json`), JSON.stringify({ version: 1, name, viewport: { x: 30, y: 30, zoom: 0.5 }, nodes, edges: [], settings: {} }))

const kinds = ['shell', 'shell', ...(installed('claude') ? ['claude'] : []), ...(installed('opencode') ? ['opencode'] : [])]
workspace('default', 'Fica', [term('t-fica', 'Fica', 'shell', 0)])
for (let round = 1; round <= ROUNDS; round++) {
  workspace(`vai-${round}`, `Vai ${round}`, kinds.map((kind, i) => term(`t-${round}-${i}`, `${kind} ${i}`, kind, i * 700)))
}

const stderrFile = P('saida-de-erro.log')
const app = await launch({ appDir, profileDir: P('perfil'), stderrFile, env: { SPACEPART_UPDATE_ANSWER: 'depois' } })

const alive = () => app.child.exitCode === null && app.child.signalCode === null
const row = (name) => `[...document.querySelectorAll('.sidebar__ws')].find(r => r.textContent.includes('${name}'))`
const report = (result) => {
  const stderr = existsSync(stderrFile) ? readFileSync(stderrFile, 'utf8').split(/\r?\n/).filter((l) => !/AttachConsole|conpty_console_list_agent|^\s+at |^\s*$|\^$|Node\.js v/.test(l)).slice(-12) : []
  const reports = P('perfil', 'Crashpad', 'reports')
  console.log(result)
  console.log('código de saída do app:', app.child.exitCode, app.child.signalCode ?? '')
  console.log('relatórios de queda:', existsSync(reports) ? readdirSync(reports).length : 0)
  console.log('saída de erro (sem o barulho do processo auxiliar):')
  for (const line of stderr) console.log('  ' + line.slice(0, 240))
}

await waitFor(() => app.evaluate(`document.querySelectorAll('.sidebar__ws').length > 1`), 20_000)
await app.evaluate(`window.__spacepart.store.getState().setDashboardOpen(false)`)

let round = 1
try {
  for (; round <= ROUNDS; round++) {
    await app.evaluate(`${row(`Vai ${round}`)}.click()`)
    // Terminais abertos e já com algo na tela: os agentes demoram mais para aparecer
    // Três situações em rodízio: terminais despejando saída, recém-abertos, e abertos há um tempo
    const mode = ['saida', 'recente', 'parado'][(round - 1) % 3]
    if (mode !== 'recente') await waitFor(() => app.evaluate(`document.querySelectorAll('.xterm').length >= ${kinds.length}`), 20_000)
    if (mode === 'saida') {
      await waitFor(async () => ((await app.text('shell 0')) ?? '').includes('PS '), 15_000)
      await app.typeIn('shell 0', 'while ($true) { Get-Date }')
      await app.typeIn('shell 1', 'while ($true) { Get-Process | Out-String }')
      await sleep(2500)
    } else if (mode === 'parado') await sleep(6000)
    console.log(`rodada ${round}: ${mode}`)
    await app.evaluate(`${row('Fica')}.click()`)
    await waitFor(() => app.evaluate(`window.__spacepart.store.getState().name === 'Fica'`), 8000)
    await sleep(800)
    await app.evaluate(`${row(`Vai ${round}`)}.querySelector('.icon-button--danger').click()`)
    console.log(`rodada ${round}: workspace apagado, esperando ${SETTLE_MS / 1000} s`)
    await waitFor(() => !alive(), SETTLE_MS, 250)
    if (!alive()) {
      report(`QUEDA na rodada ${round}, ao apagar o workspace.`)
      process.exit(2)
    }
    const gone = await app.evaluate(`!${row(`Vai ${round}`)}`)
    if (!gone) console.log(`  rodada ${round}: o workspace continua na lista`)
  }
} catch (err) {
  if (!alive()) {
    report(`QUEDA na rodada ${round}: ${err.message}`)
    process.exit(2)
  }
  report(`O teste parou na rodada ${round}, com o app aberto: ${err.message}`)
  await app.close()
  process.exit(3)
}

// Fechar o app também encerra terminais: as quedas antigas podem ter sido aqui
await app.evaluate(`${row('Fica')}.click()`)
await sleep(2000)
const closing = app.close()
await closing.catch(() => undefined)
await sleep(3000)
report(`Sem queda em ${ROUNDS} rodadas de ${kinds.join(', ')}.`)
process.exit(0)
