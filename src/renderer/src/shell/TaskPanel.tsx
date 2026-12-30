import { useEffect, useState } from 'react'
import { unseenCompletion } from '@shared/attention'
import { pendingDependencies, planTasks, taskExecution } from '@shared/execution-plan'
import { EXECUTION_REPORT_LABELS, pendingGitDelivery, type BoardTask, type ExecutionControlAction } from '@shared/ipc'
import { useT } from '../i18n'
import { useWorkspace, type BoardFlowNode } from '../store/workspace'
import { agentOf, goTo, reopen, terminals, useAgents } from './agents'
import { act, approve, awaitsPerson, giveBack, holderOf, isDone, openTask, stateOfTask, useBoards } from './board'
import { Delivery, Integration } from './Delivery'
import { choose, openSide, useShell } from './state'
import { Bar, Btn, timeOf } from './ui'

export function TaskPanel(): React.JSX.Element {
  const { t } = useT()
  useAgents()
  const [boardId, taskId] = [useShell((s) => s.board), useShell((s) => s.task)]
  const board = useBoards().find((one) => one.id === boardId)
  const task = board?.data.tasks.find((one) => one.id === taskId)
  if (!board || !task) return <p className="cp-dim">{t('con.task.gone')}</p>
  return <Task key={`${board.id}${task.id}`} board={board} task={task} />
}

function Task({ board, task }: { board: BoardFlowNode; task: BoardTask }): React.JSX.Element {
  const { t, locale } = useT()
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const data = board.data
  const { execution, checkout, planStep } = task
  const managed = taskExecution(data, task)
  const automatic = execution?.mode === 'automatic'
  const cancelled = managed?.control?.state === 'cancelled'
  const paused = managed?.control?.state === 'paused'
  const done = isDone(data, task)
  const draft = Boolean(execution && !execution.startedAt)
  const steps = automatic ? planTasks(data, execution.id) : []
  const waits = pendingDependencies(data, task)
  const review = pendingGitDelivery(task)
  const rejected = task.delivery?.review?.decision === 'rejected' && Boolean(task.returned)
  const editable = !cancelled && !review && !automatic && !(managed && done)
  const { label, tone, percent } = stateOfTask(data, task)
  const holder = holderOf(data, task)
  const stage = data.stages.find((one) => one.id === task.stage)
  const toReview = awaitsPerson(data, task)
  const again = task.attempt?.state === 'sent' || task.attempt?.state === 'uncertain' || (planStep && task.returned) || rejected
  const others = terminals().filter(({ id, data: agent }) => id !== holder && agent.kind !== 'shell' &&
    (!managed || (agent.host?.type !== 'ssh' && agent.host?.type !== 'docker' && (!checkout || agent.cwd === checkout.cwd))))

  // A tarefa terminada conta como vista quando a pessoa abre
  const seenAt = unseenCompletion(workspaceId, data, task)
  useEffect(() => {
    if (seenAt) void window.spacepart.app.markCompletionSeen(workspaceId, board.id, task.id, seenAt).catch(console.error)
  }, [seenAt])

  const attempt = async (work: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (failure) {
      setError(String(failure).replace(/^.*Error invoking remote method '[^']*': (Error: )?/, ''))
    }
    setBusy(false)
  }
  const control = async (action: ExecutionControlAction): Promise<void> => {
    if (action.type === 'cancel' && !(await choose(t('execution.task.cancelTitle'), [
      { label: t('con.back'), hint: t('con.close.keep'), value: false },
      { label: t('execution.task.cancelRun'), hint: t('execution.task.cancelMessage'), value: true, danger: true }
    ]))) return
    await attempt(async () => {
      for (const id of await window.spacepart.bus.executionControl(workspaceId, board.id, task.id, action)) await reopen(id)
    })
  }
  const pass = async (): Promise<void> => {
    const options = others.map((agent) => ({ label: agent.data.title, value: agent.id }))
    if (task.assignee && !managed) options.push({ label: t(stage?.owner ? 'con.task.toStage' : 'con.task.nobody'), value: '' })
    const id = await choose<string>(t('con.task.who'), options)
    if (id === null) return
    if (managed && id) await control({ type: 'replace', stage: task.stage, attemptId: task.attempt?.id ?? null, terminalId: id })
    else act(board.id, { type: 'assign', taskId: task.id, terminalId: id || null })
  }
  const remove = async (): Promise<void> => {
    const sure = await choose(t('con.task.removeTitle', { title: task.title }), [
      { label: t('con.back'), hint: t('con.close.keep'), value: false },
      { label: t('execution.task.delete'), hint: t('con.task.removeHint'), value: true, danger: true }
    ])
    if (!sure) return
    act(board.id, { type: 'remove', taskId: task.id })
    openSide(null)
  }
  const move = async (): Promise<void> => {
    const to = await choose<string>(t('con.task.moveTitle'), data.stages.filter((one) => one.id !== task.stage).map((one) => ({ label: one.name, value: one.id })))
    if (to) act(board.id, { type: 'move', taskId: task.id, stage: to })
  }

  return (
    <>
      <p className="cp-task__title">{task.title}</p>
      <p className="cp-dim">{stage?.name}{holder && ` · ${agentOf(holder)?.data.title ?? '?'}`}</p>
      {label && <p className={tone && `cp-${tone}`}>{label}</p>}
      {percent !== undefined && !done && <Bar percent={percent} />}
      {task.detail && <p className="cp-task__text">{task.detail}</p>}
      {(planStep?.criteria || execution?.criteria) && <><h3>{t('execution.task.criterion')}</h3><p className="cp-task__text">{planStep?.criteria || execution?.criteria}</p></>}
      {waits.length > 0 && <p className="cp-dim">{t('execution.task.waitsFor', { list: waits.map((id) => data.tasks.find((one) => one.id === id)?.title ?? `#${id}`).join(', ') })}</p>}
      {toReview && (
        <div className="cp-btns cp-gap">
          <Btn onClick={() => void giveBack(board.id, task)}>{t('con.task.giveBack')}</Btn>
          <Btn strong onClick={() => approve(board, task)}>{t('con.task.approve')}</Btn>
        </div>
      )}
      <div className="cp-btns cp-gap">
        {holder && agentOf(holder) && <Btn onClick={() => goTo(holder)}>{t('con.task.goToAgent', { name: agentOf(holder)!.data.title })}</Btn>}
        {editable && !waits.length && again && <Btn strong={task.attempt?.state === 'uncertain'} disabled={busy} onClick={() => {
          if (managed && task.attempt?.state === 'uncertain') void control({ type: 'recover', stage: task.stage, attemptId: task.attempt.id })
          else act(board.id, { type: 'retry', taskId: task.id })
        }}>{t(managed && task.attempt?.state === 'uncertain' ? 'execution.task.resume' : 'con.task.again')}</Btn>}
        {editable && !done && (others.length > 0 || task.assignee) && <Btn disabled={busy} onClick={() => void pass()}>{t(holder ? 'con.task.pass' : 'con.task.give')}</Btn>}
        {editable && !waits.length && !rejected && task.requiredDeliveryStage !== task.stage && <Btn onClick={() => void move()}>{t('con.task.move')}</Btn>}
        {editable && !planStep && <Btn onClick={() => void remove()}>{t('con.task.remove')}</Btn>}
      </div>
      {draft && !cancelled && <div className="cp-btns cp-gap"><Btn strong disabled={busy} onClick={() => void attempt(() => window.spacepart.bus.startExecution(workspaceId, board.id, execution!.id))}>{t(busy ? 'execution.task.starting' : 'execution.new.start')}</Btn></div>}
      {execution && !cancelled && !done && (
        <div className="cp-setting">
          <p className="cp-dim">{t(draft ? 'execution.task.plannedRun' : 'execution.task.run')} · {EXECUTION_REPORT_LABELS[execution.report]}</p>
          {paused && <p className="cp-dim">{t('execution.task.pausedHint')}</p>}
          <div className="cp-btns">
            {execution.startedAt && <Btn disabled={busy} onClick={() => void control({ type: paused ? 'resume' : 'pause' })}>{t(paused ? 'execution.task.resumeRun' : 'execution.task.pauseSends')}</Btn>}
            {execution.startedAt && !paused && (automatic ? steps : [task]).some((one) => one.attempt?.state === 'pending') && <Btn disabled={busy} onClick={() => void control({ type: 'resume' })}>{t('execution.task.reopenAgents')}</Btn>}
            <Btn disabled={busy} onClick={() => void control({ type: 'cancel' })}>{t('execution.task.cancelRun')}</Btn>
          </div>
        </div>
      )}
      {error && <p className="cp-error" role="alert">{error}</p>}
      {steps.length > 0 && (
        <div className="cp-setting">
          <h3>{t('con.task.steps')}</h3>
          {steps.map((step) => {
            const state = stateOfTask(data, step)
            return (
              <button key={step.id} type="button" className="cp-step" onClick={() => openTask(board.id, step.id)}>
                <span className={isDone(data, step) ? 'cp-ok' : 'cp-dim'}>{isDone(data, step) ? '✓' : '○'}</span>
                <span>#{step.id} {step.title}</span>
                <span className={state.tone && state.tone !== 'ok' ? `cp-${state.tone}` : 'cp-dim'}>{state.label}</span>
              </button>
            )
          })}
        </div>
      )}
      {automatic && done && steps.some((step) => step.checkout?.workspaceId === workspaceId && step.delivery?.review?.decision === 'approved') &&
        <Integration key={execution.integration?.commit} boardId={board.id} taskId={task.id} integration={execution.integration} />}
      {checkout && (
        <div className="cp-setting">
          <h3>{t('con.task.copy')}</h3>
          <p>{checkout.branch}</p>
          <p className="cp-dim cp-side__path">{checkout.cwd}</p>
          {checkout.error && <p className="cp-error" role="alert">{checkout.error}</p>}
        </div>
      )}
      <Delivery boardId={board.id} task={task} holder={holder} readOnly={cancelled} available={!cancelled && !automatic && !done && !draft && !review && !waits.length && !rejected && !toReview} />
      <div className="cp-setting">
        <h3>{t('con.task.history')}</h3>
        {task.log.map((entry, i) => <p key={i} className="cp-dim"><time>{timeOf(entry.at, locale)}</time> {entry.who}: {entry.text}</p>)}
      </div>
    </>
  )
}
