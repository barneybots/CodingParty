import { useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { unseenCompletion } from '@shared/attention'
import { planTasks, taskExecution } from '@shared/execution-plan'
import type { BoardTask, GitDelivery } from '@shared/ipc'
import { Icon } from '../components/Icon'
import { useSeenCompletion } from '../store/useSeenCompletion'
import { useWorkspace, type Mesa, type TerminalFlowNode } from '../store/workspace'
import { TaskDeliveryPanel } from './TaskDeliveryPanel'
import { ExecutionIntegrationPanel } from './ExecutionIntegrationPanel'
import { useT } from '../i18n'
import type { Key } from '@shared/i18n'

const TABS: readonly (readonly ['history' | 'chat' | 'diff' | 'tests', Key])[] = [
  ['history', 'execution.panel.tab.history'], ['chat', 'execution.panel.tab.chat'],
  ['diff', 'execution.panel.tab.diff'], ['tests', 'execution.panel.tab.tests']
]
type Tab = typeof TABS[number][0]

export function ExecutionMesaPanel({ location, ids, onClose }: {
  location: NonNullable<Mesa['execution']>
  ids: string[]
  onClose(): void
}): React.JSX.Element {
  const { t, locale } = useT()
  const workspaceId = useWorkspace((state) => state.workspaceId)
  const node = useWorkspace((state) => state.nodes.find((item) => item.id === location.boardId && item.type === 'board'))
  const terminals = useWorkspace(useShallow((state) => state.nodes.filter((item): item is TerminalFlowNode => item.type === 'terminal' && ids.includes(item.id))))
  const [tab, setTab] = useState<Tab>('history')
  const [taskId, setTaskId] = useState(location.taskId)
  const board = node?.type === 'board' ? node.data : undefined
  const original = board?.tasks.find((item) => item.id === location.taskId)
  const execution = board && original ? taskExecution(board, original) : undefined
  const root = board?.tasks.find((item) => item.execution && item.execution.id === execution?.id)
  const tasks = board && execution ? [root, ...planTasks(board, execution.id)].filter((item): item is BoardTask => Boolean(item))
    : original ? [original] : []
  const selected = tasks.find((item) => item.id === taskId) ?? original
  const done = board?.stages.at(-1)?.id
  const hasIntegration = Boolean(root && root.stage === done && tasks.some((item) =>
    item.checkout?.workspaceId === workspaceId && item.delivery?.review?.decision === 'approved'))
  const panelRef = useRef<HTMLElement>(null)
  const viewed = selected && board ? unseenCompletion(workspaceId, board, selected) : undefined
  useSeenCompletion(workspaceId, location.boardId, selected?.id ?? location.taskId, viewed, tab === 'history', panelRef)
  const events = (selected === root ? tasks : selected ? [selected] : []).flatMap((item) =>
    item.log.map((event, index) => ({ item, event, index }))).sort((a, b) => b.event.at - a.event.at || b.index - a.index)

  return (
    <aside ref={panelRef} className="mesa-side mesa-execution" aria-label={t('execution.panel.aria')}>
      <header className="mesa-side__header">
        <span>{t('execution.panel.title')}</span>
        <button type="button" className="icon-button" aria-label={t('execution.panel.close')} onClick={onClose}><Icon name="close" size={14} /></button>
      </header>
      <div className="mesa-side__list">
        {tasks.length > 1 && (
          <label className="field">
            <span className="field__label">{t('execution.panel.task')}</span>
            <select className="input" value={selected?.id ?? ''} onChange={(event) => setTaskId(Number(event.target.value))}>
              {tasks.map((item) => <option key={item.id} value={item.id}>#{item.id} {item.title}</option>)}
            </select>
          </label>
        )}
        <div role="group" aria-label={t('execution.panel.title')} className="mesa-execution__tabs">
          {TABS.map(([id, title]) => (
            <button type="button" className="button" aria-pressed={tab === id} key={id} onClick={() => setTab(id)}>{t(title)}</button>
          ))}
        </div>
        {tab === 'history' && (events.length ? (
          <ol className="mesa-execution__history" aria-label={t('execution.panel.timeline')}>
            {events.map(({ item, event, index }) => (
              <li key={item.id + ':' + index + ':' + event.at}>
                <time dateTime={new Date(event.at).toISOString()}>{new Date(event.at).toLocaleString(locale)}</time>
                <strong>#{item.id} {event.who}</strong>
                <span>{event.text}</span>
              </li>
            ))}
          </ol>
        ) : <p className="field__hint">{t('execution.panel.noEvents')}</p>)}
        {tab === 'chat' && <DelegationTree terminals={terminals} />}
        {tab === 'diff' && (selected?.delivery ? (
          <TaskDeliveryPanel key={selected.delivery.id} boardId={location.boardId} task={selected} terminals={terminals}
            available={false} readOnly={execution?.control?.state === 'cancelled'} act={(action) =>
              window.spacepart.bus.boardAction(workspaceId, location.boardId, action)} />
        ) : <p className="field__hint">{t('execution.panel.noDelivery')}</p>)}
        {tab === 'tests' && (
          <>
            {selected?.delivery && <TestEvidence commit={selected.delivery.commit} command={selected.delivery.testCommand} test={selected.delivery.test} />}
            {selected === root && hasIntegration && <ExecutionIntegrationPanel key={execution?.integration?.commit}
              boardId={location.boardId} taskId={root!.id} integration={execution?.integration} />}
            {!selected?.delivery && (selected !== root || !hasIntegration) && <p className="field__hint">{t('execution.panel.noTests')}</p>}
          </>
        )}
      </div>
    </aside>
  )
}

function TestEvidence({ commit, command, test }: { commit: string; command?: string; test?: GitDelivery['test'] }): React.JSX.Element {
  const { t, locale } = useT()
  const labels = { running: t('execution.panel.test.running'), pass: t('execution.panel.test.pass'), fail: t('execution.panel.test.fail'), interrupted: t('execution.panel.test.interrupted') }
  return (
    <section className="delivery-card">
      <strong>{t('execution.panel.commitTest')} <code title={commit}>{commit.slice(0, 12)}</code></strong>
      <span>{test ? labels[test.state] : command ? t('execution.panel.testPending') : t('execution.panel.noTestCommand')}</span>
      {command && <code className="delivery-card__command">{command}</code>}
      {test && <time dateTime={new Date(test.at).toISOString()}>{new Date(test.at).toLocaleString(locale)}{test.exitCode == null ? '' : t('execution.panel.exitCode', { code: test.exitCode })}</time>}
      {test?.output && <pre className="delivery-card__output">{test.output}</pre>}
    </section>
  )
}

function DelegationTree({ terminals }: { terminals: TerminalFlowNode[] }): React.JSX.Element {
  const { t } = useT()
  const ids = new Set(terminals.map((item) => item.id))
  const visited = new Set<string>()
  const branch = (terminal: TerminalFlowNode): React.JSX.Element | null => {
    if (visited.has(terminal.id)) return null
    visited.add(terminal.id)
    const children = terminals.filter((item) => item.data.delegatedBy === terminal.id && !visited.has(item.id))
    return <li key={terminal.id}>{terminal.data.title}{children.length > 0 && <ul>{children.map(branch)}</ul>}</li>
  }
  const roots = terminals.filter((item) => !item.data.delegatedBy || !ids.has(item.data.delegatedBy)).map(branch)
  const rest = terminals.map(branch)
  return terminals.length
    ? <section><h3 className="mesa-side__title">{t('execution.panel.delegations')}</h3><ul className="mesa-execution__tree">{roots}{rest}</ul></section>
    : <p className="field__hint">{t('execution.panel.noAgents')}</p>
}
