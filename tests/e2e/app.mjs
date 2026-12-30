// Conduz o CodingParty pelo protocolo de depuração do Chromium, num perfil separado
// (SPACEPART_PROFILE_DIR), para a verificação automática não tocar nos dados de quem usa o app.
import { spawn } from 'node:child_process'
import { openSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { constants, setPriority } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Tudo o que os testes abrem herda a prioridade baixa
setPriority(constants.priority.PRIORITY_BELOW_NORMAL)
const HIDDEN = join(dirname(fileURLToPath(import.meta.url)), 'escondido.cjs')

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function waitFor(fn, timeoutMs = 10_000, everyMs = 300) {
  const end = Date.now() + timeoutMs
  let last
  while (Date.now() < end) {
    last = await fn()
    if (last) return last
    await sleep(everyMs)
  }
  return last
}

const CTRL_SHIFT = 2 | 8

// Porta livre para a depuração. Uma porta fixa falhava de vez em quando: o processo auxiliar do
// node-pty (conpty_console_list_agent) às vezes fica para trás depois de o app fechar, herda a
// porta e a mantém ocupada, e o app seguinte abre sem conseguir escutar nela.
const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

export async function launch({ appDir, exe, profileDir, env = {}, port, stderrFile, autoConfirm = true, attach }) {
  port ??= await freePort()
  const file = exe ?? join(appDir ?? '', 'node_modules', 'electron', 'dist', 'electron.exe')
  const visible = Boolean(process.env.CP_VISIVEL)
  const args = exe ? [] : visible ? [appDir] : ['-r', HIDDEN, appDir]
  // No Windows "Path" e "PATH" são a mesma variável: remove as versões antigas antes de
  // aplicar as novas, senão o processo pode herdar a antiga.
  const finalEnv = { ...process.env }
  for (const [name, value] of Object.entries({ ...env, SPACEPART_PROFILE_DIR: profileDir })) {
    for (const k of Object.keys(finalEnv)) if (k.toLowerCase() === name.toLowerCase()) delete finalEnv[k]
    finalEnv[name] = value
  }
  // stderrFile: guarda a saída de erro do app (uma queda nativa escreve o motivo ali)
  const stdio = ['ignore', 'ignore', stderrFile ? openSync(stderrFile, 'a') : 'ignore']
  // Uma janela de teste coberta por outra contaria como escondida, e o app descansa quando não é visto
  const child = attach ? undefined : spawn(file, [...args, `--remote-debugging-port=${port}`, '--disable-features=CalculateNativeWinOcclusion'], { stdio, env: finalEnv })
  const startedAt = Date.now()
  const targets = async () => {
    try {
      return await (await fetch(`http://127.0.0.1:${port}/json`)).json()
    } catch {
      return []
    }
  }
  // A janela principal é a página que não é a tela de carregamento (data:) nem um portal.
  // Enquanto procura, anota se a tela de carregamento apareceu.
  let splashSeen = false
  const target = attach ?? await waitFor(
    async () => {
      const list = await targets()
      if (list.some((t) => t.url.startsWith('data:'))) splashSeen = true
      return list.find((t) => t.type === 'page' && !t.url.startsWith('data:'))
    },
    // A primeira abertura depois de um build (ou com o antivírus conferindo o electron.exe) pode
    // passar bem de 30 s
    60_000,
    100
  )
  if (!target) throw new Error('a janela do CodingParty não apareceu em 60 s')

  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r))
  let nextId = 1
  const pending = new Map()
  const dialogs = []
  // Erros da tela durante o teste
  const errors = []
  const send = (method, params = {}) =>
    new Promise((r) => {
      const id = nextId++
      pending.set(id, r)
      ws.send(JSON.stringify({ id, method, params }))
    })
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) pending.get(msg.id)(msg)
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 500))
    // window.confirm/alert: aceita e registra
    if (msg.method === 'Page.javascriptDialogOpening') {
      dialogs.push(msg.params.message)
      send('Page.handleJavaScriptDialog', { accept: true })
    }
  })
  await send('Page.enable')
  await send('Runtime.enable')
  if (!visible) await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  // Confirmações e avisos do próprio app (dialogs/ConfirmDialog.tsx): aceita e registra, como as
  // do window.confirm. autoConfirm: false deixa a tela aberta para o teste responder.
  let confirmTimer
  if (autoConfirm) {
    confirmTimer = setInterval(async () => {
      const r = await send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => { const d = document.querySelector('.app-confirm'); if (!d) return null
          const text = d.querySelector('.dialog__title')?.textContent ?? ''
          const buttons = d.querySelectorAll('.dialog__actions button'); buttons[buttons.length - 1]?.click(); return text })()`
      })
      const text = r.result?.result?.value
      if (text) dialogs.push(text)
    }, 150)
  }

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? JSON.stringify(r.result.exceptionDetails))
    return r.result?.result?.value
  }
  const key = async (key, code, vk, modifiers = 0, text) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, modifiers, text })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers })
  }
  const enter = () => key('Enter', 'Enter', 13, 0, '\r')
  const type = (text) => send('Input.insertText', { text })
  const nodeId = (title) =>
    evaluate(`window.__spacepart.store.getState().nodes.find(n => n.data.title === ${JSON.stringify(title)})?.id`)
  const text = async (title) => evaluate(`window.__spacepart.terminalText(${JSON.stringify(await nodeId(title))})`)
  const until = async (expression, what, timeoutMs = 15_000) => {
    const got = await waitFor(() => evaluate(expression).catch(() => null), timeoutMs, 120)
    if (!got) throw new Error(`não aconteceu: ${what ?? expression}`)
    return got
  }
  // O que está escrito na tela (ou numa parte dela)
  const sees = (words, where = '.cp-app', timeoutMs) =>
    until(`(document.querySelector(${JSON.stringify(where)})?.innerText ?? '').includes(${JSON.stringify(words)})`, `aparecer "${words}" em ${where}`, timeoutMs)
  // Clica pelo seletor ou, com "=texto", pelo que o botão diz
  const press = (what, where = 'body') => until(`(() => {
    const what = ${JSON.stringify(what)}, area = document.querySelector(${JSON.stringify(where)})
    const el = what.startsWith('=')
      ? [...(area?.querySelectorAll('button, summary, a') ?? [])].find((b) => b.offsetParent && !b.disabled && b.textContent.trim() === what.slice(1))
      : area?.querySelector(what)
    if (!el) return false
    el.click()
    return true
  })()`, `clicar em "${what}"`, 8000)
  // Escreve na linha de baixo e envia
  const say = async (words) => {
    await until(`(() => { const f = document.querySelector('.cp-line__field'); f?.focus(); return document.activeElement === f })()`, 'a linha receber o teclado')
    await type(words)
    await sleep(200)
    await enter()
  }
  // Responde a pergunta aberta: por um texto ou pela opção que começa com ele
  const answer = async (words) => {
    await until(`!!document.querySelector('.cp-question')`, `pergunta para responder "${words}"`)
    const field = await evaluate(`(() => { const f = document.querySelector('.cp-question__field'); f?.focus(); f?.select(); return !!f })()`)
    if (field) {
      await type(words)
      await enter()
    } else await until(`(() => { const o = [...document.querySelectorAll('.cp-option')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(words)})); o?.click(); return !!o })()`, `opção "${words}"`, 4000)
    await sleep(150)
  }
  const click = async (x, y, clickCount = 1) => {
    for (let n = 1; n <= clickCount; n++) {
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: n })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: n })
    }
  }
  // modifiers: 2 = Ctrl (o mouse vai com a tecla segurada); beforeRelease roda com o botão
  // ainda apertado, no fim do caminho, e o que ele devolver volta daqui
  const drag = async (from, to, steps = 12, path, { modifiers = 0, beforeRelease } = {}) => {
    const m = (type, x, y) =>
      send('Input.dispatchMouseEvent', { type, x, y, modifiers, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y, modifiers })
    await m('mousePressed', from.x, from.y)
    for (let i = 1; i <= steps; i++) {
      const p = path ? path(i / steps) : { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }
      await m('mouseMoved', p.x, p.y)
      await sleep(20)
    }
    const during = beforeRelease ? await beforeRelease() : undefined
    await m('mouseReleased', to.x, to.y)
    return during
  }
  const rect = (selector) =>
    evaluate(`(() => { const r = (${selector}).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } })()`)
  const shortcut = (k, code, vk) => key(k, code, vk, CTRL_SHIFT)
  const screenshot = async (file) => {
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(file, Buffer.from(shot.result.data, 'base64'))
  }
  const close = async () => {
    clearInterval(confirmTimer)
    // Descarrega as sessões do perfil de teste para sair sem abrir a confirmação nativa.
    await Promise.race([
      evaluate(`(async () => {
        if (!window.spacepart) return window.close()
        for (const id of Object.keys(await window.spacepart.workspace.running())) {
          await window.spacepart.workspace.unload(id)
        }
        await window.spacepart.window.control('quit')
      })()`).catch(() => {}),
      sleep(2500)
    ])
    await sleep(1500)
    ws.close()
    child?.kill()
  }
  return {
    child,
    attach: (page) => launch({ port, attach: page, autoConfirm: false }),
    startedAt,
    splashSeen: () => splashSeen,
    targets,
    send,
    evaluate,
    key,
    enter,
    type,
    nodeId,
    text,
    until,
    sees,
    press,
    say,
    answer,
    errors,
    click,
    drag,
    rect,
    shortcut,
    screenshot,
    close,
    dialogs
  }
}
