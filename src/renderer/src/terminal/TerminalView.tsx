import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { SearchAddon } from '@xterm/addon-search'
import type { AgentKind } from '@shared/ipc'
import { Icon } from '../components/Icon'
import { token, useThemeKey } from '../components/theme'
import { startsFresh, takePendingPrompt, useWorkspace } from '../store/workspace'
import { findTalk, useTalks } from '../shell/talks'
import { gpuFor } from './gpu'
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

// Cada terminal montado na janela tem um número: o motor sabe para qual está mandando
// (nas janelas separadas, começa noutro ponto para nunca repetir)
let lastToken = location.hash.startsWith('#talk=') ? Date.now() % 1e9 : 0

interface Props {
  id: string
  workspaceId: string
  // Mudar o tipo ou a pasta abre o agente de novo. As outras opções (papel, modelo, bypass…) quem
  // sabe é o motor, que lê do projeto ao ligar o agente
  kind: AgentKind
  cwd?: string
  // Reiniciado agora: começa uma conversa nova em vez de continuar a última
  restarted?: boolean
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
// O motor guarda a tela e o histórico: um terminal que aparece recebe tudo pronto, e um que está
// fora da vista não recebe nada até voltar.
export function TerminalView({
  id,
  workspaceId,
  kind,
  cwd,
  restarted,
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
  useTalks((s) => s.projects)
  useWorkspace((s) => s.nodes.find((n) => n.id === id))
  const unloaded = findTalk(id)?.agent.data.unloaded === true
  const epoch = useWorkspace((s) => s.terminalEpochs[id])
  // Lidos só ao iniciar o processo (mudar não reinicia o agente)
  const latest = useRef({ onExit, onFocus, onCols, restarted, fontSize, fontFamily })
  latest.current = { onExit, onFocus, onCols, restarted, fontSize, fontFamily }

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

    fit.fit()
    latest.current.onCols?.(term.cols)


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

    const token = ++lastToken
    const offOutput = pty.onOutput(id, (data, whole) => {
      // Quem estava lendo o histórico continua na mesma linha quando a tela inteira é refeita
      const { viewportY, baseY } = term.buffer.active
      const reading = whole && viewportY < baseY ? viewportY : undefined
      term.write(data, () => {
        if (disposed) return
        if (reading !== undefined) term.scrollToLine(reading)
        pty.drawn(id, token, data.length)
      })
    })
    const offExit = pty.onExit(id, (code) => {
      term.write(`\r\n\x1b[90m${translate('view.terminal.exitedLine', { code })}\x1b[0m\r\n`)
      latest.current.onExit?.(code)
    })
    const input = term.onData((data) => pty.write(id, data))
    term.textarea?.addEventListener('focus', () => latest.current.onFocus?.())

    // À vista: nem fora da área visível da tela, nem escondido pela conversa, nem com a janela minimizada
    const gpu = gpuFor(term)
    let onScreen = true
    let shown = !document.hidden
    gpu.setShown(shown)
    const updateShown = (): void => {
      const now = onScreen && !document.hidden
      if (now === shown) return
      shown = now
      gpu.setShown(shown)
      pty.setVisible(id, token, shown)
    }
    const visibility = new IntersectionObserver((entries) => {
      onScreen = entries[entries.length - 1].isIntersecting
      updateShown()
    }, { rootMargin: '150px' })
    visibility.observe(el)
    document.addEventListener('visibilitychange', updateShown)

    pty
      .spawn({
        id,
        workspaceId,
        fresh: startsFresh(id, latest.current.restarted),
        prompt: takePendingPrompt(id),
        cols: term.cols,
        rows: term.rows,
        view: { token, visible: shown }
      }, useWorkspace.getState().workspaceId === workspaceId ? useWorkspace.getState().topology() : undefined)
      .catch((err: unknown) => {
        if (disposed) return
        // O Electron põe o nome do canal antes da mensagem
        const error = String(err).replace(/^.*Error invoking remote method '[^']*': (Error: )?/, '')
        term.write(`\r\n\x1b[33m${translate('view.terminal.openFailed', { error })}\x1b[0m\r\n`)
        latest.current.onExit?.(-1)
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
      pty.detach(id, token)
      visibility.disconnect()
      document.removeEventListener('visibilitychange', updateShown)
      resizeObserver.disconnect()
      el.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('mouseup', onMouseUp)
      input.dispose()
      offOutput()
      offExit()
      if (openTerminals.get(id) === term) openTerminals.delete(id)
      gpu.dispose()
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
      <div className="term-unloaded" style={hidden ? { display: 'none' } : undefined}>
        <Icon name="power" size={26} />
        <span>{t('view.terminal.unloadedBody')}</span>
        <button className="button" onClick={() => useWorkspace.getState().setUnloaded([id], false)}>
          {t('view.reload')}
        </button>
      </div>
    )
  }

  return (
    <div
      ref={hostRef}
      className="term-node__body"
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
      className="term-find"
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
        placeholder={t('view.find.placeholder')}
        aria-label={t('view.find.placeholder')}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          go(false, e.target.value)
        }}
      />
      <span className="term-find__count">{query ? (result.count ? t('view.find.count', { i: result.index + 1, n: result.count }) : t('view.find.none')) : ''}</span>
      <button
        type="button"
        className={`term-find__btn${caseSensitive ? ' is-on' : ''}`}
        title={t('view.find.matchCase')}
        aria-pressed={caseSensitive}
        onClick={() => {
          setCaseSensitive((v) => !v)
          setTimeout(() => go(), 0)
        }}
      >
        Aa
      </button>
      <button type="button" className="term-find__btn" title={t('view.find.previous')} onClick={() => go(true)}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 15l-6-6-6 6" /></svg>
      </button>
      <button type="button" className="term-find__btn" title={t('view.find.next')} onClick={() => go()}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <button type="button" className="term-find__btn" title={t('view.find.close')} onClick={onClose}>
        <Icon name="close" size={12} />
      </button>
    </div>
  )
}
