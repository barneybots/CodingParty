import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import type { AgentKind, TerminalHost } from '@shared/ipc'
import { neonTerminalTheme } from './xterm-theme'

interface Props {
  id: string
  workspaceId: string
  kind: AgentKind
  cwd?: string
  // Lido só ao iniciar o processo: trocar o papel não reinicia o agente
  roleId?: string
  host?: TerminalHost
  autoFocus?: boolean
  onExit?: (exitCode: number) => void
  onFocus?: () => void
}

// Um terminal xterm.js ligado a um processo real (node-pty) no main.
// Se o processo já estava rodando (troca de workspace), redesenha a saída anterior.
export function TerminalView({ id, workspaceId, kind, cwd, roleId, host, autoFocus, onExit, onFocus }: Props): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  // Papel e host são lidos só ao iniciar o processo (mudar não reinicia o agente)
  const callbacks = useRef({ onExit, onFocus, roleId, host })
  callbacks.current = { onExit, onFocus, roleId, host }

  useEffect(() => {
    const host = hostRef.current!
    const { pty } = window.spacepart
    let disposed = false

    const term = new Terminal({
      theme: neonTerminalTheme,
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--font-mono'),
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 10_000,
      allowProposedApi: true
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(host)

    try {
      const webgl = new WebglAddon()
      webgl.onContextLoss(() => webgl.dispose())
      term.loadAddon(webgl)
    } catch {
      // sem WebGL: o xterm usa o renderizador DOM padrão
    }

    fit.fit()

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
      term.write(`\r\n\x1b[90m[processo encerrado com código ${code}]\x1b[0m\r\n`)
      callbacks.current.onExit?.(code)
    })
    const input = term.onData((data) => pty.write(id, data))
    term.textarea?.addEventListener('focus', () => callbacks.current.onFocus?.())

    pty
      .spawn({
        id,
        workspaceId,
        kind,
        cwd,
        roleId: callbacks.current.roleId,
        host: callbacks.current.host,
        cols: term.cols,
        rows: term.rows
      })
      .then(({ replay, offset }) => {
        if (disposed) return
        if (replay) term.write(replay)
        replayEnd = offset
        for (const [data, end] of queued) if (end > replayEnd) term.write(data)
        queued.length = 0
        ready = true
      })

    const resizeObserver = new ResizeObserver(() => {
      if (!host.offsetWidth || !host.offsetHeight) return
      fit.fit()
      pty.resize(id, term.cols, term.rows)
    })
    resizeObserver.observe(host)

    if (autoFocus) term.focus()

    return () => {
      disposed = true
      resizeObserver.disconnect()
      input.dispose()
      offData()
      offExit()
      term.dispose()
    }
  }, [id, workspaceId, kind, cwd, autoFocus])

  // nodrag/nowheel/nopan: dentro do terminal o mouse seleciona texto e a roda rola o histórico,
  // em vez de mover o nó ou o canvas.
  return <div ref={hostRef} className="term-node__body nodrag nowheel nopan" />
}
