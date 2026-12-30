import { useEffect, useRef, useState } from 'react'
import type { WebviewTag } from 'electron'
import { t as t0 } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace, type PortalFlowNode } from '../store/workspace'
import { Access } from './Access'
import { attach } from './drafts'
import { currentTab, insertLine, openTab, useShell } from './state'
import { share } from './teams'
import { Btn, Empty, Pages } from './ui'

const BLANK = 'about:blank'

function normalize(input: string): string {
  const url = input.trim()
  if (!url) return BLANK
  if (/^(localhost|127\.|\[::1\]|[\d.]+:\d+)/i.test(url)) return `http://${url}`
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url
  return `https://${url}`
}

export function newPage(url = ''): void {
  const store = useWorkspace.getState()
  const id = store.addPortal(url ? normalize(url) : '')
  store.renameNode(id, t0('con.browser.page'))
  share(id)
  useShell.setState({ page: id })
  openTab('browser')
}

// As páginas ficam abertas mesmo com outra aba na tela: os agentes continuam podendo usá-las
export function BrowserLayer({ home }: { home: boolean }): React.JSX.Element | null {
  const nodes = useWorkspace((s) => s.nodes)
  const tab = useWorkspace(() => currentTab())
  const chosen = useShell((s) => s.page)
  const pages = nodes.filter((node): node is PortalFlowNode => node.type === 'portal')
  if (!pages.length) return null
  const shown = !home && tab === 'browser'
  const current = pages.find((page) => page.id === chosen) ?? pages[0]
  return (
    <div className={`cp-browser${shown ? '' : ' is-away'}`} aria-hidden={!shown} inert={!shown}>
      <Pages list={pages.map((page) => [page.id, page.data.title])} value={current.id} onPick={(id) => useShell.setState({ page: id })} />
      {pages.map((page) => <Page key={page.id} page={page} shown={shown && page.id === current.id} />)}
    </div>
  )
}

export function BrowserView(): React.JSX.Element {
  const { t } = useT()
  const some = useWorkspace((s) => s.nodes.some((node) => node.type === 'portal'))
  return some ? <></> : <Empty text={t('con.browser.empty')} action={t('con.browser.new')} run={() => newPage()} />
}

interface Picked {
  selector: string
  text: string
  box: { x: number; y: number; width: number; height: number }
}

// Roda dentro da página: realça o que está embaixo do mouse e devolve o que foi clicado (Esc desiste)
const PICK = `new Promise((done) => {
  window.__cpStop?.()
  const mark = document.createElement('div')
  mark.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #f0a33a;background:rgba(240,163,58,.18)'
  document.documentElement.append(mark)
  let el
  const name = (one) => {
    const parts = []
    for (let now = one; now && now !== document.body && parts.length < 4; now = now.parentElement) {
      if (now.id) { parts.unshift('#' + now.id); break }
      const kin = now.parentElement ? [...now.parentElement.children].filter((other) => other.tagName === now.tagName) : []
      parts.unshift(now.tagName.toLowerCase() + [...now.classList].slice(0, 2).map((c) => '.' + c).join('') + (kin.length > 1 ? ':nth-of-type(' + (kin.indexOf(now) + 1) + ')' : ''))
    }
    return parts.join(' > ')
  }
  const end = (value) => {
    removeEventListener('mousemove', move, true); removeEventListener('click', click, true); removeEventListener('keydown', key, true)
    mark.remove(); delete window.__cpStop
    requestAnimationFrame(() => requestAnimationFrame(() => done(value)))
  }
  const move = (e) => {
    el = document.elementFromPoint(e.clientX, e.clientY)
    if (!el) return
    const r = el.getBoundingClientRect()
    Object.assign(mark.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' })
  }
  const click = (e) => {
    e.preventDefault(); e.stopImmediatePropagation(); move(e)
    if (!el) return end(null)
    const r = el.getBoundingClientRect(), x = Math.max(0, Math.floor(r.left) - 8), y = Math.max(0, Math.floor(r.top) - 8)
    end({ selector: name(el), text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('alt') || '').trim().replace(/\\s+/g, ' ').slice(0, 160),
      box: { x, y, width: Math.max(1, Math.min(innerWidth - x, Math.ceil(r.width) + 16)), height: Math.max(1, Math.min(innerHeight - y, Math.ceil(r.height) + 16)) } })
  }
  const key = (e) => e.key === 'Escape' && (e.preventDefault(), end(null))
  window.__cpStop = () => end(null)
  addEventListener('mousemove', move, true); addEventListener('click', click, true); addEventListener('keydown', key, true)
})`

function Page({ page, shown }: { page: PortalFlowNode; shown: boolean }): React.JSX.Element {
  const { t, tn } = useT()
  const { id, data } = page
  const view = useRef<WebviewTag>(null)
  // A página só recebe o endereço inicial; depois navega sem recarregar a cada mudança
  const [first] = useState(() => data.url || BLANK)
  const [address, setAddress] = useState(data.url)
  const [loading, setLoading] = useState(false)
  const [nav, setNav] = useState({ back: false, forward: false })
  const editing = useRef(false)
  const [errors, setErrors] = useState<string[]>([])
  const [pointing, setPointing] = useState(false)

  useEffect(() => {
    const el = view.current!
    let contents: number | null = null
    const onReady = (): void => {
      const now = el.getWebContentsId()
      if (now === contents) return
      contents = now
      window.spacepart.portal.register(id, now)
    }
    const onNavigate = (e: Electron.DidNavigateEvent | Electron.DidNavigateInPageEvent): void => {
      if ('isMainFrame' in e && !e.isMainFrame) return
      const url = e.url === BLANK ? '' : e.url
      useWorkspace.getState().setPortalUrl(id, url)
      if (!editing.current) setAddress(url)
      setNav({ back: el.canGoBack(), forward: el.canGoForward() })
    }
    const onStart = (): void => {
      setLoading(true)
      setErrors([])
    }
    const onConsole = (e: Electron.ConsoleMessageEvent): void => {
      if (e.level !== 3) return
      const line = `${e.message.slice(0, 600)}${e.sourceId ? ` (${e.sourceId.split('/').pop()}:${e.line})` : ''}`
      setErrors((all) => (all.includes(line) ? all : [...all, line].slice(-20)))
    }
    el.addEventListener('console-message', onConsole)
    const onStop = (): void => setLoading(false)
    el.addEventListener('dom-ready', onReady)
    el.addEventListener('did-navigate', onNavigate)
    el.addEventListener('did-navigate-in-page', onNavigate)
    el.addEventListener('did-start-loading', onStart)
    el.addEventListener('did-stop-loading', onStop)
    return () => {
      el.removeEventListener('console-message', onConsole)
      el.removeEventListener('dom-ready', onReady)
      el.removeEventListener('did-navigate', onNavigate)
      el.removeEventListener('did-navigate-in-page', onNavigate)
      el.removeEventListener('did-start-loading', onStart)
      el.removeEventListener('did-stop-loading', onStop)
      if (contents !== null) window.spacepart.portal.unregister(id, contents)
    }
  }, [id])

  const go = (): void => {
    const url = normalize(address)
    setAddress(url === BLANK ? '' : url)
    // Endereço que não abre: a própria página mostra o erro
    view.current?.loadURL(url).catch(() => undefined)
  }
  // Clicar num pedaço da página para mostrar ao agente do que se está falando
  const point = async (): Promise<void> => {
    if (pointing) {
      setPointing(false)
      return void view.current?.executeJavaScript('window.__cpStop?.()').catch(() => undefined)
    }
    setPointing(true)
    const found = await view.current?.executeJavaScript(PICK, true).catch(() => null) as Picked | null
    setPointing(false)
    if (!found) return
    await photo(found.box)
    insertLine(t('con.browser.pointed', { what: found.selector, text: found.text || '-', url: view.current?.getURL() ?? '' }))
  }
  const photo = async (box?: Electron.Rectangle): Promise<void> => {
    const image = await view.current?.capturePage(box)
    if (!image || image.isEmpty()) return
    const path = await window.spacepart.app.saveAttachment(new Uint8Array(image.toPNG()), 'png')
    attach(path)
  }
  return (
    <section className={`cp-page-view${shown ? '' : ' is-away'}`} aria-label={data.title}>
      <div className="cp-browser__bar">
        <Btn disabled={!nav.back} aria-label={t('common.back')} onClick={() => view.current?.goBack()}>‹</Btn>
        <Btn disabled={!nav.forward} aria-label={t('view.portal.forward')} onClick={() => view.current?.goForward()}>›</Btn>
        <Btn onClick={() => (loading ? view.current?.stop() : view.current?.reload())}>{t(loading ? 'con.browser.stop' : 'con.browser.reload')}</Btn>
        <input value={address} placeholder={t('view.portal.placeholder')} aria-label={t('con.browser.address')} spellCheck={false}
          onFocus={(e) => {
            editing.current = true
            e.currentTarget.select()
          }}
          onBlur={() => (editing.current = false)}
          onChange={(e) => setAddress(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            go()
            e.currentTarget.blur()
          }} />
        <Btn aria-pressed={pointing} tone={pointing ? 'warn' : undefined} title={t('con.browser.pointHint')} onClick={() => void point()}>{t(pointing ? 'con.browser.pointing' : 'con.browser.point')}</Btn>
        <Btn title={t('con.browser.photoHint')} onClick={() => void photo()}>{t('con.browser.photo')}</Btn>
        {errors.length > 0 && <Btn tone="error" title={errors.join('\n')} onClick={() => insertLine(t('con.browser.errorsAsk', { url: data.url, errors: errors.join('\n') }))}>{tn('con.browser.errors', errors.length)}</Btn>}
        <Btn onClick={() => newPage()}>{t('con.browser.new')}</Btn>
        <Btn onClick={() => useWorkspace.getState().removeNodes([id])}>{t('con.browser.close')}</Btn>
      </div>
      <Access id={id} />
      <webview ref={view} src={first} className="cp-browser__view" />
    </section>
  )
}
