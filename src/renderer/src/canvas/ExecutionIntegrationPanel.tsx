import { useState } from 'react'
import type { ExecutionIntegration, ExecutionIntegrationAction } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { askConfirm } from '../dialogs/ConfirmDialog'

export function ExecutionIntegrationPanel({ boardId, taskId, integration }: {
  boardId: string
  taskId: number
  integration?: ExecutionIntegration
}): React.JSX.Element {
  const workspaceId = useWorkspace((state) => state.workspaceId)
  const [command, setCommand] = useState(integration?.testCommand ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const testCommand = integration?.configuredTestCommand ?? command
  const test = integration?.test
  const running = busy || test?.state === 'running'

  async function update(action: ExecutionIntegrationAction): Promise<void> {
    if (running) return
    if (action.type === 'land' && !(await askConfirm({ title: `Integrar na branch ${integration?.branch ?? ''}?`, message: 'O commit testado da combinação avança essa branch.', confirm: 'Integrar', icon: 'land' }))) return
    setBusy(true)
    setError('')
    try {
      await window.spacepart.bus.executionIntegration(workspaceId, boardId, taskId, action)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="delivery-card" aria-label="Integração Git" onClick={(event) => event.stopPropagation()}>
      <strong>Integração Git</strong>
      {integration ? (
        <>
          <p className="delivery-card__revision">
            <span>{integration.landedAt ? 'Integrada em' : 'Destino'} <strong>{integration.branch}</strong></span>
            <code title={integration.commit}>{integration.commit.slice(0, 12)}</code>
          </p>
          <small className="field__hint delivery-card__path" title={integration.repo}>{integration.repo}</small>
          {test && (
            <details>
              <summary>
                {test.state === 'pass' ? 'Teste passou' : test.state === 'fail' ? 'Teste falhou' :
                  test.state === 'running' ? 'Teste em andamento' : 'Teste interrompido'}
              </summary>
              <p>{new Date(test.at).toLocaleString()} {test.exitCode == null ? '' : '· saída ' + test.exitCode}</p>
              <code className="delivery-card__command">{integration.testCommand}</code>
              {test.output && <pre className="delivery-card__output">{test.output}</pre>}
            </details>
          )}
          {!integration.landedAt && (
            <>
              {integration.configuredTestCommand
                ? <code className="delivery-card__command">{testCommand}</code>
                : <label className="field">
                  <span className="field__label">Comando de teste da combinação</span>
                  <input className="input nodrag" value={command} maxLength={2000} disabled={running}
                    onChange={(event) => setCommand(event.target.value)} />
                </label>}
              <div className="delivery-card__actions">
                <button type="button" className="button" disabled={running || !testCommand.trim()}
                  onClick={() => void update({ type: 'test', commit: integration.commit, command: testCommand })}>Testar combinação</button>
                <button type="button" className="button button--primary" disabled={running || test?.state !== 'pass' || testCommand.trim() !== integration.testCommand}
                  onClick={() => void update({ type: 'land', commit: integration.commit })}>Integrar na branch</button>
                <button type="button" className="button" disabled={running}
                  onClick={() => void update({ type: 'prepare' })}>Preparar novamente</button>
              </div>
            </>
          )}
        </>
      ) : (
        <button type="button" className="button" disabled={running}
          onClick={() => void update({ type: 'prepare' })}>Preparar combinação</button>
      )}
      {busy && <p role="status">Processando integração…</p>}
      {error && <p role="alert" className="execution-dialog__error">{error}</p>}
    </section>
  )
}
