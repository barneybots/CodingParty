// Conduz o CodingParty pelo protocolo de depuração do Chromium, num perfil separado
// (SPACEPART_PROFILE_DIR), para a verificação automática não tocar nos dados de quem usa o app.
import { spawn } from 'node:child_process'
import { openSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'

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

export async function launch({ appDir, exe, profileDir, env = {}, port, stderrFile, autoConfirm = true }) {
  port ??= await freePort()
  const file = exe ?? join(appDir, 'node_modules', 'electron', 'dist', 'electron.exe')
  const args = exe ? [] : [appDir]
  // No Windows "Path" e "PATH" são a mesma variável: remove as versões antigas antes de
  // aplicar as novas, senão o processo pode herdar a antiga.
  const finalEnv = { ...process.env }
  for (const [name, value] of Object.entries({ ...env, SPACEPART_PROFILE_DIR: profileDir })) {
    for (const k of Object.keys(finalEnv)) if (k.toLowerCase() === name.toLowerCase()) delete finalEnv[k]
    finalEnv[name] = value
  }
  // stderrFile: guarda a saída de erro do app (uma queda nativa escreve o motivo ali)
  const stdio = ['ignore', 'ignore', stderrFile ? openSync(stderrFile, 'a') : 'ignore']
  const child = spawn(file, [...args, `--remote-debugging-port=${port}`], { stdio, env: finalEnv })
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
  const target = await waitFor(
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
  const send = (method, params = {}) =>
    new Promise((r) => {
      const id = nextId++
      pending.set(id, r)
      ws.send(JSON.stringify({ id, method, params }))
    })
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) pending.get(msg.id)(msg)
    // window.confirm/alert: aceita e registra
    if (msg.method === 'Page.javascriptDialogOpening') {
      dialogs.push(msg.params.message)
      send('Page.handleJavaScriptDialog', { accept: true })
    }
  })
  await send('Page.enable')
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
  const nodeSel = (title) =>
    `[...document.querySelectorAll('.react-flow__node')].find(n => n.querySelector('.node-title')?.textContent === ${JSON.stringify(title)})`
  const nodeId = (title) =>
    evaluate(`window.__spacepart.store.getState().nodes.find(n => n.data.title === ${JSON.stringify(title)})?.id`)
  const text = async (title) => evaluate(`window.__spacepart.terminalText(${JSON.stringify(await nodeId(title))})`)
  const focusTerm = async (title) => {
    const ok = await evaluate(`(() => { const ta = ${nodeSel(title)}?.querySelector('.xterm-helper-textarea'); ta?.focus(); return !!ta })()`)
    if (!ok) throw new Error(`terminal não encontrado: ${title}`)
  }
  const typeIn = async (title, line) => {
    await focusTerm(title)
    await type(line)
    await enter()
  }
  // Espera um texto aparecer no terminal
  const waitText = (title, needle, timeoutMs = 10_000) =>
    waitFor(async () => ((await text(title)) ?? '').includes(needle), timeoutMs)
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
  const palette = async (query) => {
    await shortcut('P', 'KeyP', 80)
    await sleep(300)
    await type(query)
    await sleep(250)
    await enter()
    await sleep(500)
  }
  const switchWorkspace = async (name) => {
    // Pela barra lateral (aberta por padrão); recolhida, pelo menu da pílula da esquerda
    const viaSidebar = await evaluate(`!!document.querySelector('.sidebar__ws')`)
    if (viaSidebar) {
      await evaluate(`[...document.querySelectorAll('.sidebar__ws')].find(r => r.querySelector('.sidebar__ws-name').textContent.includes(${JSON.stringify(name)})).click()`)
    } else {
      // Abre o menu (se já estiver aberto, um clique fecharia)
      if (!(await evaluate(`!!document.querySelector('.ws-switcher__menu')`))) {
        await evaluate(`document.querySelector('.ws-switcher__button').click()`)
        await sleep(250)
      }
      await evaluate(`[...document.querySelectorAll('.ws-switcher__menu .menu__item')].find(b => b.textContent.includes(${JSON.stringify(name)})).click()`)
    }
    await waitFor(() => evaluate(`window.__spacepart.store.getState().name.includes(${JSON.stringify(name)})`), 5000)
    await sleep(1500)
  }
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
    child.kill()
  }
  return {
    child,
    startedAt,
    splashSeen: () => splashSeen,
    targets,
    send,
    evaluate,
    key,
    enter,
    type,
    nodeSel,
    nodeId,
    text,
    focusTerm,
    typeIn,
    waitText,
    click,
    drag,
    rect,
    shortcut,
    palette,
    switchWorkspace,
    screenshot,
    close,
    dialogs
  }
}
