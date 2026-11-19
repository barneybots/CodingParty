import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebglAddon } from '@xterm/addon-webgl'
import { SearchAddon } from '@xterm/addon-search'
import type { AgentKind, ClaudeModel, TerminalHost } from '@shared/ipc'
import { Icon } from '../components/Icon'
import { token, useThemeKey } from '../components/theme'
import { takePendingPrompt, takeReloading, useWorkspace } from '../store/workspace'
import { terminalTheme } from './xterm-theme'
import { t as translate } from '@shared/i18n'
import { useT } from '../i18n'

// Terminais abertos, para depuração e para a verificação automática (tests/e2e) lerem o texto:
// com o renderizador WebGL, o texto do terminal não existe no HTML.
const openTerminals = new Map<string, Terminal>()

export function terminalText(id: string, lastLines = 200): string {
  const term = openTerminals.get(id)
  if (!term) return ''
  const buffer = term.buffer.active
  const lines: string[] = []
  for (let i = Math.max(0, buffer.length - lastLines); i < buffer.length; i++) {
    const line = buffer.getLine(i)
    const content = line?.translateToString(true) ?? ''
    // Linha longa que o terminal quebrou: junta de volta com a anterior
    if (line?.isWrapped && lines.length) lines[lines.length - 1] += content
    else lines.push(content)
  }
  return lines.join('\n').replace(/\n+$/, '')
}

// Fonte escolhida primeiro, depois as mono do tema (se a escolhida não estiver instalada)
function fontStack(name?: string): string {
  const base = getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim()
  return name ? `"${name}", ${base}` : base
}

const MOUSE_EVENTS = ['mousedown', 'mouseup', 'mousemove', 'click', 'dblclick', 'wheel'] as const
// Eventos que nós mesmos recriamos com a posição corrigida (não corrigir de novo)
const corrected = new WeakSet<Event>()

// O canvas encolhe ou aumenta o terminal com uma transformação CSS (zoom), mas o xterm calcula a
// célula do mouse como se o tamanho fosse o real. Com zoom em 66%, um clique no meio da tela
// virava um clique mais à direita e mais abaixo: botões de programas como o Freebuff não
// respondiam e a seleção de texto saía deslocada. Aqui cada evento de mouse é recriado com a
// posição convertida para o tamanho sem zoom, antes de o xterm vê-lo.
function fixMouseForZoom(el: HTMLElement): () => void {
  let dragging = false

  const redispatch = (e: Event): void => {
    if (corrected.has(e) || !(e instanceof MouseEvent) || !e.target) return
    const screen = el.querySelector<HTMLElement>('.xterm-screen')
    if (!screen?.offsetWidth) return
    const rect = screen.getBoundingClientRect()
    const zoom = rect.width / screen.offsetWidth
    if (Math.abs(zoom - 1) < 0.01) return

    e.stopImmediatePropagation()
    const init: MouseEventInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      detail: e.detail,
      screenX: e.screenX,
      screenY: e.screenY,
      clientX: rect.left + (e.clientX - rect.left) / zoom,
      clientY: rect.top + (e.clientY - rect.top) / zoom,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      button: e.button,
      buttons: e.buttons,
      relatedTarget: e.relatedTarget
    }
    const fixed =
      e instanceof WheelEvent
        ? new WheelEvent(e.type, { ...init, deltaX: e.deltaX, deltaY: e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode })
        : new MouseEvent(e.type, init)
    corrected.add(fixed)
    if (!e.target.dispatchEvent(fixed)) e.preventDefault()
  }

  // Ao arrastar (seleção de texto), o mouse pode sair do terminal: o xterm ouve o documento
  // inteiro, então esses movimentos também são corrigidos enquanto o botão está pressionado.
  const onDown = (e: Event): void => {
    if (!corrected.has(e)) dragging = true
    redispatch(e)
  }
  const onWindowMove = (e: Event): void => {
    if (dragging && !el.contains(e.target as Node)) redispatch(e)
  }
  const onWindowUp = (e: Event): void => {
    if (dragging && !el.contains(e.target as Node)) redispatch(e)
    if (!corrected.has(e)) dragging = false
  }

  for (const type of MOUSE_EVENTS) {
    el.addEventListener(type, type === 'mousedown' ? onDown : redispatch, { capture: true, passive: false })
  }
  window.addEventListener('mousemove', onWindowMove, true)
  window.addEventListener('mouseup', onWindowUp, true)

  return () => {
    for (const type of MOUSE_EVENTS) {
      el.removeEventListener(type, type === 'mousedown' ? onDown : redispatch, { capture: true })
    }
    window.removeEventListener('mousemove', onWindowMove, true)
    window.removeEventListener('mouseup', onWindowUp, true)
  }
}

interface Props {
  id: string
  workspaceId: string
  kind: AgentKind
  cwd?: string
  // Lido só ao iniciar o processo: trocar o papel não reinicia o agente
  roleId?: string
  host?: TerminalHost
  // Continuar a última conversa do agente (ao reabrir o app)
  resume?: boolean
  // Outro agente do mesmo tipo na mesma pasta (o OpenCode sem conversa anotada não retoma)
  sharesFolder?: boolean
  bypass?: boolean
  model?: ClaudeModel
  fontSize: number
  // Fonte do terminal (nome); sem ela, a fonte mono do tema
  fontFamily?: string
  autoFocus?: boolean
  // Colunas que cabem no terminal, a cada mudança de tamanho
  onCols?: (cols: number) => void
  // Escondido (visão de conversa): continua montado, só não aparece
  hidden?: boolean
  onExit?: (exitCode: number) => void
  onFocus?: () => void
}

// Um terminal xterm.js ligado a um processo real (node-pty) no main.
// Se o processo já estava rodando (troca de workspace), redesenha a saída anterior.
export function TerminalView({
  id,
  workspaceId,
  kind,
  cwd,
  roleId,
  host,
  resume,
  sharesFolder,
  bypass,
  model,
  fontSize,
  fontFamily,
  autoFocus,
  onExit,
  onFocus,
  onCols,
  hidden
}: Props): React.JSX.Element {
  const { t } = useT()
  const hostRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const searchRef = useRef<SearchAddon | null>(null)
  // Busca no terminal (Ctrl+F)
  const [finding, setFinding] = useState(false)
  const openFind = useRef(() => setFinding(true))
  const unloaded = useWorkspace((s) => s.nodes.some((n) => n.id === id && n.type === 'terminal' && n.data.unloaded === true))
  const epoch = useWorkspace((s) => s.terminalEpochs[id])
  // Lidos só ao iniciar o processo (mudar não reinicia o agente)
  const latest = useRef({ onExit, onFocus, onCols, roleId, host, resume, sharesFolder, bypass, model, fontSize, fontFamily })
  latest.current = { onExit, onFocus, onCols, roleId, host, resume, sharesFolder, bypass, model, fontSize, fontFamily }

  useEffect(() => {
    // Descarregado: sem processo nem tela até a pessoa pedir de volta
    if (unloaded) {
      window.spacepart.pty.kill(id)
      return
    }
    const el = hostRef.current!
    const { pty, clipboard } = window.spacepart
    let disposed = false

    const term = new Terminal({
      theme: terminalTheme(),
      fontFamily: fontStack(latest.current.fontFamily),
      fontSize: latest.current.fontSize,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 10_000,
      allowProposedApi: true
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    // Tabela Unicode 11: emojis (📁, ✅…) ocupam duas colunas, como nos terminais modernos.
    // Na tabela padrão eles contam como uma, e interfaces como a do Freebuff entortam.
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'
    const search = new SearchAddon()
    term.loadAddon(search)
    searchRef.current = search
    term.open(el)
    termRef.current = term
    fitRef.current = fit
    openTerminals.set(id, term)

    try {
      const webgl = new WebglAddon()
      webgl.onContextLoss(() => webgl.dispose())
      term.loadAddon(webgl)
    } catch {
      // sem WebGL: o xterm usa o renderizador DOM padrão
    }

    fit.fit()
    latest.current.onCols?.(term.cols)

    const offMouseFix = fixMouseForZoom(el)

    // Copiar e colar como no Windows Terminal: Ctrl+C copia se houver seleção (senão
    // interrompe, como sempre), Ctrl+Shift+C copia, Ctrl+V / Ctrl+Shift+V colam.
    const copy = (): void => {
      const text = term.getSelection()
      if (!text) return
      clipboard.writeText(text)
      term.clearSelection()
    }
    const paste = async (): Promise<void> => {
      const text = await clipboard.readText()
      // Sem texto (por exemplo, uma imagem copiada), manda o Ctrl+V para o programa,
      // que pode saber colar imagens sozinho.
      if (text) term.paste(text)
      else pty.write(id, '\x16')
    }
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !e.ctrlKey || e.altKey || e.metaKey) return true
      if (e.code === 'KeyF' && !e.shiftKey) {
        e.preventDefault()
        openFind.current()
        return false
      }
      if (e.code === 'KeyC' && (e.shiftKey || term.hasSelection())) {
        e.preventDefault()
        copy()
        return false
      }
      if (e.code === 'KeyV') {
        e.preventDefault()
        paste()
        return false
      }
      return true
    })
    // Botão direito: copia a seleção ou, sem seleção, cola
    const onContextMenu = (e: MouseEvent): void => {
      e.preventDefault()
      if (term.hasSelection()) copy()
      else paste()
    }
    el.addEventListener('contextmenu', onContextMenu)
    // Copiar ao selecionar (opcional): ao soltar o mouse, a seleção já vai para a área de transferência
    const onMouseUp = (): void => {
      if (useWorkspace.getState().prefs.copyOnSelect && term.hasSelection()) clipboard.writeText(term.getSelection())
    }
    window.addEventListener('mouseup', onMouseUp)

    // Até o spawn responder, a saída nova fica na fila; depois, só entra o que veio
    // depois do fim do histórico (offset), para nada aparecer duplicado.
    let ready = false
    let replayEnd = 0
    const queued: [string, number][] = []

    const offData = pty.onData(id, (data, offset) => {
      if (ready) term.write(data)
      else queued.push([data, offset])
    })
    const offExit = pty.onExit(id, (code) => {
      term.write(`\r\n\x1b[90m${translate('canvas.terminal.exitedLine', { code })}\x1b[0m\r\n`)
      latest.current.onExit?.(code)
    })
    const input = term.onData((data) => pty.write(id, data))
    term.textarea?.addEventListener('focus', () => latest.current.onFocus?.())

    pty
      .spawn({
        id,
        workspaceId,
        kind,
        cwd,
        roleId: latest.current.roleId,
        host: latest.current.host,
        resume: takeReloading(id) || latest.current.resume,
        sharesFolder: latest.current.sharesFolder,
        prompt: takePendingPrompt(id),
        bypass: latest.current.bypass,
        model: latest.current.model,
        cols: term.cols,
        rows: term.rows
      }, useWorkspace.getState().topology())
      .then(({ replay, offset }) => {
        if (disposed) return
        if (replay) term.write(replay)
        replayEnd = offset
        for (const [data, end] of queued) if (end > replayEnd) term.write(data)
        queued.length = 0
        ready = true
      })

    // O xterm se ajusta a cada quadro; o processo só recebe o tamanho final (numa animação ou
    // num arraste de divisória, o agente não redesenha a tela dele dezenas de vezes)
    let resizeTimer: ReturnType<typeof setTimeout> | undefined
    const resizeObserver = new ResizeObserver(() => {
      if (!el.offsetWidth || !el.offsetHeight) return
      fit.fit()
      latest.current.onCols?.(term.cols)
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        if (!disposed) pty.resize(id, term.cols, term.rows)
      }, 90)
    })
    resizeObserver.observe(el)

    if (autoFocus) term.focus()

    return () => {
      disposed = true
      clearTimeout(resizeTimer)
      offMouseFix()
      resizeObserver.disconnect()
      el.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('mouseup', onMouseUp)
      input.dispose()
      offData()
      offExit()
      if (openTerminals.get(id) === term) openTerminals.delete(id)
      term.dispose()
      termRef.current = null
      fitRef.current = null
      searchRef.current = null
    }
  }, [id, workspaceId, kind, cwd, autoFocus, unloaded, epoch])

  // Fonte muda sem recriar o terminal
  useEffect(() => {
    const term = termRef.current
    if (!term || term.options.fontSize === fontSize) return
    term.options.fontSize = fontSize
    fitRef.current?.fit()
    window.spacepart.pty.resize(id, term.cols, term.rows)
  }, [fontSize, id])

  // Fonte muda sem recriar o terminal
  useEffect(() => {
    const term = termRef.current
    const stack = fontStack(fontFamily)
    if (!term || term.options.fontFamily === stack) return
    term.options.fontFamily = stack
    fitRef.current?.fit()
    window.spacepart.pty.resize(id, term.cols, term.rows)
    latest.current.onCols?.(term.cols)
  }, [fontFamily, id])

  // Tema ou destaque mudou: só troca as cores
  const themeKey = useThemeKey()
  useEffect(() => {
    const term = termRef.current
    if (term) term.options.theme = terminalTheme()
  }, [themeKey])

  if (unloaded) {
    return (
      <div className="term-unloaded nodrag" style={hidden ? { display: 'none' } : undefined}>
        <Icon name="power" size={26} />
        <span>{t('canvas.terminal.unloadedBody')}</span>
        <button className="button" onClick={() => useWorkspace.getState().setUnloaded([id], false)}>
          {t('canvas.reload')}
        </button>
      </div>
    )
  }

  // nodrag/nowheel/nopan: dentro do terminal o mouse seleciona texto e a roda rola o histórico,
  // em vez de mover o nó ou o canvas.
  return (
    <div
      ref={hostRef}
      className="term-node__body nodrag nowheel nopan"
      data-terminal-id={id}
      style={hidden ? { display: 'none' } : undefined}
    >
      {finding && (
        <TerminalFind
          search={searchRef}
          onClose={() => {
            setFinding(false)
            searchRef.current?.clearDecorations()
            termRef.current?.clearSelection()
            termRef.current?.focus()
          }}
        />
      )}
    </div>
  )
}

// Barra de busca no terminal: Enter vai para a próxima, Shift+Enter para a anterior, Esc fecha
function TerminalFind({ search, onClose }: { search: React.RefObject<SearchAddon | null>; onClose(): void }): React.JSX.Element {
  const { t } = useT()
  const [query, setQuery] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [result, setResult] = useState<{ index: number; count: number }>({ index: -1, count: 0 })
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
    const off = search.current?.onDidChangeResults((r) => setResult({ index: r.resultIndex, count: r.resultCount }))
    return () => off?.dispose()
  }, [search])

  const options = (): Parameters<SearchAddon['findNext']>[1] => {
    const accent = token('--accent') || '#ffffff'
    return {
      caseSensitive,
      decorations: {
        matchBackground: '#a1a1aa55',
        matchOverviewRuler: '#a1a1aa',
        activeMatchBackground: accent + '88',
        activeMatchColorOverviewRuler: accent
      }
    }
  }
  const go = (backward = false, text = query): void => {
    if (!text) {
      search.current?.clearDecorations()
      setResult({ index: -1, count: 0 })
      return
    }
    if (backward) search.current?.findPrevious(text, options())
    else search.current?.findNext(text, { ...options(), incremental: text !== query })
  }

  return (
    <div
      className="term-find nodrag"
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') onClose()
        else if (e.key === 'Enter') go(e.shiftKey)
      }}
    >
      <input
        ref={inputRef}
        className="term-find__input"
        placeholder={t('canvas.find.placeholder')}
        aria-label={t('canvas.find.placeholder')}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          go(false, e.target.value)
        }}
      />
      <span className="term-find__count">{query ? (result.count ? t('canvas.find.count', { i: result.index + 1, n: result.count }) : t('canvas.find.none')) : ''}</span>
      <button
        type="button"
        className={`term-find__btn${caseSensitive ? ' is-on' : ''}`}
        title={t('canvas.find.matchCase')}
        aria-pressed={caseSensitive}
        onClick={() => {
          setCaseSensitive((v) => !v)
          setTimeout(() => go(), 0)
        }}
      >
        Aa
      </button>
      <button type="button" className="term-find__btn" title={t('canvas.find.previous')} onClick={() => go(true)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 15l-6-6-6 6" /></svg>
      </button>
      <button type="button" className="term-find__btn" title={t('canvas.find.next')} onClick={() => go()}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <button type="button" className="term-find__btn" title={t('canvas.find.close')} onClick={onClose}>
        <Icon name="close" size={12} />
      </button>
    </div>
  )
}
