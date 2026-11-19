import { memo, useEffect, useRef, useState } from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import type { WebviewTag } from 'electron'
import { useWorkspace, type PortalFlowNode } from '../store/workspace'
import { EditableTitle } from './EditableTitle'
import { NodeHandles } from './NodeHandles'
import { Icon } from '../components/Icon'
import { useT } from '../i18n'

const BLANK = 'about:blank'

function normalizeUrl(input: string): string {
  const url = input.trim()
  if (!url) return BLANK
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url
  if (/^(localhost|127\.|\[::1\])/i.test(url)) return `http://${url}`
  return `https://${url}`
}

// Uma página web dentro do canvas. Terminais ligados a ela podem lê-la e agir nela
// (spacepart portal …); por isso o nó avisa o main qual é o conteúdo da página.
export const PortalNode = memo(function PortalNode({ id, data, selected }: NodeProps<PortalFlowNode>): React.JSX.Element {
  const { t } = useT()
  const { renameNode, removeNodes, setPortalUrl } = useWorkspace.getState()
  const viewRef = useRef<WebviewTag>(null)
  // O webview só recebe o endereço inicial; depois navega por loadURL, sem recarregar a cada mudança
  const [initialUrl] = useState(() => data.url || BLANK)
  const [address, setAddress] = useState(data.url)
  const [loading, setLoading] = useState(false)
  const [nav, setNav] = useState({ back: false, forward: false })
  const editingAddress = useRef(false)

  useEffect(() => {
    const view = viewRef.current!
    let wcId: number | null = null

    const onReady = (): void => {
      const current = view.getWebContentsId()
      if (current !== wcId) {
        wcId = current
        window.spacepart.portal.register(id, current)
      }
    }
    const onNavigate = (e: Electron.DidNavigateEvent | Electron.DidNavigateInPageEvent): void => {
      if ('isMainFrame' in e && !e.isMainFrame) return
      const url = e.url === BLANK ? '' : e.url
      setPortalUrl(id, url)
      if (!editingAddress.current) setAddress(url)
      setNav({ back: view.canGoBack(), forward: view.canGoForward() })
    }
    const onStart = (): void => setLoading(true)
    const onStop = (): void => setLoading(false)

    view.addEventListener('dom-ready', onReady)
    view.addEventListener('did-navigate', onNavigate)
    view.addEventListener('did-navigate-in-page', onNavigate)
    view.addEventListener('did-start-loading', onStart)
    view.addEventListener('did-stop-loading', onStop)
    return () => {
      view.removeEventListener('dom-ready', onReady)
      view.removeEventListener('did-navigate', onNavigate)
      view.removeEventListener('did-navigate-in-page', onNavigate)
      view.removeEventListener('did-start-loading', onStart)
      view.removeEventListener('did-stop-loading', onStop)
      if (wcId !== null) window.spacepart.portal.unregister(id, wcId)
    }
  }, [id, setPortalUrl])

  const go = (): void => {
    const url = normalizeUrl(address)
    setAddress(url === BLANK ? '' : url)
    viewRef.current?.loadURL(url).catch(() => undefined)
  }

  return (
    <div className={`portal-node${selected ? ' is-selected' : ''}`}>
      <NodeResizer
        minWidth={320}
        minHeight={220}
        isVisible={selected}
        lineClassName="node-resize-line"
        handleClassName="node-resize-handle"
      />
      <NodeHandles />
      <header className="node-header node-drag">
        <span className="portal-node__icon">◎</span>
        <EditableTitle className="node-title" value={data.title} onChange={(title) => renameNode(id, title)} />
        <span className="node-spacer" />
        <button className="icon-button icon-button--danger nodrag" title={t('canvas.portal.close')} onClick={() => removeNodes([id])}>
          <Icon name="close" size={14} />
        </button>
      </header>
      <div className="portal-node__bar">
        <button className="icon-button" title={t('common.back')} disabled={!nav.back} onClick={() => viewRef.current?.goBack()}>
          ‹
        </button>
        <button className="icon-button" title={t('canvas.portal.forward')} disabled={!nav.forward} onClick={() => viewRef.current?.goForward()}>
          ›
        </button>
        <button
          className="icon-button"
          title={t(loading ? 'canvas.portal.stop' : 'canvas.reload')}
          onClick={() => (loading ? viewRef.current?.stop() : viewRef.current?.reload())}
        >
          {loading ? '×' : '↻'}
        </button>
        <input
          className="portal-node__address nodrag"
          value={address}
          placeholder={t('canvas.portal.placeholder')}
          spellCheck={false}
          autoFocus={!data.url}
          onFocus={(e) => {
            editingAddress.current = true
            e.currentTarget.select()
          }}
          onBlur={() => (editingAddress.current = false)}
          onChange={(e) => setAddress(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              go()
              e.currentTarget.blur()
            }
          }}
        />
      </div>
      <div className="portal-node__body nodrag nowheel nopan">
        <webview ref={viewRef} src={initialUrl} className="portal-node__view" />
      </div>
    </div>
  )
})
