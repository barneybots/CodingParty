import { useEffect, useRef, useState } from 'react'
import type { WebviewTag } from 'electron'
import { t as t0 } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace, type PortalFlowNode } from '../store/workspace'
import { Access } from './Access'
import { currentTab, openTab, useShell } from './state'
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

function Page({ page, shown }: { page: PortalFlowNode; shown: boolean }): React.JSX.Element {
  const { t } = useT()
  const { id, data } = page
  const view = useRef<WebviewTag>(null)
  // A página só recebe o endereço inicial; depois navega sem recarregar a cada mudança
  const [first] = useState(() => data.url || BLANK)
  const [address, setAddress] = useState(data.url)
  const [loading, setLoading] = useState(false)
  const [nav, setNav] = useState({ back: false, forward: false })
  const editing = useRef(false)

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
    const onStart = (): void => setLoading(true)
    const onStop = (): void => setLoading(false)
    el.addEventListener('dom-ready', onReady)
    el.addEventListener('did-navigate', onNavigate)
    el.addEventListener('did-navigate-in-page', onNavigate)
    el.addEventListener('did-start-loading', onStart)
    el.addEventListener('did-stop-loading', onStop)
    return () => {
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
        <Btn onClick={() => newPage()}>{t('con.browser.new')}</Btn>
        <Btn onClick={() => useWorkspace.getState().removeNodes([id])}>{t('con.browser.close')}</Btn>
      </div>
      <Access id={id} />
      <webview ref={view} src={first} className="cp-browser__view" />
    </section>
  )
}
