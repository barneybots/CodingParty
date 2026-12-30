import { useEffect, useState } from 'react'
import { hasActiveDeliveryReview, taskExecution } from '@shared/execution-plan'
import { pendingGitDelivery, type BoardTask, type FlowStage } from '@shared/ipc'
import { useT } from '../i18n'
import { useWorkspace, type BoardFlowNode } from '../store/workspace'
import { Access } from './Access'
import { nameOf, useAgents } from './agents'
import { act, approve, awaitsPerson, boards, giveBack, holderOf, isDone, newBoard, newTask, openTask, removeBoard, stateOfTask, useBoards } from './board'
import { useSlide } from './feel'
import { useShell } from './state'
import { Bar, Btn, Empty, Pages } from './ui'

const DRAG = 'application/x-cp-task'

export function BoardView(): React.JSX.Element {
  const { t } = useT()
  const list = useBoards()
  const chosen = useShell((s) => s.board)
  const board = list.find((one) => one.id === chosen) ?? list[0]
  // Os estados dos agentes mudam o texto dos cartões
  useAgents()
  if (!board) return <Empty text={t('con.board.empty')} action={t('con.board.first')} run={() => void newTask()} />
  return <Board key={board.id} board={board} list={list} />
}

function Board({ board, list }: { board: BoardFlowNode; list: BoardFlowNode[] }): React.JSX.Element {
  const { t } = useT()
  const { stages, tasks, executionBoard } = board.data
  const area = useSlide<HTMLDivElement>('.cp-card', tasks.map((task) => task.id + task.stage).join())
  const fixed = Boolean(executionBoard)
  return (
    <div className="cp-page">
      <Pages list={list.map((one) => [one.id, one.data.title])} value={board.id} onPick={(id) => useShell.setState({ board: id, task: null })} />
      <div className="cp-page__top">
        <p className="cp-dim">{t(fixed ? 'con.board.planHint' : 'con.board.hint')}</p>
        <div className="cp-btns">
          {!fixed && <Btn strong data-cmd="task" onClick={() => void newTask('', board.id)}>{t('con.task.new')}</Btn>}
          <Btn onClick={() => useWorkspace.setState({ executionDialogOpen: true })}>{t('con.board.run')}</Btn>
          {!fixed && !hasActiveDeliveryReview(board.data) && <Btn onClick={() => useWorkspace.getState().setFlowEditor(board.id)}>{t('con.board.stages')}</Btn>}
          <Btn onClick={newBoard}>{t('con.board.new')}</Btn>
          <Btn onClick={() => void removeBoard(board)}>{t('con.board.remove')}</Btn>
        </div>
      </div>
      <Access id={board.id} />
      <div className="cp-board" ref={area} style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(240px, 1fr))` }}>
        {stages.map((stage) => <Column key={stage.id} board={board} stage={stage} />)}
      </div>
    </div>
  )
}

function Column({ board, stage }: { board: BoardFlowNode; stage: FlowStage }): React.JSX.Element {
  const { t } = useT()
  const [over, setOver] = useState(false)
  const tasks = board.data.tasks.filter((task) => task.stage === stage.id)
  return (
    <section className={`cp-column${over ? ' is-over' : ''}`} aria-label={stage.name}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG)) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false)
        const taskId = Number(e.dataTransfer.getData(DRAG))
        if (taskId) act(board.id, { type: 'move', taskId, stage: stage.id })
      }}>
      <h2 title={stage.done && t('execution.board.doneWhen', { done: stage.done })}><b>{stage.name}</b> {tasks.length}{stage.owner && <span className="cp-dim">  {nameOf(stage.owner)}</span>}</h2>
      {tasks.map((task) => <Card key={task.id} board={board} task={task} />)}
    </section>
  )
}

// Um cartão só anda com o mouse quando nenhuma regra segura ele na etapa
function canMove(board: BoardFlowNode, task: BoardTask): boolean {
  const managed = taskExecution(board.data, task)
  return managed?.control?.state !== 'cancelled' && !pendingGitDelivery(task) && task.execution?.mode !== 'automatic' &&
    !(managed && isDone(board.data, task)) && task.requiredDeliveryStage !== task.stage && !(task.delivery?.review?.decision === 'rejected' && task.returned)
}

function Card({ board, task }: { board: BoardFlowNode; task: BoardTask }): React.JSX.Element {
  const { t } = useT()
  const { label, tone, percent } = stateOfTask(board.data, task)
  const open = useShell((s) => s.side === 'task' && s.board === board.id && s.task === task.id)
  const done = isDone(board.data, task)
  const holder = holderOf(board.data, task) ?? task.lastHolder
  const movable = canMove(board, task)
  return (
    <article className={`cp-card${open ? ' is-open' : ''}`} data-id={`${board.id}-${task.id}`} draggable={movable} title={movable ? t('execution.task.dragHint') : undefined}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG, String(task.id))
        e.dataTransfer.effectAllowed = 'move'
      }}>
      <button type="button" className="cp-card__open" aria-expanded={open} onClick={() => openTask(board.id, task.id)}>
        <span className="cp-dim">#{task.id}</span>
        <span className={done ? 'cp-card__done' : ''}>{task.title}</span>
        {done && <span className="cp-ok">✓</span>}
      </button>
      {(holder || label) && <p className="cp-dim">{holder && !done ? nameOf(holder) : ''}{holder && !done && label && ' · '}{label && <span className={tone && `cp-${tone}`}>{label}</span>}</p>}
      {percent !== undefined && !done && <Bar percent={percent} />}
      {awaitsPerson(board.data, task) && (
        <div className="cp-btns">
          <Btn onClick={() => void giveBack(board.id, task)}>{t('con.task.giveBack')}</Btn>
          <Btn strong onClick={() => approve(board, task)}>{t('con.task.approve')}</Btn>
        </div>
      )}
      {pendingGitDelivery(task) && <div className="cp-btns"><Btn strong onClick={() => openTask(board.id, task.id)}>{t('con.task.look')}</Btn></div>}
    </article>
  )
}

// Quando a última tarefa aberta fica pronta, a tela comemora uma vez
export function useAllDone(run: () => void): void {
  const nodes = useWorkspace((s) => s.nodes)
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const open = boards().reduce((n, board) => n + board.data.tasks.filter((task) => !isDone(board.data, task)).length, 0)
  const total = boards().reduce((n, board) => n + board.data.tasks.length, 0)
  const [before, setBefore] = useState({ workspaceId, open, total })
  useEffect(() => {
    if (before.workspaceId === workspaceId && before.open > 0 && open === 0 && total >= before.total && total > 0) run()
    setBefore({ workspaceId, open, total })
  }, [nodes, workspaceId])
}

export const boardBadge = (): string => {
  const all = boards().flatMap((board) => board.data.tasks.map((task) => isDone(board.data, task)))
  return all.length ? ` ${all.filter(Boolean).length}/${all.length}` : ''
}
