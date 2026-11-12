import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { pendingGitDelivery, type BoardAction, type BoardTask, type DeliveryAction, type DeliveryDiff } from '@shared/ipc'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'

const TEST_LABELS = {
  running: 'Executando',
  pass: 'Passou',
  fail: 'Falhou',
  interrupted: 'Interrompido'
} as const

export function TaskDeliveryPanel({ boardId, task, terminals, available, readOnly, holder, act }: {
  boardId: string
  task: BoardTask
  terminals: TerminalFlowNode[]
  available: boolean
  readOnly?: boolean
  holder?: string
  act(action: BoardAction): void
}): React.JSX.Element {
  const workspaceId = useWorkspace((state) => state.workspaceId)
  const [submitting, setSubmitting] = useState(false)
  const [terminalId, setTerminalId] = useState('')
  const [commit, setCommit] = useState('')
  const [base, setBase] = useState('')
  const [summary, setSummary] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [diffId, setDiffId] = useState<string>()
  const receipt = task.delivery
  const pending = readOnly ? undefined : pendingGitDelivery(task)
  const local = terminals.filter((terminal) => terminal.data.cwd && (!task.checkout || terminal.data.cwd === task.checkout.cwd) && (!terminal.data.host || terminal.data.host.type === 'local'))
  const selected = local.find((terminal) => terminal.id === terminalId) ??
    local.find((terminal) => terminal.id === holder) ?? local[0]
  const running = receipt?.test?.state === 'running'

  async function update(action: DeliveryAction): Promise<void> {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await window.spacepart.bus.taskDelivery(workspaceId, boardId, task.id, action)
      if (action.type === 'submit') setSubmitting(false)
      if (action.type === 'review') setNote('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="delivery-card" aria-label="Entrega Git" onClick={(event) => event.stopPropagation()}>
      <strong>Entrega Git</strong>
      {receipt && (
        <>
          <p className="delivery-card__revision">
            <span>{receipt.review?.decision === 'approved' ? 'Aprovada' : receipt.review?.decision === 'rejected' ? 'Devolvida' : 'Aguarda revisão'}</span>
            <code title={receipt.commit}>{receipt.commit.slice(0, 12)}</code>
            {receipt.branch && <code>{receipt.branch}</code>}
            <span>por {receipt.author}</span>
          </p>
          {receipt.summary && <p>{receipt.summary}</p>}
          <button type="button" className="button" onClick={() => setDiffId(receipt.id)}>Ver diff</button>
          {receipt.testCommand ? (
            <div>
              <p>Teste do commit · {receipt.test ? TEST_LABELS[receipt.test.state] : 'Pendente'}</p>
              <code className="delivery-card__command">{receipt.testCommand}</code>
              {receipt.test?.output && (
                <details>
                  <summary>Saída do teste{receipt.test.exitCode == null ? '' : ' · código ' + receipt.test.exitCode}</summary>
                  <pre className="delivery-card__output">{receipt.test.output}</pre>
                </details>
              )}
              {pending && (
                <button type="button" className="button" disabled={busy || running}
                  onClick={() => void update({ type: 'test', deliveryId: receipt.id, command: receipt.testCommand! })}>
                  {running ? 'Rodando teste…' : 'Rodar teste do commit'}
                </button>
              )}
            </div>
          ) : <p className="field__hint">Sem comando de teste na configuração deste commit.</p>}
          {receipt.review?.note && <p>{receipt.review.reviewer} · {receipt.review.note}</p>}
        </>
      )}
      {pending && (
        <div className="delivery-card__review">
          <label className="field">
            <span className="field__label">Nota da revisão</span>
            <textarea className="input nodrag nowheel" rows={2} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} />
          </label>
          <div className="delivery-card__actions">
            <button type="button" className="button" disabled={busy || running || !note.trim()}
              onClick={() => void update({ type: 'review', decision: 'rejected', deliveryId: pending.id, note })}>Pedir ajustes</button>
            <button type="button" className="button button--primary"
              disabled={busy || running || Boolean(pending.testCommand && pending.test?.state !== 'pass')}
              onClick={() => void update({ type: 'review', decision: 'approved', deliveryId: pending.id, note })}>Aprovar entrega</button>
          </div>
        </div>
      )}
      {available && (
        <>
          <label className="delivery-card__require">
            <input type="checkbox" disabled={Boolean(task.checkout)} checked={task.requiredDeliveryStage === task.stage}
              onChange={(event) => act({ type: 'require-git', taskId: task.id, required: event.target.checked })} />
            Exigir commit e revisão nesta etapa
          </label>
          {local.length > 0 && (
            submitting ? (
              <form className="delivery-card__review" onSubmit={(event) => {
                event.preventDefault()
                if (selected) void update({ type: 'submit', terminalId: selected.id, commit, base, summary })
              }}>
                <label className="field">
                  <span className="field__label">Terminal local</span>
                  <select className="input nodrag" value={selected?.id ?? ''} onChange={(event) => setTerminalId(event.target.value)}>
                    {local.map((terminal) => <option key={terminal.id} value={terminal.id}>{terminal.data.title}</option>)}
                  </select>
                  {selected && <small className="field__hint">{selected.data.cwd}</small>}
                </label>
                <label className="field">
                  <span className="field__label">Commit entregue</span>
                  <input className="input nodrag" placeholder="HEAD, se vazio" maxLength={64} value={commit} onChange={(event) => setCommit(event.target.value)} />
                </label>
                {!task.checkout && (<label className="field">
                  <span className="field__label">Commit base</span>
                  <input className="input nodrag" placeholder="Primeiro pai, se vazio" maxLength={64} value={base} onChange={(event) => setBase(event.target.value)} />
                </label>)}
                <label className="field">
                  <span className="field__label">Resumo</span>
                  <textarea className="input nodrag nowheel" rows={2} maxLength={2000} value={summary} onChange={(event) => setSummary(event.target.value)} />
                </label>
                <div className="delivery-card__actions">
                  <button type="button" className="button" disabled={busy} onClick={() => setSubmitting(false)}>Cancelar</button>
                  <button type="submit" className="button button--primary" disabled={busy || !selected}>Registrar entrega</button>
                </div>
              </form>
            ) : <button type="button" className="button" onClick={() => setSubmitting(true)}>Registrar entrega Git</button>
          )}
        </>
      )}
      {error && <p role="alert" className="execution-dialog__error">{error}</p>}
      {receipt && diffId === receipt.id && createPortal(
        <DeliveryDiffDialog key={diffId} commit={receipt.commit} close={() => setDiffId(undefined)}
          workspaceId={workspaceId} boardId={boardId} taskId={task.id} deliveryId={receipt.id} />,
        document.body
      )}
    </section>
  )
}

function DeliveryDiffDialog({ commit, close, workspaceId, boardId, taskId, deliveryId }: {
  commit: string
  close(): void
  workspaceId: string
  boardId: string
  taskId: number
  deliveryId: string
}): React.JSX.Element {
  const label = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [diff, setDiff] = useState<DeliveryDiff>()
  const [error, setError] = useState('')
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    let active = true
    void window.spacepart.bus.taskDelivery(workspaceId, boardId, taskId, { type: 'diff', deliveryId }).then(
      (result) => { if (active && result) setDiff(result) },
      (failure) => { if (active) setError(failure instanceof Error ? failure.message : String(failure)) }
    )
    return () => { active = false; element?.close() }
  }, [workspaceId, boardId, taskId, deliveryId])

  return (
    <dialog ref={dialog} className="dialog execution-dialog delivery-diff" aria-labelledby={label}
      onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation() }}
      onCancel={(event) => { event.preventDefault(); close() }}>
      <h2 id={label} className="dialog__title">Alterações do commit <code>{commit.slice(0, 12)}</code></h2>
      {error && <p role="alert">{error}</p>}
      {!diff && !error && <p role="status">Carregando diff…</p>}
      {diff && (
        <>
          {diff.stats && <pre>{diff.stats}</pre>}
          {diff.truncated && <p>Mostrando o início do diff. Abra os commits no Git para consultar o restante.</p>}
          <pre className="delivery-diff__patch">{diff.patch || 'Nenhuma alteração entre os commits.'}</pre>
        </>
      )}
      <div className="dialog__actions"><button type="button" className="button" onClick={close}>Fechar</button></div>
    </dialog>
  )
}
