import { useEffect, useMemo, useRef, useState } from 'react'
import { planTasks } from '@shared/execution-plan'
import { AGENT_LABELS, SETUP_AGENTS, SETUP_TOOLS, type AgentKind, type AgentUpdate, type BoardNodeData, type BoardTask, type SetupCheck, type WorkspaceFile, type WorkspaceMeta } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon, type IconName } from '../components/Icon'
import { Logo } from '../components/Logo'
import { useSetupRun } from '../dialogs/SetupRunDialog'
import { useT, type Translator } from '../i18n'
import { motionOn } from '../motion'
import { createWorkspace, openExecution, switchWorkspace } from '../store/persistence'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { goToAgent } from './actions'
import { ago } from './BrainPanel'

// Tela inicial: o resumo vivo do que existe no app (o que os agentes fazem agora, o que espera
// você, os workspaces com uma miniatura do canvas e o que está instalado) e as ações para
// continuar. Fica por cima do canvas, que continua montado: os terminais não param. Sai sozinha
// quando a pessoa vai para um agente ou um workspace. As animações somem com .no-motion.

const close = (): void => useWorkspace.getState().setDashboardOpen(false)

export function Dashboard(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.dashboardOpen)
  return open ? <Home /> : null
}

// Retângulo de um nó na miniatura do workspace, em % da caixa que cabe todos
interface PreviewBox {
  id: string
  type: string
  x: number
  y: number
  w: number
  h: number
}

interface WorkspaceRow {
  meta: WorkspaceMeta
  terminals: { id: string; kind: AgentKind }[]
  notes: number
  executions: ExecutionRow[]
  tasks: { total: number; done: number }
  preview: PreviewBox[]
}

interface ExecutionRow {
  boardId: string
  task: BoardTask
  // Nome da etapa (sem nome: 'Etapa atual', traduzido na hora de mostrar)
  stage?: string
  finished: boolean
  needsIntegration: boolean
}

type SummaryNode = Pick<WorkspaceFile['nodes'][number], 'id' | 'type' | 'data'> & {
  position?: { x: number; y: number }
  width?: number | null
  height?: number | null
  measured?: { width?: number; height?: number }
}

const PREVIEW_TYPES = new Set(['terminal', 'note', 'frame', 'board', 'band', 'portal', 'file', 'tree', 'generator'])
const MAX_PREVIEW = 40

// Miniatura: as caixas dos nós, encaixadas num retângulo de proporção fixa
function previewOf(nodes: SummaryNode[]): PreviewBox[] {
  const boxes = nodes
    .filter((n) => PREVIEW_TYPES.has(n.type ?? '') && n.position)
    .slice(0, MAX_PREVIEW)
    .map((n) => ({
      id: n.id,
      type: n.type ?? '',
      x: n.position!.x,
      y: n.position!.y,
      w: n.width ?? n.measured?.width ?? 300,
      h: n.height ?? n.measured?.height ?? 200
    }))
  if (!boxes.length) return []
  const minX = Math.min(...boxes.map((b) => b.x))
  const minY = Math.min(...boxes.map((b) => b.y))
  const maxX = Math.max(...boxes.map((b) => b.x + b.w))
  const maxY = Math.max(...boxes.map((b) => b.y + b.h))
  // Mantém a proporção do canvas dentro de uma caixa 16:7 (com folga nas bordas)
  const span = Math.max((maxX - minX) / 16, (maxY - minY) / 7, 1)
  const offX = (16 * span - (maxX - minX)) / 2
  const offY = (7 * span - (maxY - minY)) / 2
  return boxes.map((b) => ({
    ...b,
    x: ((b.x - minX + offX) / (16 * span)) * 100,
    y: ((b.y - minY + offY) / (7 * span)) * 100,
    w: (b.w / (16 * span)) * 100,
    h: (b.h / (7 * span)) * 100
  }))
}

const summarize = (meta: WorkspaceMeta, nodes: SummaryNode[]): WorkspaceRow => {
  const boards = nodes.filter((n) => n.type === 'board').map((n) => n.data as BoardNodeData)
  return {
    meta,
    terminals: nodes.filter((n) => n.type === 'terminal').map((n) => ({ id: n.id, kind: (n.data as { kind: AgentKind }).kind })),
    notes: nodes.filter((n) => n.type === 'note').length,
    tasks: {
      total: boards.reduce((sum, b) => sum + b.tasks.length, 0),
      done: boards.reduce((sum, b) => sum + b.tasks.filter((t) => t.stage === b.stages.at(-1)?.id).length, 0)
    },
    preview: previewOf(nodes),
    executions: nodes.flatMap((node) => {
      if (node.type !== 'board') return []
      const board = node.data as BoardNodeData
      return board.tasks.filter((task) => task.execution).map((task) => ({
        boardId: node.id,
        task,
        stage: board.stages.find((step) => step.id === task.stage)?.name,
        finished: task.stage === board.stages.at(-1)?.id,
        needsIntegration: !task.execution?.integration?.landedAt && task.stage === board.stages.at(-1)?.id &&
          planTasks(board, task.execution!.id).some((item) => item.checkout?.workspaceId === meta.id && item.delivery?.review?.decision === 'approved')
      }))
    })
  }
}

const greeting = (t: Translator['t']): string => {
  const hour = new Date().getHours()
  return t(hour < 5 ? 'home.greeting.night' : hour < 12 ? 'home.greeting.morning' : hour < 18 ? 'home.greeting.afternoon' : 'home.greeting.night')
}

// Número que conta até o valor ao aparecer (e ao mudar), em ~0,5 s
function CountUp({ value }: { value: number }): React.JSX.Element {
  const [shown, setShown] = useState(motionOn() ? 0 : value)
  const from = useRef(shown)
  useEffect(() => {
    if (!motionOn()) {
      setShown(value)
      return
    }
    const start = performance.now()
    const begin = from.current
    let frame = 0
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / 520)
      const v = Math.round(begin + (value - begin) * (1 - Math.pow(1 - t, 3)))
      setShown(v)
      from.current = v
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [value])
  return <>{shown}</>
}

// Mensagens entre os agentes na última hora, em 12 faixas de 5 minutos
function Sparkline({ times }: { times: number[] }): React.JSX.Element {
  const now = Date.now()
  const buckets = Array.from({ length: 12 }, (_, i) => times.filter((t) => t > now - (12 - i) * 300_000 && t <= now - (11 - i) * 300_000).length)
  const max = Math.max(1, ...buckets)
  const points = buckets.map((b, i) => `${(i / 11) * 100},${16 - (b / max) * 14}`).join(' ')
  return (
    <svg className="dashboard__spark" viewBox="0 0 100 18" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={`0,18 ${points} 100,18`} className="dashboard__spark-fill" />
      <polyline points={points} className="dashboard__spark-line" />
    </svg>
  )
}

function Home(): React.JSX.Element {
  const { t, tn, locale } = useT()
  const workspaces = useWorkspace((s) => s.workspaces)
  const currentId = useWorkspace((s) => s.workspaceId)
  const name = useWorkspace((s) => s.name)
  // Ainda na tela inicial do começo: nenhum workspace carregado
  const pending = useWorkspace((s) => (s.workspaceId ? null : s.pendingWorkspace))
  const nodes = useWorkspace((s) => s.nodes)
  const status = useWorkspace((s) => s.status)
  const attention = useWorkspace((s) => s.attention)
  const activity = useWorkspace((s) => s.activity)
  // Abriu uma tela ou ferramenta que fica embaixo desta: sai da frente
  const covered = useWorkspace((s) => Boolean(s.mesa || s.focused || s.floorsOverviewOpen || s.flowEditor || s.composerTarget || s.newAgentDialog.open || s.drawTool !== 'select'))
  const [others, setOthers] = useState<WorkspaceRow[] | null>(null)
  const [metas, setMetas] = useState<WorkspaceMeta[]>(workspaces)
  const [version, setVersion] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (covered) close()
  }, [covered])

  // Nó novo (nota, grupo, portal pela paleta ou por atalho): ele nasce no canvas, então mostra o canvas
  const nodeCount = useRef(nodes.length)
  useEffect(() => {
    if (nodes.length > nodeCount.current) close()
    nodeCount.current = nodes.length
  }, [nodes.length])

  // O cursor sai do terminal: enquanto esta tela estiver aberta, nada digitado vai para um agente
  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    void window.spacepart.app.info().then((info) => setVersion(info.version))
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Os outros workspaces são lidos do disco (o aberto vem do estado, mais recente que o arquivo)
  useEffect(() => {
    let alive = true
    void window.spacepart.workspace.list().then(async (list) => {
      const rows = await Promise.all(
        list
          .filter((w) => w.id !== currentId)
          .map(async (w) => summarize(w, ((await window.spacepart.workspace.peek(w.id))?.nodes ?? []) as SummaryNode[]))
      )
      if (!alive) return
      setMetas(list)
      setOthers(rows)
    })
    return () => {
      alive = false
    }
  }, [workspaces, currentId])

  const rows = useMemo<WorkspaceRow[]>(() => {
    const rest = [...(others ?? [])].sort((a, b) => (b.meta.modified ?? 0) - (a.meta.modified ?? 0))
    if (!currentId) return rest
    const meta = metas.find((w) => w.id === currentId) ?? { id: currentId, name }
    const current = summarize({ ...meta, name }, nodes as SummaryNode[])
    return [current, ...rest]
  }, [metas, others, currentId, name, nodes])

  const terminals = rows.flatMap((r) => r.terminals)
  const workingIds = terminals.filter((term) => status[term.id] === 'working').map((term) => term.id)
  const waitingIds = terminals.filter((term) => attention[term.id]).map((term) => term.id)
  const floors = rows.filter((r) => r.meta.floor).length
  const tasks = rows.reduce((sum, r) => ({ total: sum.total + r.tasks.total, done: sum.done + r.tasks.done }), { total: 0, done: 0 })
  const ready = others !== null
  const titleOf = (id: string): string | undefined => (nodes.find((n) => n.id === id)?.data as { title?: string } | undefined)?.title
  const workingNames = workingIds.map(titleOf).filter(Boolean) as string[]
  const firstWaiting = waitingIds.find((id) => nodes.some((n) => n.id === id))

  const today = new Date().toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
  const pulse = [
    workingIds.length ? tn('home.pulseWorking', workingIds.length) : '',
    waitingIds.length ? t('home.pulseWaiting', { n: waitingIds.length }) : ''
  ].filter(Boolean)

  // Ações que criam algo no canvas: sem workspace carregado, entra antes no último
  const inWorkspace = async (then: () => void): Promise<void> => {
    if (pending) await switchWorkspace(pending.id)
    then()
  }
  const target = pending?.name ?? name

  return (
    <div className="dashboard" role="region" aria-label={t('home.region')} tabIndex={-1} ref={rootRef}>
      <div className="dashboard__page">
        <header className="dashboard__hero">
          <Logo className="dashboard__logo dashboard__logo--alive" />
          <div className="dashboard__hello">
            <h1 className="dashboard__title">{greeting(t)}</h1>
            <p className="dashboard__date">
              {pulse.length ? (
                <>
                  <span className="dashboard__live-dot" aria-hidden="true" />
                  {pulse.join(' · ')}
                </>
              ) : (
                today
              )}
            </p>
          </div>
          <span className="node-spacer" />
          {target && (
            <button
              className="button button--primary dashboard__continue"
              title={t('home.continueTitle', { name: target })}
              onClick={() => (pending ? void switchWorkspace(pending.id) : close())}
            >
              <span className="dashboard__continue-name">{t('home.continue', { name: target })}</span>
              <Icon name="arrowRight" size={14} />
            </button>
          )}
        </header>

        <nav className="dashboard__actions" aria-label={t('home.quickActions')}>
          <QuickAction icon="plus" label={t('home.newAgent')} keys="Ctrl+Shift+T" index={0} onClick={() => void inWorkspace(() => useWorkspace.getState().openNewAgentDialog())} />
          <QuickAction icon="team" label={t('home.readyTeam')} hint={t('home.readyTeamHint')} index={1} onClick={() => void inWorkspace(() => useWorkspace.getState().setTeamsDialogOpen(true))} />
          <QuickAction icon="play" label={t('home.newRun')} hint={t('home.newRunHint')} index={2} onClick={() => useWorkspace.setState({ executionDialogOpen: true })} />
          <QuickAction icon="search" label={t('home.searchCommands')} keys="Ctrl+K" index={3} onClick={() => useWorkspace.getState().setPaletteOpen(true)} />
        </nav>

        <ExecutionsCard rows={rows} />

        <section className="dashboard__tiles" aria-label={t('home.summary')}>
          <Tile label={t('common.agents')} value={ready ? terminals.length : undefined} index={0} hint={floors ? t('home.agentsHintFloors', { workspaces: tn('home.workspaceCount', rows.length), floors: tn('home.floorCount', floors) }) : t('home.agentsHint', { workspaces: tn('home.workspaceCount', rows.length) })}>
            <Sparkline times={activity.map((a) => a.at)} />
          </Tile>
          <Tile
            label={t('home.working')}
            value={ready ? workingIds.length : undefined}
            index={1}
            hint={workingNames.length ? workingNames.slice(0, 3).join(', ') + (workingNames.length > 3 ? '…' : '') : t('home.workingNone')}
            mark={workingIds.length > 0 ? <span className="status-dot status-dot--working dashboard__beat" /> : undefined}
          />
          <Tile
            label={t('home.waiting')}
            value={ready ? waitingIds.length : undefined}
            index={2}
            tone={waitingIds.length ? 'warn' : undefined}
            hint={firstWaiting ? t('home.waitingAgent', { name: titleOf(firstWaiting) ?? t('home.someAgent') }) : waitingIds.length ? t('home.waitingElsewhere') : t('home.waitingNone')}
            mark={waitingIds.length > 0 ? <Icon name="bell" size={14} className="dashboard__bell" /> : undefined}
            onClick={firstWaiting ? () => goToAgent(firstWaiting) : undefined}
          />
          <Tile label={t('home.boardTasks')} value={ready ? tasks.total : undefined} index={3} hint={tasks.total ? t('home.tasksDone', { done: tasks.done, total: tasks.total }) : t('home.tasksNone')}>
            {tasks.total > 0 && (
              <span className="dashboard__progress" aria-hidden="true">
                <span style={{ width: `${Math.round((tasks.done / tasks.total) * 100)}%` }} />
              </span>
            )}
          </Tile>
        </section>

        <div className="dashboard__columns">
          <AgentsCard />
          <ActivityCard />
        </div>

        <WorkspacesCard rows={rows} currentId={currentId} status={status} />
        <ToolsCard />

        <footer className="dashboard__foot">
          {version && <span>CodingParty {version}</span>}
          <span>{t('home.footBack')}</span>
          <span>{t('home.footShortcuts')}</span>
          <span>{t('home.footSettings')}</span>
        </footer>
      </div>
    </div>
  )
}

function QuickAction({ icon, label, hint, keys, index, onClick }: { icon: IconName; label: string; hint?: string; keys?: string; index: number; onClick(): void }): React.JSX.Element {
  return (
    <button className="dashboard__action" style={{ '--i': index } as React.CSSProperties} onClick={onClick}>
      <span className="dashboard__action-icon">
        <Icon name={icon} size={16} />
      </span>
      <span className="dashboard__action-text">
        <span className="dashboard__action-label">{label}</span>
        {hint && <span className="dashboard__action-hint">{hint}</span>}
      </span>
      {keys && <kbd className="dashboard__action-keys">{keys}</kbd>}
    </button>
  )
}

function ExecutionsCard({ rows }: { rows: WorkspaceRow[] }): React.JSX.Element | null {
  const { t } = useT()
  const [error, setError] = useState('')
  const active = rows.flatMap(({ meta, executions }) => executions.map((execution) => ({ ...execution, meta })))
    .sort((a, b) => Number((a.finished && !a.needsIntegration) || a.task.execution?.control?.state === 'cancelled') - Number((b.finished && !b.needsIntegration) || b.task.execution?.control?.state === 'cancelled') || (b.task.log.at(-1)?.at ?? 0) - (a.task.log.at(-1)?.at ?? 0))
    .slice(0, 6)
  if (!active.length) return null

  return (
    <Card title={t('home.recentRuns')}>
      <div className="dashboard__list">
        {active.map(({ boardId, task, stage, finished, needsIntegration, meta }) => (
          <button className="dashboard__row dashboard__ws" key={meta.id + ":" + boardId + ":" + task.id}
            onClick={() => void openExecution(meta.id, { boardId, taskId: task.id }).catch((failure) => {
              setError(failure instanceof Error ? failure.message : String(failure))
            })}>
            <span className="dashboard__row-icon"><Icon name="board" size={15} /></span>
            <span className="dashboard__row-main">
              <span className="dashboard__row-name">{task.title}</span>
              <span className="dashboard__row-meta">{meta.name} · {stage ?? t('home.currentStage')}</span>
            </span>
            <span className="dashboard__when">{t(task.execution?.control?.state === 'cancelled' ? 'home.run.cancelled' : task.execution?.control?.state === 'paused' ? 'home.run.paused' :
              !task.execution?.startedAt ? 'home.run.draft' : needsIntegration ? 'home.run.integrationPending' : task.execution.integration?.landedAt ? 'home.run.integrated' : finished ? 'home.run.done' : 'home.run.open')}</span>
          </button>
        ))}
        {error && <p role="alert" className="execution-dialog__error">{error}</p>}
      </div>
    </Card>
  )
}

function Tile({
  label,
  value,
  hint,
  mark,
  index,
  tone,
  onClick,
  children
}: {
  label: string
  value: number | undefined
  hint: string
  mark?: React.ReactNode
  index: number
  tone?: 'warn'
  onClick?: () => void
  children?: React.ReactNode
}): React.JSX.Element {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      className={`dashboard__tile${tone ? ` dashboard__tile--${tone}` : ''}${onClick ? ' is-clickable' : ''}`}
      style={{ '--i': index } as React.CSSProperties}
      onClick={onClick}
    >
      <span className="dashboard__tile-label">
        {label}
        {mark}
      </span>
      <span className="dashboard__tile-value">{value === undefined ? '–' : <CountUp value={value} />}</span>
      {children}
      <span className="dashboard__tile-hint">{hint}</span>
    </Tag>
  )
}

function Card({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }): React.JSX.Element {
  return (
    <section className={`dashboard__card${className ? ` ${className}` : ''}`}>
      <h2 className="dashboard__card-title">
        {title}
        <span className="node-spacer" />
        {action}
      </h2>
      {children}
    </section>
  )
}

function WorkspacesCard({ rows, currentId, status }: { rows: WorkspaceRow[]; currentId: string; status: Record<string, string> }): React.JSX.Element {
  const { t, tn } = useT()
  const [newName, setNewName] = useState<string | null>(null)
  const commit = (): void => {
    const value = newName?.trim()
    setNewName(null)
    if (value) void createWorkspace(value)
  }
  return (
    <Card title="Workspaces">
      <div className="dashboard__ws-grid">
        {rows.map((r, index) => {
          const kinds = [...new Set(r.terminals.map((term) => term.kind))]
          const isCurrent = r.meta.id === currentId
          const working = new Set(r.terminals.filter((term) => status[term.id] === 'working').map((term) => term.id))
          const details = [tn('common.agentCount', r.terminals.length), ...(r.notes ? [tn('home.noteCount', r.notes)] : [])]
          return (
            <button
              key={r.meta.id}
              className={`dashboard__ws dashboard__ws-card${isCurrent ? ' is-current' : ''}`}
              style={{ '--i': index } as React.CSSProperties}
              onClick={() => void switchWorkspace(r.meta.id)}
            >
              <span className="dashboard__preview" aria-hidden="true">
                {r.preview.map((b) => (
                  <i
                    key={b.id}
                    className={`dashboard__preview-node is-${b.type}${working.has(b.id) ? ' is-working' : ''}`}
                    style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }}
                  />
                ))}
                {r.preview.length === 0 && <span className="dashboard__preview-empty">{t('home.emptyCanvas')}</span>}
              </span>
              <span className="dashboard__ws-info">
                <span className="dashboard__row-icon">{r.meta.floor ? '⎇' : <Icon name="folder" size={14} />}</span>
                <span className="dashboard__row-main">
                  <span className="dashboard__row-name">{r.meta.name}</span>
                  <span className="dashboard__row-meta">{details.join(' · ')}</span>
                </span>
                <span className="dashboard__kinds">
                  {kinds.slice(0, 4).map((kind) => (
                    <span key={kind} title={AGENT_LABELS[kind]} style={{ color: AGENT_STYLE[kind].color }}>
                      <AgentGlyph kind={kind} size={13} />
                    </span>
                  ))}
                </span>
              </span>
              <span className={`dashboard__when${isCurrent ? ' is-open' : ''}`}>{isCurrent ? t('home.openNow') : r.meta.modified ? ago(r.meta.modified) : ''}</span>
            </button>
          )
        })}
        {newName === null ? (
          <button className="dashboard__ws-new" style={{ '--i': rows.length } as React.CSSProperties} onClick={() => setNewName('')}>
            <Icon name="plus" size={16} />
            {t('home.newWorkspace')}
          </button>
        ) : (
          <div className="dashboard__ws-new is-editing">
            <input
              className="input dashboard__input"
              autoFocus
              placeholder={t('home.workspaceName')}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit()
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setNewName(null)
                }
              }}
            />
          </div>
        )}
      </div>
    </Card>
  )
}

const MAX_AGENTS = 8
type AgentState = 'attention' | 'working' | 'idle'
const STATE_ORDER: Record<AgentState, number> = { attention: 0, working: 1, idle: 2 }

// Agentes do workspace aberto, primeiro os que precisam de você. O anel gira enquanto o agente
// trabalha e pulsa quando ele espera você.
function AgentsCard(): React.JSX.Element {
  const { t } = useT()
  const nodes = useWorkspace((s) => s.nodes)
  const status = useWorkspace((s) => s.status)
  const since = useWorkspace((s) => s.statusSince)
  const attention = useWorkspace((s) => s.attention)
  const stateOf = (id: string): AgentState => (attention[id] ? 'attention' : status[id] === 'working' ? 'working' : 'idle')
  const agents = nodes
    .filter((n): n is TerminalFlowNode => n.type === 'terminal')
    .sort((a, b) => STATE_ORDER[stateOf(a.id)] - STATE_ORDER[stateOf(b.id)])
  const label = (id: string): string => {
    const state = stateOf(id)
    if (state === 'attention') return t('home.agentWaiting')
    if (state === 'idle') return t('home.agentIdle')
    if (!since[id]) return t('home.agentWorking')
    // Menos de um minuto: 'há instantes' (o ago diria só 'agora')
    return Date.now() - since[id] < 60_000 ? t('home.agentWorkingJustNow') : t('home.agentWorkingSince', { when: ago(since[id]) })
  }
  return (
    <Card title={t('home.agentsNow')} action={agents.length > 0 ? <span className="dashboard__card-hint">{t('home.agentsClickHint')}</span> : undefined}>
      {agents.length === 0 && <p className="dashboard__empty">{t('home.agentsEmpty')}</p>}
      <div className="dashboard__agents">
        {agents.slice(0, MAX_AGENTS).map((a, index) => {
          const state = stateOf(a.id)
          return (
            <button
              key={a.id}
              className={`dashboard__agent is-${state}`}
              style={{ '--i': index, '--agent-color': AGENT_STYLE[a.data.kind].color } as React.CSSProperties}
              title={AGENT_LABELS[a.data.kind]}
              onClick={() => goToAgent(a.id)}
            >
              <span className="dashboard__ring">
                <AgentGlyph kind={a.data.kind} size={15} />
              </span>
              <span className="dashboard__row-main">
                <span className="dashboard__row-name">{a.data.title}</span>
                <span className="dashboard__agent-state">{label(a.id)}</span>
              </span>
            </button>
          )
        })}
      </div>
      {agents.length > MAX_AGENTS && <p className="dashboard__more">{t('home.agentsMore', { n: agents.length - MAX_AGENTS })}</p>}
    </Card>
  )
}

const MAX_ACTIVITY = 5

// Mensagens entre os agentes; as novas entram deslizando
function ActivityCard(): React.JSX.Element {
  const { t } = useT()
  const activity = useWorkspace((s) => s.activity)
  const fresh = activity[0] && Date.now() - activity[0].at < 120_000
  return (
    <Card
      title={t('home.live')}
      className="dashboard__live"
      action={
        <span className={`dashboard__card-hint${fresh ? ' is-live' : ''}`}>
          <span className="dashboard__live-dot" aria-hidden="true" />
          {fresh ? t('home.liveNow') : t('home.liveActivity')}
        </span>
      }
    >
      {activity.length === 0 && <p className="dashboard__empty">{t('home.liveEmpty')}</p>}
      <div className="dashboard__feed">
        {activity.slice(0, MAX_ACTIVITY).map((e) => (
          <div key={e.id} className="dashboard__event">
            <span className="dashboard__event-route">
              {e.fromTitle} <span className="dashboard__arrow">→</span> {e.toTitle}
            </span>
            <span className="dashboard__when">{ago(e.at)}</span>
            <span className="dashboard__event-summary">{e.summary}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}

// O que está instalado neste computador (os mesmos itens dos Primeiros passos)
function ToolsCard(): React.JSX.Element {
  const { t, tn } = useT()
  const [check, setCheck] = useState<SetupCheck | null>(null)
  const [updates, setUpdates] = useState<AgentUpdate[]>([])
  // Confere de novo quando uma instalação termina
  const setupTick = useSetupRun((s) => s.tick)
  useEffect(() => {
    void window.spacepart.app.setupCheck().then(setCheck)
    void window.spacepart.app.agentUpdates(setupTick > 0).then(setUpdates, () => undefined)
  }, [setupTick])
  const items = [...SETUP_AGENTS, ...SETUP_TOOLS]
  const missing = check ? items.filter((i) => !check.installed[i.id]).length : 0
  return (
    <Card
      title={t('home.thisComputer')}
      action={
        updates.length > 0 ? (
          <button className="dashboard__link" onClick={() => useWorkspace.getState().setOnboardingOpen(true)}>
            {tn('home.updateAgents', updates.length)}
          </button>
        ) : missing > 0 ? (
          <button className="dashboard__link" onClick={() => useWorkspace.getState().setOnboardingOpen(true)}>
            {t('home.installMissing')}
          </button>
        ) : undefined
      }
    >
      <div className="dashboard__tools">
        {items.map((item) => {
          const installed = check?.installed[item.id]
          const update = updates.find((u) => u.id === item.id)
          return (
            <span key={item.id} className={`dashboard__tool${check && !installed ? ' is-missing' : ''}`} title={check ? (installed ? t('home.installed') : t('home.notInstalled')) : undefined}>
              <span className={`status-dot${installed ? '' : ' status-dot--off'}`} />
              {item.label}
              {check && !installed && <span className="dashboard__tool-state">{t('home.notInstalledShort')}</span>}
              {update && (
                <span className="dashboard__tool-state is-update" title={t('home.youHave', { version: update.current })}>
                  {t('home.available', { version: update.latest })}
                </span>
              )}
            </span>
          )
        })}
      </div>
    </Card>
  )
}
