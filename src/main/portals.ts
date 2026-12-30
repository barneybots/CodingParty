import crypto from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, webContents, type WebContents } from 'electron'
import { t } from '@shared/i18n'

// Portals são as páginas da aba navegador (<webview>). Este módulo deixa os agentes ligados a um portal
// ler a página e agir nela como uma pessoa faria: cliques de mouse reais, texto digitado,
// teclas. Elementos interativos ganham números ([1], [2]…) no retrato da página, e as
// ações usam esses números (ou um trecho do texto do elemento).

const SETTLE_MS = 700
const LOAD_TIMEOUT_MS = 15_000
const MAX_TEXT = 6000
const MAX_ITEMS = 150

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

// Roda dentro da página: numera os elementos interativos visíveis e devolve um retrato em texto.
// Os nomes dos tipos de elemento vão no idioma atual do app.
const SNAPSHOT_JS = (): string => `(() => {
  const L = ${JSON.stringify({
    link: t('agentsetup.portal.role.link'),
    button: t('agentsetup.portal.role.button'),
    field: t('agentsetup.portal.role.field'),
    textarea: t('agentsetup.portal.role.textarea'),
    select: t('agentsetup.portal.role.select'),
    element: t('agentsetup.portal.role.element'),
    checked: t('agentsetup.portal.checked'),
    disabled: t('agentsetup.portal.disabled')
  })}
  const SELECTOR = 'a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=checkbox],' +
    '[role=tab],[role=menuitem],[role=option],[role=switch],[role=textbox],[contenteditable=""],' +
    '[contenteditable=true],[onclick],[tabindex]:not([tabindex="-1"])'
  const ROLES = { A: L.link, BUTTON: L.button, INPUT: L.field, TEXTAREA: L.textarea, SELECT: L.select, SUMMARY: L.button }
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    const s = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
  }
  const clean = (s) => (s || '').trim().replace(/\\s+/g, ' ').slice(0, 80)
  const nameOf = (el) => clean(
    el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].innerText) ||
    el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('alt') ||
    (el.tagName === 'INPUT' ? '' : el.innerText)
  )
  document.querySelectorAll('[data-spacepart-ref]').forEach((e) => e.removeAttribute('data-spacepart-ref'))
  const items = []
  let n = 0
  for (const el of document.querySelectorAll(SELECTOR)) {
    if (!visible(el)) continue
    el.setAttribute('data-spacepart-ref', String(++n))
    let line = '[' + n + '] ' + (el.getAttribute('role') || ROLES[el.tagName] || L.element)
    if (el.tagName === 'INPUT') line += ' (' + el.type + ')'
    const name = nameOf(el)
    if (name) line += ' "' + name + '"'
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.value && el.type !== 'password') {
      line += ' = "' + el.value.slice(0, 60) + '"'
    }
    if (el.checked) line += ' ' + L.checked
    if (el.disabled) line += ' ' + L.disabled
    items.push(line)
    if (items.length >= ${MAX_ITEMS}) break
  }
  const text = (document.body ? document.body.innerText : '').replace(/\\n{3,}/g, '\\n\\n').trim()
  return { title: document.title, url: location.href, text, items }
})()`

// Encontra o elemento pelo número do retrato ou por um trecho do texto, rola até ele
// e devolve o centro dele (para um clique de mouse de verdade).
const LOCATE_JS = (target: string): string => `(() => {
  const target = ${JSON.stringify(target)}
  let el = /^\\d+$/.test(target) ? document.querySelector('[data-spacepart-ref="' + target + '"]') : null
  if (!el) {
    const wanted = target.toLowerCase()
    const all = [...document.querySelectorAll('[data-spacepart-ref], a, button, input, textarea, select, [role]')]
    const label = (e) => ((e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('placeholder') || '') + ' ' +
      (e.innerText || '') + ' ' + (e.value || '')).toLowerCase()
    el = all.find((e) => label(e).includes(wanted))
  }
  if (!el) return null
  el.scrollIntoView({ block: 'center', inline: 'center' })
  const r = el.getBoundingClientRect()
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), tag: el.tagName }
})()`

const KEY_CODES: Record<string, string> = {
  enter: 'Enter',
  tab: 'Tab',
  esc: 'Escape',
  escape: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  espaco: 'Space',
  space: 'Space',
  cima: 'Up',
  up: 'Up',
  baixo: 'Down',
  down: 'Down',
  esquerda: 'Left',
  left: 'Left',
  direita: 'Right',
  right: 'Right',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  home: 'Home',
  end: 'End'
}

export class PortalError extends Error {}

function normalizeUrl(input: string): string {
  const url = input.trim()
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url
  // localhost:3000, 127.0.0.1 e afins sem protocolo
  if (/^(localhost|127\.|\[::1\])/i.test(url)) return `http://${url}`
  return `https://${url}`
}

export class PortalManager {
  private byNode = new Map<string, number>()

  register(nodeId: string, webContentsId: number): void {
    this.byNode.set(nodeId, webContentsId)
  }

  unregister(nodeId: string, webContentsId: number): void {
    if (this.byNode.get(nodeId) === webContentsId) this.byNode.delete(nodeId)
  }

  private contents(nodeId: string): WebContents {
    const id = this.byNode.get(nodeId)
    const wc = id === undefined ? undefined : webContents.fromId(id)
    if (!wc || wc.isDestroyed()) {
      throw new PortalError(t('agentsetup.portal.notLoaded'))
    }
    return wc
  }

  async read(nodeId: string): Promise<string> {
    const wc = this.contents(nodeId)
    const snap = (await wc.executeJavaScript(SNAPSHOT_JS())) as {
      title: string
      url: string
      text: string
      items: string[]
    }
    const text = snap.text.length > MAX_TEXT ? `${snap.text.slice(0, MAX_TEXT)}\n${t('agentsetup.portal.textCut')}` : snap.text
    return [
      t('agentsetup.portal.page', { title: snap.title || `(${t('agentsetup.portal.untitled')})` }),
      t('agentsetup.portal.address', { url: snap.url }),
      '',
      t('agentsetup.portal.items'),
      ...(snap.items.length ? snap.items : [t('agentsetup.portal.none')]),
      '',
      t('agentsetup.portal.text'),
      text || t('agentsetup.portal.empty')
    ].join('\n')
  }

  async click(nodeId: string, target: string): Promise<string> {
    const wc = this.contents(nodeId)
    const point = await this.locate(wc, target)
    for (const type of ['mouseDown', 'mouseUp'] as const) {
      wc.sendInputEvent({ type, x: point.x, y: point.y, button: 'left', clickCount: 1 })
    }
    await sleep(SETTLE_MS)
    return t('agentsetup.portal.clicked', { target, url: wc.getURL() })
  }

  async type(nodeId: string, target: string, text: string): Promise<string> {
    const wc = this.contents(nodeId)
    const point = await this.locate(wc, target)
    wc.sendInputEvent({ type: 'mouseDown', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    // Seleciona o conteúdo atual para o texto novo substituir o antigo
    await wc.executeJavaScript(
      `(() => { const el = document.activeElement; if (el && el.select) el.select(); else document.execCommand('selectAll') })()`
    )
    await wc.insertText(text)
    await sleep(SETTLE_MS / 2)
    return t('agentsetup.portal.typed', { target })
  }

  async key(nodeId: string, name: string): Promise<string> {
    const wc = this.contents(nodeId)
    const keyCode = KEY_CODES[name.toLowerCase()] ?? name
    wc.sendInputEvent({ type: 'keyDown', keyCode })
    if (keyCode === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' })
    else if (keyCode.length === 1) wc.sendInputEvent({ type: 'char', keyCode })
    wc.sendInputEvent({ type: 'keyUp', keyCode })
    await sleep(SETTLE_MS)
    return t('agentsetup.portal.keySent', { key: keyCode, url: wc.getURL() })
  }

  async open(nodeId: string, url: string): Promise<string> {
    const wc = this.contents(nodeId)
    const target = normalizeUrl(url)
    await Promise.race([wc.loadURL(target).catch(() => undefined), sleep(LOAD_TIMEOUT_MS)])
    return t('agentsetup.portal.opened', { url: wc.getURL(), title: wc.getTitle() || t('agentsetup.portal.untitled') })
  }

  async screenshot(nodeId: string): Promise<string> {
    const wc = this.contents(nodeId)
    const image = await wc.capturePage()
    const folder = join(app.getPath('userData'), 'anexos')
    await mkdir(folder, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const file = join(folder, `portal-${stamp}-${crypto.randomBytes(2).toString('hex')}.png`)
    await writeFile(file, image.toPNG())
    return t('agentsetup.portal.saved', { file })
  }

  private async locate(wc: WebContents, target: string): Promise<{ x: number; y: number }> {
    const point = (await wc.executeJavaScript(LOCATE_JS(target))) as { x: number; y: number } | null
    if (!point) {
      throw new PortalError(t('agentsetup.portal.notFound', { target }))
    }
    // Espera a rolagem até o elemento terminar
    await sleep(150)
    return point
  }
}
