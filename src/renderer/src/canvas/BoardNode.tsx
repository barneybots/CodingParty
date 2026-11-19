import { memo, useEffect, useRef, useState } from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { unseenCompletion } from '@shared/attention'
import { hasActiveDeliveryReview, pendingDependencies, planTasks, taskExecution } from '@shared/execution-plan'
import { pendingGitDelivery, EXECUTION_REPORT_LABELS, TASK_ATTEMPT_LABELS, type BoardAction, type BoardNodeData, type BoardTask, type ExecutionControlAction, type FlowStage } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon } from '../components/Icon'
import { useWorkspace, type BoardFlowNode, type TerminalFlowNode } from '../store/workspace'
import { ExecutionIntegrationPanel } from './ExecutionIntegrationPanel'
import { EditableTitle } from './EditableTitle'
import { NodeHandles } from './NodeHandles'
import { NodeMenu } from './NodeMenu'
import { TaskDeliveryPanel } from './TaskDeliveryPanel'
import { useSeenCompletion } from '../store/useSeenCompletion'
import { openTaskMesa } from './MesaView'
import { goToAgent } from './actions'
import { askConfirm } from '../dialogs/ConfirmDialog'
import { useT } from '../i18n'

// Tipo arrastado entre colunas (não se mistura com outros arrastos da página)
const DRAG_TYPE = 'application/x-spacepart-task'

// Quadro de tarefas: cada coluna é uma etapa do fluxo, com um responsável. Quando uma tarefa
// chega numa coluna, o CodingParty entrega ao responsável; ele avisa quando terminou e ela segue.
// As mudanças passam pelo bus (no processo principal), que faz as entregas.
export const BoardNode = memo(function BoardNode({ id, data, selected }: NodeProps<BoardFlowNode>): React.JSX.Element {
  const { t, tn } = useT()
  const workspaceId = useWorkspace((s) => s.workspaceId)
  // useShallow: a lista é nova a cada leitura, mas só muda quando um terminal muda
  const terminals = useWorkspace(useShallow((s) => s.nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal')))
  const { renameNode, removeNodes, setFlowEditor } = useWorkspace.getState()
  const act = (action: BoardAction): void => window.spacepart.bus.boardAction(workspaceId, id, action)
  const terminalOf = (tid?: string): TerminalFlowNode | undefined => terminals.find((term) => term.id === tid)
  const [dragOver, setDragOver] = useState<string | null>(null)

  const canEditFlow = !data.executionBoard && !hasActiveDeliveryReview(data)
  const open = data.tasks.filter((task) => task.stage !== data.stages.at(-1)?.id &&
    taskExecution(data, task)?.control?.state !== 'cancelled').length

  return (
    <div className={`board-node${selected ? ' is-selected' : ''}`}>
      <NodeResizer minWidth={520} minHeight={240} isVisible={selected} lineClassName="node-resize-line" handleClassName="node-resize-handle" />
      <NodeHandles />
      <header className="node-header node-drag">
        <Icon name="board" size={15} className="board-node__icon" />
        <EditableTitle className="node-title" value={data.title} onChange={(title) => renameNode(id, title)} />
        <span className="board-node__count">
          {tn('execution.board.openTasks', open)}
        </span>
        <span className="node-spacer" />
        {canEditFlow && (
          <button className="board-node__flow nodrag" title={t('execution.board.flowHint')} onClick={() => setFlowEditor(id)}>
            <Icon name="flow" size={14} /> {t('execution.board.flow')}
          </button>
        )}
        <NodeMenu
          items={[
            ...(canEditFlow ? [{ label: t('execution.board.editFlow'), icon: 'flow' as const, onClick: () => setFlowEditor(id) }, null] : []),
            { label: t('execution.board.delete'), icon: 'close', danger: true, onClick: async () => (await askConfirm({ title: t('execution.board.deleteTitle', { title: data.title }), message: t('execution.board.deleteMessage'), confirm: t('execution.board.deleteConfirm'), danger: true })) && removeNodes([id]) }
          ]}
        />
      </header>
      <div className="board-node__columns nodrag nowheel">
        {data.stages.map((stage, i) => {
          const owner = terminalOf(stage.owner)
          const tasks = data.tasks.filter((task) => task.stage === stage.id)
          return (
            <section
              key={stage.id}
              className={`board-col${dragOver === stage.id ? ' is-over' : ''}${i === data.stages.length - 1 ? ' board-col--last' : ''}`}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
                e.preventDefault()
                setDragOver(stage.id)
              }}
              onDragLeave={() => setDragOver((d) => (d === stage.id ? null : d))}
              onDrop={(e) => {
                setDragOver(null)
                const taskId = Number(e.dataTransfer.getData(DRAG_TYPE))
                if (taskId) act({ type: 'move', taskId, stage: stage.id })
              }}
            >
              <header className="board-col__head" title={stage.done ? t('execution.board.doneWhen', { done: stage.done }) : undefined}>
                <span className="board-col__name">{stage.name}</span>
                <span className="board-col__count">{tasks.length}</span>
                <span className="node-spacer" />
                {owner ? (
                  <span className="board-col__owner" style={{ '--agent-color': AGENT_STYLE[owner.data.kind].color } as React.CSSProperties}>
                    <AgentGlyph kind={owner.data.kind} size={11} />
                    {owner.data.title}
                  </span>
                ) : (
                  <span className="board-col__owner board-col__owner--none">{i === data.stages.length - 1 ? t('execution.board.end') : t('execution.board.wait')}</span>
                )}
              </header>
              <div className="board-col__tasks">
                {tasks.map((task) => (
                  <TaskCard key={task.id} boardId={id} board={data} task={task} stage={stage} terminals={terminals} act={act} />
                ))}
                {i === 0 && !data.executionBoard && <NewTask onCreate={(title) => act({ type: 'create', title, stage: stage.id })} />}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
})

function TaskCard({
  boardId,
  board,
  task,
  stage,
  terminals,
  act
}: {
  boardId: string
  board: BoardNodeData
  task: BoardTask
  stage: FlowStage
  terminals: TerminalFlowNode[]
  act(a: BoardAction): void
}): React.JSX.Element {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const cardRef = useRef<HTMLElement>(null)
  const target = useWorkspace((s) => s.attentionTarget?.workspaceId === s.workspaceId &&
    s.attentionTarget.nodeId === boardId && s.attentionTarget.taskId === task.id ? s.attentionTarget : null)
  const workspaceId = useWorkspace((state) => state.workspaceId)
  const covered = useWorkspace((state) => Boolean(state.mesa || state.dashboardOpen || state.focused))
  useSeenCompletion(workspaceId, boardId, task.id, unseenCompletion(workspaceId, board, task), open && !covered, cardRef)
  const [menu, setMenu] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState('')
  const [controlling, setControlling] = useState(false)
  const [controlError, setControlError] = useState('')
  const execution = task.execution
  const draft = Boolean(execution && !execution.startedAt)
  const automatic = execution?.mode === 'automatic'
  const managed = taskExecution(board, task)
  const paused = managed?.control?.state === 'paused'
  const cancelled = managed?.control?.state === 'cancelled'
  const done = board.stages.at(-1)?.id
  const steps = automatic ? planTasks(board, execution.id) : []
  const canIntegrate = automatic && task.stage === done && steps.some((item) =>
    item.checkout?.workspaceId === workspaceId && item.delivery?.review?.decision === 'approved')
  const dependencies = pendingDependencies(board, task)
  const review = pendingGitDelivery(task)
  const rejectedDelivery = task.delivery?.review?.decision === 'rejected' && task.returned
  const requireGit = task.requiredDeliveryStage === task.stage
  const editable = !cancelled && !review && !automatic && (!managed || task.stage !== done)
  const canControl = Boolean(execution && !cancelled && task.stage !== done)
  const pendingAgents = (automatic ? steps : [task]).some((item) => item.attempt?.state === 'pending')
  const canMove = editable && !dependencies.length && !requireGit && !rejectedDelivery
  const canRegister = !cancelled && !automatic && task.stage !== done && !draft && !review && !dependencies.length && !rejectedDelivery
  const start = async (): Promise<void> => {
    if (!execution || starting) return
    setStarting(true)
    setStartError('')
    try {
      await window.spacepart.bus.startExecution(useWorkspace.getState().workspaceId, boardId, execution.id)
    } catch (error) {
      setStartError(error instanceof Error ? error.message : String(error))
    } finally {
      setStarting(false)
    }
  }
  const control = async (action: ExecutionControlAction): Promise<void> => {
    if (controlling) return
    if (action.type === 'cancel' && !(await askConfirm({ title: t('execution.task.cancelTitle'), message: t('execution.task.cancelMessage'), confirm: t('execution.task.cancelRun'), cancel: t('execution.task.back'), danger: true, icon: 'close' }))) return
    setControlling(true)
    setControlError('')
    const workspaceId = useWorkspace.getState().workspaceId
    try {
      const reopen = await window.spacepart.bus.executionControl(workspaceId, boardId, task.id, action)
      const latest = useWorkspace.getState()
      if (latest.workspaceId === workspaceId) latest.reopenTerminals(reopen)
    } catch (error) {
      setControlError(error instanceof Error ? error.message : String(error))
      setOpen(true)
    } finally {
      setControlling(false)
    }
  }
  const menuRef = useRef<HTMLDivElement>(null)
  const assignee = terminals.find((term) => term.id === (task.assignee ?? (draft ? stage.owner : undefined)))
  const holder = task.attempt?.holder
  const responsible = task.assignee ?? stage.owner
  const previousAgent = terminals.find((item) => item.id === task.handoff?.previousHolder)
  const assignable = managed ? terminals.filter((item) =>
    item.data.kind !== 'shell' && item.data.host?.type !== 'ssh' && item.data.host?.type !== 'docker' &&
    (!task.checkout || item.data.cwd === task.checkout.cwd)) : terminals
  const holderStatus = useWorkspace((s) => holder ? s.status[holder] : undefined)
  const waitingForUser = useWorkspace((s) => holder ? s.stopReason[holder] === 'waiting' : false)
  let deliveryLabel: string | undefined = draft ? t('execution.task.draft') : task.attempt && TASK_ATTEMPT_LABELS[task.attempt.state]
  if (task.attempt?.state === 'pending') {
    if (terminals.find((term) => term.id === holder)?.data.unloaded) deliveryLabel = t('execution.task.agentUnloaded')
    else if (waitingForUser) deliveryLabel = t('execution.task.agentWaiting')
    else if (holderStatus === 'working') deliveryLabel = t('execution.task.agentBusy')
  }
  if (review) deliveryLabel = t('execution.task.awaitingGitReview')
  else if (requireGit && !deliveryLabel) deliveryLabel = t('execution.task.requiresGit')
  if (automatic) deliveryLabel = t('execution.task.stepsDone', { done: steps.filter((step) => step.stage === done).length, total: steps.length })
  else if (dependencies.length) deliveryLabel = t('execution.task.waitingFor', { list: dependencies.map((id) => '#' + id).join(', ') })
  else if (task.planStep && task.stage !== done && !task.returned) {
    if (task.assignee && !assignee) deliveryLabel = t('execution.task.agentLeft')
    else if (!task.assignee) deliveryLabel = t('execution.task.manualDelivery')
  }
  if (canIntegrate) deliveryLabel = execution.integration?.landedAt ? t('execution.task.integrated') : t('execution.task.integrationPending')
  if (task.handoff && task.stage !== done) deliveryLabel = t('execution.task.awaitingPrevious')
  if (paused && execution) deliveryLabel = automatic ? t('execution.task.pausedWith', { label: deliveryLabel ?? '' }) : t('execution.task.runPaused')
  if (cancelled && task.stage !== done) deliveryLabel = execution ? t('execution.task.runCancelled') : t('execution.task.cancelled')
  const last = task.log.at(-1)
  const returned = Boolean(task.returned && task.attempt?.state !== 'accepted')
  const uncertain = task.attempt?.state === 'uncertain'

  useEffect(() => {
    if (!target) return
    setOpen(true)
    cardRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    cardRef.current?.focus({ preventScroll: true })
  }, [target])

  useEffect(() => {
    if (!menu) return
    const close = (e: MouseEvent): void => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [menu])

  return (
    <article
      ref={cardRef}
      data-task-id={task.id}
      className={`task-card${open ? ' is-open' : ''}${returned || uncertain ? ' task-card--attention' : ''}`}
      draggable={canMove}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, String(task.id))
        e.dataTransfer.effectAllowed = 'move'
      }}
      onClick={() => setOpen((o) => !o)}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          setOpen((value) => !value)
        }
      }}
      title={canMove ? t('execution.task.dragHint') : t('execution.task.openHint')}
    >
      <div className="task-card__top">
        <span className="task-card__id">#{task.id}</span>
        <span className="task-card__title">{task.title}</span>
        {editable && (
          <div className="task-card__menu" ref={menuRef} onClick={(e) => e.stopPropagation()}>
            <button className="icon-button" title={t('execution.task.moreActions')} onClick={() => setMenu((m) => !m)}>
              <Icon name="more" size={14} />
            </button>
            {menu && (
              <div className="menu task-card__list">
                {(task.attempt?.state === 'sent' || task.attempt?.state === 'uncertain' || (task.planStep && task.returned) || rejectedDelivery) && (
                  <button className="menu__item" onClick={() => {
                    if (managed && task.attempt?.state === 'uncertain') {
                      void control({ type: 'recover', stage: task.stage, attemptId: task.attempt.id })
                    } else act({ type: 'retry', taskId: task.id })
                    setMenu(false)
                  }}>
                    {managed && uncertain ? t('execution.task.resume') : t('execution.task.retry')}
                  </button>
                )}
                <div className="menu__label">{managed ? t('execution.task.replaceAgent') : t('execution.task.passTo')}</div>
                {assignable.map((term) => (
                  <button
                    key={term.id}
                    className={`menu__item${responsible === term.id ? ' is-active' : ''}`}
                    disabled={Boolean(managed && (controlling || responsible === term.id))}
                    onClick={() => {
                      if (managed) void control({ type: 'replace', stage: task.stage, attemptId: task.attempt?.id ?? null, terminalId: term.id })
                      else act({ type: 'assign', taskId: task.id, terminalId: term.id })
                      setMenu(false)
                    }}
                  >
                    <AgentGlyph kind={term.data.kind} size={12} /> {term.data.title}
                  </button>
                ))}
                {task.assignee && (
                  <button
                    className="menu__item"
                    onClick={() => {
                      act({ type: 'assign', taskId: task.id, terminalId: null })
                      setMenu(false)
                    }}
                  >
                    {task.planStep ? t('execution.task.takeOver') : t('execution.task.returnToOwner', { stage: stage.name })}
                  </button>
                )}
                {task.planStep ? (
                  <button className="menu__item" disabled={!canMove} onClick={() => {
                    if (done) act({ type: 'move', taskId: task.id, stage: done })
                    setMenu(false)
                  }}>
                    {t('execution.task.markDone')}
                  </button>
                ) : (
                  <>
                    <div className="menu__divider" />
                    <button className="menu__item menu__item--danger" onClick={() => act({ type: 'remove', taskId: task.id })}>
                      {t('execution.task.delete')}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {(deliveryLabel || returned) && (
        <div className="task-card__last" title={uncertain ? t('execution.task.checkTerminal') : task.returned?.reason}>
          {returned && <strong>{t('execution.task.returnedPrefix')}</strong>}{deliveryLabel ?? stage.name}
        </div>
      )}
      {assignee && (
        <span className="task-card__assignee" style={{ '--agent-color': AGENT_STYLE[assignee.data.kind].color } as React.CSSProperties}>
          {t('execution.task.with', { name: assignee.data.title })}
        </span>
      )}
      {!open && last && (!execution || execution.report !== 'result') && (
        <div className="task-card__last">
          {last.who}: {last.text}
        </div>
      )}
      {open && (
        <div className="task-card__detail">
          <button type="button" className="button" onClick={(event) => {
            event.stopPropagation()
            openTaskMesa(boardId, task.id)
          }}>{t('execution.task.followOnMesa')}</button>
          {task.detail && <p>{task.detail}</p>}
          {task.checkout && (
            <div className="delivery-card">
              <strong>{t('execution.task.floor')}</strong>
              <p><code>{task.checkout.branch}</code></p>
              <small className="field__hint delivery-card__path">{task.checkout.cwd}</small>
              {task.checkout.seed && <p>{t('execution.delivery.base')} <code title={task.checkout.seed}>{task.checkout.seed.slice(0, 12)}</code></p>}
              {task.checkout.error && <p role="alert">{task.checkout.error}</p>}
            </div>
          )}
          {canIntegrate && (
            <ExecutionIntegrationPanel key={execution.integration?.commit} boardId={boardId} taskId={task.id} integration={execution.integration} />
          )}
          {(task.delivery || canRegister) && (
            <TaskDeliveryPanel key={task.delivery?.id ?? task.stage} boardId={boardId} task={task} terminals={terminals}
              available={canRegister} readOnly={cancelled} holder={responsible} act={act} />
          )}
          {automatic && (
            <div className="execution-card__plan" onClick={(event) => event.stopPropagation()}>
              <strong>{execution.partitura}</strong>
              {steps.map((step) => (
                <button key={step.id} type="button" className="execution-card__step" onClick={() => {
                  const workspaceId = useWorkspace.getState().workspaceId
                  useWorkspace.setState({ attentionTarget: { workspaceId, nodeId: boardId, taskId: step.id } })
                }}>
                  <span>#{step.id} {step.title}</span>
                  <small>{t(step.stage === done ? 'execution.task.step.done' : cancelled ? 'execution.task.cancelled' : step.attempt?.state === 'uncertain' ? 'execution.task.step.needsResume' : step.returned ? 'execution.task.step.returned' :
                    pendingDependencies(board, step).length ? 'execution.task.step.waitingDeps' : 'execution.task.step.open')}</small>
                </button>
              ))}
            </div>
          )}
          {dependencies.length > 0 && <p>{t('execution.task.waitsFor', { list: dependencies.map((id) => board.tasks.find((item) => item.id === id)?.title ?? '#' + id).join(', ') })}</p>}
          {task.planStep?.criteria && <p><strong>{t('execution.task.criterion')}</strong><br />{task.planStep.criteria}</p>}
          {execution?.criteria && <p><strong>{t('execution.new.criteria')}</strong><br />{execution.criteria}</p>}
          {execution && <p className="task-card__last">{draft ? t('execution.task.plannedRun') : t('execution.task.run')} · {EXECUTION_REPORT_LABELS[execution.report]}</p>}
          {paused && execution && <p className="field__hint">{t('execution.task.pausedHint')}</p>}
          {canControl && (
            <div className="execution-card__actions execution-card__controls" onClick={(event) => event.stopPropagation()}>
              {execution?.startedAt && (
                <>
                  <button className="button" type="button" disabled={controlling}
                    onClick={() => void control({ type: paused ? 'resume' : 'pause' })}>{paused ? t('execution.task.resumeRun') : t('execution.task.pauseSends')}</button>
                  {!paused && pendingAgents && <button className="button" type="button" disabled={controlling}
                    onClick={() => void control({ type: 'resume' })}>{t('execution.task.reopenAgents')}</button>}
                </>
              )}
              <button className="button" type="button" disabled={controlling} onClick={() => void control({ type: 'cancel' })}>{t('execution.task.cancelRun')}</button>
            </div>
          )}
          {editable && managed && task.attempt?.state === 'uncertain' && (
            <div className="execution-card__actions" onClick={(event) => event.stopPropagation()}>
              <button type="button" className="button" disabled={controlling}
                onClick={() => void control({ type: 'recover', stage: task.stage, attemptId: task.attempt!.id })}>{t('execution.task.resume')}</button>
            </div>
          )}
          {previousAgent && !cancelled && (
            <div className="execution-card__actions" onClick={(event) => event.stopPropagation()}>
              <button type="button" className="button" onClick={() => goToAgent(previousAgent.id)}>{t('execution.task.previousAgent')}</button>
            </div>
          )}
          {controlError && <p role="alert">{controlError}</p>}
          {draft && !cancelled && (
            <div className="execution-card__actions" onClick={(event) => event.stopPropagation()}>
              <button type="button" className="button button--primary" onClick={() => void start()} disabled={starting}>
                {starting ? t('execution.task.starting') : t('execution.new.start')}
              </button>
              {startError && <p role="alert">{startError}</p>}
            </div>
          )}
          {execution && execution.report !== 'detail' ? (
            <>
              {last && <p><strong>{last.who}</strong> · {last.text}</p>}
              <details onClick={(event) => event.stopPropagation()}>
                <summary>{t('execution.task.fullHistory')}</summary>
                <TaskHistory task={task} />
              </details>
            </>
          ) : <TaskHistory task={task} />}
        </div>
      )}
    </article>
  )
}

function TaskHistory({ task }: { task: BoardTask }): React.JSX.Element {
  const { locale } = useT()
  return (
    <ol>
      {task.log.map((entry, index) => (
        <li key={index}>
          <time>{new Date(entry.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</time> {entry.who}: {entry.text}
        </li>
      ))}
    </ol>
  )
}

function NewTask({ onCreate }: { onCreate(title: string): void }): React.JSX.Element {
  const { t } = useT()
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('')
  if (!editing) {
    return (
      <button className="board-col__add" onClick={() => setEditing(true)}>
        {t('execution.task.add')}
      </button>
    )
  }
  const submit = (): void => {
    if (title.trim()) onCreate(title.trim())
    setTitle('')
    setEditing(false)
  }
  return (
    <input
      className="input board-col__input"
      autoFocus
      placeholder={t('execution.task.newPlaceholder')}
      value={title}
      onChange={(e) => setTitle(e.target.value)}
      onBlur={submit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') submit()
        if (e.key === 'Escape') {
          setTitle('')
          setEditing(false)
        }
      }}
    />
  )
}
