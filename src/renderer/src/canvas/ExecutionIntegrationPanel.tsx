import { useState } from 'react'
import type { ExecutionIntegration, ExecutionIntegrationAction } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { askConfirm } from '../dialogs/ConfirmDialog'
import { useT } from '../i18n'

export function ExecutionIntegrationPanel({ boardId, taskId, integration }: {
  boardId: string
  taskId: number
  integration?: ExecutionIntegration
}): React.JSX.Element {
  const { t, locale } = useT()
  const workspaceId = useWorkspace((state) => state.workspaceId)
  const [command, setCommand] = useState(integration?.testCommand ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const testCommand = integration?.configuredTestCommand ?? command
  const test = integration?.test
  const running = busy || test?.state === 'running'

  async function update(action: ExecutionIntegrationAction): Promise<void> {
    if (running) return
    if (action.type === 'land' && !(await askConfirm({ title: t('execution.integration.confirmTitle', { branch: integration?.branch ?? '' }), message: t('execution.integration.confirmMessage'), confirm: t('execution.integration.confirm'), icon: 'land' }))) return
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
    <section className="delivery-card" aria-label={t('execution.integration.title')} onClick={(event) => event.stopPropagation()}>
      <strong>{t('execution.integration.title')}</strong>
      {integration ? (
        <>
          <p className="delivery-card__revision">
            <span>{integration.landedAt ? t('execution.integration.landedIn') : t('execution.integration.target')} <strong>{integration.branch}</strong></span>
            <code title={integration.commit}>{integration.commit.slice(0, 12)}</code>
          </p>
          <small className="field__hint delivery-card__path" title={integration.repo}>{integration.repo}</small>
          {test && (
            <details>
              <summary>
                {t(test.state === 'pass' ? 'execution.integration.testPassed' : test.state === 'fail' ? 'execution.integration.testFailed' :
                  test.state === 'running' ? 'execution.integration.testRunning' : 'execution.integration.testInterrupted')}
              </summary>
              <p>{new Date(test.at).toLocaleString(locale)} {test.exitCode == null ? '' : t('execution.integration.exitCode', { code: test.exitCode })}</p>
              <code className="delivery-card__command">{integration.testCommand}</code>
              {test.output && <pre className="delivery-card__output">{test.output}</pre>}
            </details>
          )}
          {!integration.landedAt && (
            <>
              {integration.configuredTestCommand
                ? <code className="delivery-card__command">{testCommand}</code>
                : <label className="field">
                  <span className="field__label">{t('execution.integration.testCommand')}</span>
                  <input className="input nodrag" value={command} maxLength={2000} disabled={running}
                    onChange={(event) => setCommand(event.target.value)} />
                </label>}
              <div className="delivery-card__actions">
                <button type="button" className="button" disabled={running || !testCommand.trim()}
                  onClick={() => void update({ type: 'test', commit: integration.commit, command: testCommand })}>{t('execution.integration.test')}</button>
                <button type="button" className="button button--primary" disabled={running || test?.state !== 'pass' || testCommand.trim() !== integration.testCommand}
                  onClick={() => void update({ type: 'land', commit: integration.commit })}>{t('execution.integration.land')}</button>
                <button type="button" className="button" disabled={running}
                  onClick={() => void update({ type: 'prepare' })}>{t('execution.integration.prepareAgain')}</button>
              </div>
            </>
          )}
        </>
      ) : (
        <button type="button" className="button" disabled={running}
          onClick={() => void update({ type: 'prepare' })}>{t('execution.integration.prepare')}</button>
      )}
      {busy && <p role="status">{t('execution.integration.processing')}</p>}
      {error && <p role="alert" className="execution-dialog__error">{error}</p>}
    </section>
  )
}
