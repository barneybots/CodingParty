import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import type { SetupItemId } from '@shared/ipc'

// Janela de instalação: instala ou atualiza um agente (ou o Node.js e o Git) sem terminal no
// canvas e sem precisar de um workspace aberto. O comando roda no app (ver setup-runner.ts) e a
// saída aparece aqui.

interface SetupRunState {
  open: boolean
  label: string
  command?: string
  runId?: string
  log: string
  done: boolean
  code?: number
  error?: string
  // Sobe a cada instalação terminada: quem mostra o que está instalado confere de novo
  tick: number
}

export const useSetupRun = create<SetupRunState>(() => ({ open: false, label: '', log: '', done: false, tick: 0 }))

let subscribed = false
function listen(): void {
  if (subscribed) return
  subscribed = true
  window.spacepart.app.onSetupRun((ev) => {
    const s = useSetupRun.getState()
    if (ev.runId !== s.runId) return
    if (ev.text) useSetupRun.setState({ log: (s.log + ev.text).slice(-60000) })
    if (ev.done) {
      useSetupRun.setState({ done: true, code: ev.code, tick: s.tick + 1 })
      // As versões guardadas ficam velhas depois de atualizar
      void window.spacepart.app.agentUpdates(true)
    }
  })
}

export async function startSetupRun(id: SetupItemId, action: 'install' | 'update', label: string): Promise<void> {
  listen()
  if (useSetupRun.getState().open && !useSetupRun.getState().done) return
  useSetupRun.setState({ open: true, label, log: '', done: false, code: undefined, error: undefined, command: undefined, runId: undefined })
  const result = await window.spacepart.app.setupRun(id, action)
  if ('error' in result) useSetupRun.setState({ error: result.error, done: true })
  else useSetupRun.setState({ runId: result.runId, command: result.command })
}

// Node.js e Git pedidos no instalador: a janela só abre se faltar algum dos dois
export async function startToolsSetup(): Promise<void> {
  listen()
  if (useSetupRun.getState().open && !useSetupRun.getState().done) return
  const result = await window.spacepart.app.setupTools()
  if ('nothing' in result) return
  useSetupRun.setState({ open: true, label: 'Ferramentas dos agentes', log: '', done: false, code: undefined, error: undefined, command: undefined, runId: undefined })
  if ('error' in result) useSetupRun.setState({ error: result.error, done: true })
  else useSetupRun.setState({ runId: result.runId, command: result.command })
}

export function SetupRunDialog(): React.JSX.Element | null {
  const { open, label, command, log, done, code, error } = useSetupRun()
  const logRef = useRef<HTMLPreElement>(null)
  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [log])
  if (!open) return null

  const close = (): void => {
    if (!done) return
    useSetupRun.setState({ open: false })
  }
  const status = error
    ? error
    : !done
      ? 'Rodando… pode levar alguns minutos.'
      : code === 0
        ? 'Pronto. Agentes que já estavam abertos continuam na versão antiga até reiniciar (↻).'
        : `Não deu certo (código ${code}). Veja a saída acima; se um agente desse tipo estava aberto, feche-o e tente de novo.`

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog setup-run" tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{label}</h2>
        {command && <code className="setup-run__command">{command}</code>}
        <pre className="setup-run__log" ref={logRef}>
          {log || (done ? '' : 'Começando…')}
        </pre>
        <p className={`setup-run__status${done && (error || code !== 0) ? ' is-error' : done ? ' is-ok' : ''}`}>{status}</p>
        <div className="dialog__actions">
          {!done && (
            <button className="button button--left" onClick={() => window.spacepart.app.setupCancel()}>
              Cancelar
            </button>
          )}
          <button className="button button--primary" disabled={!done} onClick={close}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}
