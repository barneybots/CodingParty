import { useState } from 'react'
import { pendingGitDelivery, type BoardTask, type DeliveryAction, type DeliveryDiff, type ExecutionIntegration, type ExecutionIntegrationAction } from '@shared/ipc'
import type { Key } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace } from '../store/workspace'
import { terminals } from './agents'
import { act } from './board'
import { Diff } from './Console'
import { choose } from './state'
import { Btn } from './ui'

const errorText = (error: unknown): string => String(error).replace(/^.*Error invoking remote method '[^']*': (Error: )?/, '')

const TEST: Record<'running' | 'pass' | 'fail' | 'interrupted', Key> = {
  running: 'execution.delivery.test.running', pass: 'execution.panel.test.pass', fail: 'execution.panel.test.fail', interrupted: 'execution.panel.test.interrupted'
}
const TONE = { running: '', pass: 'cp-ok', fail: 'cp-error', interrupted: 'cp-warn' }

const Output = ({ title, text }: { title: string; text: string }): React.JSX.Element => (
  <details className="cp-did"><summary>{title}</summary><pre className="cp-did__result">{text}</pre></details>
)

// Entrega por commit: o que mudou, o teste e a decisão de quem revisa
export function Delivery({ boardId, task, holder, available, readOnly }: { boardId: string; task: BoardTask; holder?: string; available: boolean; readOnly: boolean }): React.JSX.Element | null {
  const { t } = useT()
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const [diff, setDiff] = useState<DeliveryDiff | null>(null)
  const [note, setNote] = useState('')
  const [form, setForm] = useState<{ terminalId: string; commit: string; base: string; summary: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const receipt = task.delivery
  const pending = readOnly ? undefined : pendingGitDelivery(task)
  const running = receipt?.test?.state === 'running'
  const local = terminals().filter(({ data }) => data.cwd && (!task.checkout || data.cwd === task.checkout.cwd) && (!data.host || data.host.type === 'local'))
  if (!receipt && !available) return null

  const run = async (action: DeliveryAction): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      const result = await window.spacepart.bus.taskDelivery(workspaceId, boardId, task.id, action)
      if (action.type === 'diff' && result) setDiff(result)
      if (action.type === 'submit') setForm(null)
      if (action.type === 'review') setNote('')
    } catch (failure) {
      setError(errorText(failure))
    }
    setBusy(false)
  }
  const field = (key: 'commit' | 'base' | 'summary', label: Key, hint?: Key): React.JSX.Element => (
    <label className="cp-field"><span className="cp-dim">{t(label)}</span><input value={form![key]} placeholder={hint && t(hint)} maxLength={key === 'summary' ? 2000 : 64} onChange={(e) => setForm({ ...form!, [key]: e.target.value })} /></label>
  )

  return (
    <section className="cp-setting" aria-label={t('execution.delivery.title')}>
      <h3>{t('execution.delivery.title')}</h3>
      {receipt && (
        <>
          <p>
            <span className={receipt.review?.decision === 'approved' ? 'cp-ok' : 'cp-warn'}>{t(receipt.review ? `execution.delivery.${receipt.review.decision}` : 'execution.delivery.awaitingReview')}</span>
            <span className="cp-dim"> · {receipt.commit.slice(0, 12)}{receipt.branch && ` · ${receipt.branch}`} · {t('execution.delivery.by', { name: receipt.author })}</span>
          </p>
          {receipt.summary && <p>{receipt.summary}</p>}
          <div className="cp-btns"><Btn disabled={busy} onClick={() => (diff ? setDiff(null) : void run({ type: 'diff', deliveryId: receipt.id }))}>{t(diff ? 'con.task.hideDiff' : 'con.task.showDiff')}</Btn></div>
          {diff && (
            <>
              {diff.truncated && <p className="cp-warn">{t('execution.delivery.truncated')}</p>}
              <Diff lines={(diff.patch || t('execution.delivery.noChanges')).split('\n')} />
            </>
          )}
          {receipt.testCommand ? (
            <>
              <p>{t('execution.delivery.commitTest', { state: '' })}<span className={receipt.test && TONE[receipt.test.state]}>{t(receipt.test ? TEST[receipt.test.state] : 'execution.panel.testPending')}</span></p>
              <p className="cp-dim cp-side__path">{receipt.testCommand}</p>
              {receipt.test?.output && <Output title={t('execution.delivery.testOutput')} text={receipt.test.output} />}
              {pending && <div className="cp-btns"><Btn disabled={busy || running} onClick={() => void run({ type: 'test', deliveryId: receipt.id, command: receipt.testCommand! })}>{t(running ? 'execution.delivery.runningTest' : 'execution.delivery.runTest')}</Btn></div>}
            </>
          ) : <p className="cp-dim">{t('execution.delivery.noTestCommand')}</p>}
          {receipt.review?.note && <p className="cp-dim">{receipt.review.reviewer} · {receipt.review.note}</p>}
        </>
      )}
      {pending && (
        <>
          <label className="cp-field"><span className="cp-dim">{t('execution.delivery.reviewNote')}</span><textarea rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="cp-btns">
            <Btn disabled={busy || running || !note.trim()} onClick={() => void run({ type: 'review', decision: 'rejected', deliveryId: pending.id, note })}>{t('con.task.giveBack')}</Btn>
            <Btn strong disabled={busy || running || Boolean(pending.testCommand && pending.test?.state !== 'pass')} onClick={() => void run({ type: 'review', decision: 'approved', deliveryId: pending.id, note })}>{t('con.task.approve')}</Btn>
          </div>
        </>
      )}
      {available && (
        <>
          <button type="button" className="cp-choice" aria-pressed={task.requiredDeliveryStage === task.stage} disabled={Boolean(task.checkout)}
            onClick={() => act(boardId, { type: 'require-git', taskId: task.id, required: task.requiredDeliveryStage !== task.stage })}>{t('execution.delivery.requireGit')}</button>
          {local.length > 0 && !form && <div className="cp-btns"><Btn onClick={() => setForm({ terminalId: local.find((one) => one.id === holder)?.id ?? local[0].id, commit: '', base: '', summary: '' })}>{t('execution.delivery.registerGit')}</Btn></div>}
          {form && (
            <form onSubmit={(e) => {
              e.preventDefault()
              void run({ type: 'submit', ...form })
            }}>
              <label className="cp-field"><span className="cp-dim">{t('execution.delivery.localTerminal')}</span>
                <select value={form.terminalId} onChange={(e) => setForm({ ...form, terminalId: e.target.value })}>{local.map((one) => <option key={one.id} value={one.id}>{one.data.title}</option>)}</select></label>
              {field('commit', 'execution.delivery.commit', 'execution.delivery.commitPlaceholder')}
              {!task.checkout && field('base', 'execution.delivery.base', 'execution.delivery.basePlaceholder')}
              {field('summary', 'execution.delivery.summary')}
              <div className="cp-btns"><Btn onClick={() => setForm(null)}>{t('common.cancel')}</Btn><Btn strong type="submit" disabled={busy}>{t('execution.delivery.register')}</Btn></div>
            </form>
          )}
        </>
      )}
      {error && <p className="cp-error" role="alert">{error}</p>}
    </section>
  )
}

// Entregas aprovadas de um plano: junta tudo, testa a combinação e só então leva para a branch
export function Integration({ boardId, taskId, integration }: { boardId: string; taskId: number; integration?: ExecutionIntegration }): React.JSX.Element {
  const { t } = useT()
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const [command, setCommand] = useState(integration?.testCommand ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const testCommand = integration?.configuredTestCommand ?? command
  const test = integration?.test
  const running = busy || test?.state === 'running'
  const run = async (action: ExecutionIntegrationAction): Promise<void> => {
    if (action.type === 'land' && !(await choose(t('execution.integration.confirmTitle', { branch: integration?.branch ?? '' }), [
      { label: t('con.back'), hint: t('con.close.keep'), value: false },
      { label: t('execution.integration.confirm'), hint: t('execution.integration.confirmMessage'), value: true }
    ]))) return
    setBusy(true)
    setError('')
    try {
      await window.spacepart.bus.executionIntegration(workspaceId, boardId, taskId, action)
    } catch (failure) {
      setError(errorText(failure))
    }
    setBusy(false)
  }
  return (
    <section className="cp-setting" aria-label={t('execution.integration.title')}>
      <h3>{t('execution.integration.title')}</h3>
      {integration ? (
        <>
          <p>{t(integration.landedAt ? 'execution.integration.landedIn' : 'execution.integration.target')} <b>{integration.branch}</b> <span className="cp-dim">{integration.commit.slice(0, 12)}</span></p>
          <p className="cp-dim cp-side__path">{integration.repo}</p>
          {test && <p className={TONE[test.state]}>{t(TEST[test.state])}</p>}
          {test?.output && <Output title={t('execution.delivery.testOutput')} text={test.output} />}
          {!integration.landedAt && (
            <>
              {integration.configuredTestCommand ? <p className="cp-dim cp-side__path">{testCommand}</p>
                : <label className="cp-field"><span className="cp-dim">{t('execution.integration.testCommand')}</span><input value={command} maxLength={2000} disabled={running} onChange={(e) => setCommand(e.target.value)} /></label>}
              <div className="cp-btns">
                <Btn disabled={running || !testCommand.trim()} onClick={() => void run({ type: 'test', commit: integration.commit, command: testCommand })}>{t('execution.integration.test')}</Btn>
                <Btn strong disabled={running || test?.state !== 'pass' || testCommand.trim() !== integration.testCommand} onClick={() => void run({ type: 'land', commit: integration.commit })}>{t('execution.integration.land')}</Btn>
                <Btn disabled={running} onClick={() => void run({ type: 'prepare' })}>{t('execution.integration.prepareAgain')}</Btn>
              </div>
            </>
          )}
        </>
      ) : <div className="cp-btns"><Btn strong disabled={running} onClick={() => void run({ type: 'prepare' })}>{t('execution.integration.prepare')}</Btn></div>}
      {busy && <p className="cp-dim" role="status">{t('execution.integration.processing')}</p>}
      {error && <p className="cp-error" role="alert">{error}</p>}
    </section>
  )
}
