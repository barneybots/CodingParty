import { useEffect, useMemo, useRef, useState } from 'react'
import { planTasks } from '@shared/execution-plan'
import { AGENT_LABELS, SETUP_AGENTS, SETUP_TOOLS, type AgentKind, type AgentUpdate, type BoardNodeData, type BoardTask, type SetupCheck, type WorkspaceFile, type WorkspaceMeta } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon } from '../components/Icon'
import { Logo } from '../components/Logo'
import { useSetupRun } from '../dialogs/SetupRunDialog'
import { createWorkspace, openExecution, switchWorkspace } from '../store/persistence'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { goToAgent } from './actions'
import { ago } from './BrainPanel'

// Tela inicial: o resumo do que existe no app (workspaces, agentes, o que eles estão fazendo e o
// que está instalado) e os atalhos para continuar. Fica por cima do canvas, que continua montado:
// os terminais não param. Sai sozinha quando a pessoa vai para um agente ou um workspace.

const close = (): void => useWorkspace.getState().setDashboardOpen(false)

export function Dashboard(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.dashboardOpen)
  return open ? <Home /> : null
}

interface WorkspaceRow {
  meta: WorkspaceMeta
  terminals: { id: string; kind: AgentKind }[]
  notes: number
  executions: ExecutionRow[]
}

interface ExecutionRow {
  boardId: string
  task: BoardTask
  stage: string
  finished: boolean
  needsIntegration: boolean
}

const summarize = (meta: WorkspaceMeta, nodes: Pick<WorkspaceFile['nodes'][number], 'id' | 'type' | 'data'>[]): WorkspaceRow => ({
  meta,
  terminals: nodes.filter((n) => n.type === 'terminal').map((n) => ({ id: n.id, kind: (n.data as { kind: AgentKind }).kind })),
  notes: nodes.filter((n) => n.type === 'note').length,
  executions: nodes.flatMap((node) => {
    if (node.type !== 'board') return []
    const board = node.data as BoardNodeData
    return board.tasks.filter((task) => task.execution).map((task) => ({
      boardId: node.id,
      task,
      stage: board.stages.find((step) => step.id === task.stage)?.name ?? 'Etapa atual',
      finished: task.stage === board.stages.at(-1)?.id,
      needsIntegration: !task.execution?.integration?.landedAt && task.stage === board.stages.at(-1)?.id &&
        planTasks(board, task.execution!.id).some((item) => item.checkout?.workspaceId === meta.id && item.delivery?.review?.decision === 'approved')
    }))
  })
})

const greeting = (): string => {
  const hour = new Date().getHours()
  return hour < 5 ? 'Boa noite' : hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

function Home(): React.JSX.Element {
  const workspaces = useWorkspace((s) => s.workspaces)
  const currentId = useWorkspace((s) => s.workspaceId)
  const name = useWorkspace((s) => s.name)
  // Ainda na tela inicial do começo: nenhum workspace carregado
  const pending = useWorkspace((s) => (s.workspaceId ? null : s.pendingWorkspace))
  const nodes = useWorkspace((s) => s.nodes)
  const status = useWorkspace((s) => s.status)
  const attention = useWorkspace((s) => s.attention)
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
          .map(async (w) => summarize(w, (await window.spacepart.workspace.peek(w.id))?.nodes ?? []))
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
    const current = summarize({ ...meta, name }, nodes)
    return [current, ...rest]
  }, [metas, others, currentId, name, nodes])

  const terminals = rows.flatMap((r) => r.terminals)
  const working = terminals.filter((t) => status[t.id] === 'working').length
  const waiting = terminals.filter((t) => attention[t.id]).length
  const floors = rows.filter((r) => r.meta.floor).length
  const here = currentId ? (rows[0]?.terminals.length ?? 0) : 0
  const ready = others !== null

  const today = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="dashboard" role="region" aria-label="Início" tabIndex={-1} ref={rootRef}>
      <div className="dashboard__page">
        <header className="dashboard__hero">
          <Logo className="dashboard__logo" />
          <div className="dashboard__hello">
            <h1 className="dashboard__title">{greeting()}</h1>
            <p className="dashboard__date">{today}</p>
          </div>
          <span className="node-spacer" />
          <button
            className="button"
            onClick={async () => {
              // O agente nasce no canvas: sem workspace carregado, entra antes no último
              if (pending) await switchWorkspace(pending.id)
              useWorkspace.getState().openNewAgentDialog()
            }}
          >
            Novo agente
          </button>
          <button
            className="button dashboard__continue"
            title={`Abrir o canvas de ${pending?.name ?? name}`}
            onClick={() => (pending ? void switchWorkspace(pending.id) : close())}
          >
            <span className="dashboard__continue-name">Abrir {pending?.name ?? name}</span>
            <Icon name="arrowRight" size={14} />
          </button>
          <button className="button button--primary" onClick={() => useWorkspace.setState({ executionDialogOpen: true })}>
            Nova execução
          </button>
        </header>

        <ExecutionsCard rows={rows} />
        <section className="dashboard__tiles" aria-label="Resumo">
          <Tile label="Workspaces" value={ready ? rows.length : '–'} hint={floors ? plural(floors, 'andar', 'andares') : 'nenhum andar'} />
          <Tile label="Agentes" value={ready ? terminals.length : '–'} hint={currentId ? `${here} neste workspace` : 'nenhum ligado ainda'} />
          <Tile
            label="Trabalhando"
            value={ready ? working : '–'}
            hint={working ? 'neste momento' : 'nenhum agora'}
            mark={working > 0 ? <span className="status-dot status-dot--working" /> : undefined}
          />
          <Tile
            label="Esperando você"
            value={ready ? waiting : '–'}
            hint={waiting ? 'pararam e pedem atenção' : 'nada pendente'}
            mark={waiting > 0 ? <Icon name="bell" size={14} className="dashboard__bell" /> : undefined}
          />
        </section>

        <div className="dashboard__columns">
          <WorkspacesCard rows={rows} currentId={currentId} />
          <div className="dashboard__stack">
            <AgentsCard />
            <ActivityCard />
            <ToolsCard />
          </div>
        </div>

        <footer className="dashboard__foot">
          {version && <span>CodingParty {version}</span>}
          <span>Ctrl+Shift+H volta para esta tela</span>
          <span>Para abrir direto no canvas, desligue em Configurações</span>
        </footer>
      </div>
    </div>
  )
}

function ExecutionsCard({ rows }: { rows: WorkspaceRow[] }): React.JSX.Element | null {
  const [error, setError] = useState('')
  const active = rows.flatMap(({ meta, executions }) => executions.map((execution) => ({ ...execution, meta })))
    .sort((a, b) => Number((a.finished && !a.needsIntegration) || a.task.execution?.control?.state === 'cancelled') - Number((b.finished && !b.needsIntegration) || b.task.execution?.control?.state === 'cancelled') || (b.task.log.at(-1)?.at ?? 0) - (a.task.log.at(-1)?.at ?? 0))
    .slice(0, 6)
  if (!active.length) return null

  return (
    <Card title="Execuções recentes">
      <div className="dashboard__list">
        {active.map(({ boardId, task, stage, finished, needsIntegration, meta }) => (
          <button className="dashboard__row dashboard__ws" key={meta.id + ":" + boardId + ":" + task.id}
            onClick={() => void openExecution(meta.id, { boardId, taskId: task.id }).catch((failure) => {
              setError(failure instanceof Error ? failure.message : String(failure))
            })}>
            <span className="dashboard__row-icon"><Icon name="board" size={15} /></span>
            <span className="dashboard__row-main">
              <span className="dashboard__row-name">{task.title}</span>
              <span className="dashboard__row-meta">{meta.name} · {stage}</span>
            </span>
            <span className="dashboard__when">{task.execution?.control?.state === 'cancelled' ? 'Cancelada' : task.execution?.control?.state === 'paused' ? 'Pausada' :
              !task.execution?.startedAt ? 'Rascunho' : needsIntegration ? 'Integração pendente' : task.execution.integration?.landedAt ? 'Integrada' : finished ? 'Concluída' : 'Abrir execução'}</span>
          </button>
        ))}
        {error && <p role="alert" className="execution-dialog__error">{error}</p>}
      </div>
    </Card>
  )
}

function Tile({ label, value, hint, mark }: { label: string; value: number | string; hint: string; mark?: React.ReactNode }): React.JSX.Element {
  return (
    <div className="dashboard__tile">
      <span className="dashboard__tile-label">
        {label}
        {mark}
      </span>
      <span className="dashboard__tile-value">{value}</span>
      <span className="dashboard__tile-hint">{hint}</span>
    </div>
  )
}

function Card({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="dashboard__card">
      <h2 className="dashboard__card-title">
        {title}
        <span className="node-spacer" />
        {action}
      </h2>
      {children}
    </section>
  )
}

function WorkspacesCard({ rows, currentId }: { rows: WorkspaceRow[]; currentId: string }): React.JSX.Element {
  const [newName, setNewName] = useState<string | null>(null)
  const commit = (): void => {
    const value = newName?.trim()
    setNewName(null)
    if (value) void createWorkspace(value)
  }
  return (
    <Card
      title="Workspaces"
      action={
        <button className="sidebar__add" aria-label="Novo workspace" data-tip="Novo workspace" data-tip-pos="left" onClick={() => setNewName('')}>
          <Icon name="plus" size={13} />
        </button>
      }
    >
      <div className="dashboard__list">
        {newName !== null && (
          <input
            className="input dashboard__input"
            autoFocus
            placeholder="Nome do workspace"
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
        )}
        {rows.map((r) => {
          const kinds = [...new Set(r.terminals.map((t) => t.kind))]
          const isCurrent = r.meta.id === currentId
          const details = [plural(r.terminals.length, 'agente', 'agentes'), ...(r.notes ? [plural(r.notes, 'nota', 'notas')] : [])]
          return (
            <button key={r.meta.id} className="dashboard__row dashboard__ws" onClick={() => void switchWorkspace(r.meta.id)}>
              <span className="dashboard__row-icon">{r.meta.floor ? '⎇' : <Icon name="folder" size={15} />}</span>
              <span className="dashboard__row-main">
                <span className="dashboard__row-name">{r.meta.name}</span>
                <span className="dashboard__row-meta">{details.join(' · ')}</span>
              </span>
              <span className="dashboard__kinds">
                {kinds.map((kind) => (
                  <span key={kind} title={AGENT_LABELS[kind]} style={{ color: AGENT_STYLE[kind].color }}>
                    <AgentGlyph kind={kind} size={14} />
                  </span>
                ))}
              </span>
              <span className={`dashboard__when${isCurrent ? ' is-open' : ''}`}>{isCurrent ? 'aberto' : r.meta.modified ? ago(r.meta.modified) : ''}</span>
            </button>
          )
        })}
      </div>
    </Card>
  )
}

const MAX_AGENTS = 6
type AgentState = 'attention' | 'working' | 'idle'
const STATE_ORDER: Record<AgentState, number> = { attention: 0, working: 1, idle: 2 }

// Agentes do workspace aberto, primeiro os que precisam de você
function AgentsCard(): React.JSX.Element {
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
    if (state === 'attention') return 'Esperando você'
    if (state === 'idle') return 'Parado'
    return since[id] ? `Trabalhando, ${ago(since[id]).replace('agora', 'há instantes')}` : 'Trabalhando'
  }
  return (
    <Card title="Agentes neste workspace">
      {agents.length === 0 && <p className="dashboard__empty">Nenhum agente ainda. Use "Novo agente" para abrir o primeiro.</p>}
      <div className="dashboard__list">
        {agents.slice(0, MAX_AGENTS).map((a) => (
          <button key={a.id} className="dashboard__row dashboard__agent" title={AGENT_LABELS[a.data.kind]} onClick={() => goToAgent(a.id)}>
            <span className={`status-dot status-dot--${stateOf(a.id)}`} />
            <span style={{ color: AGENT_STYLE[a.data.kind].color, display: 'grid' }}>
              <AgentGlyph kind={a.data.kind} size={14} />
            </span>
            <span className="dashboard__row-name">{a.data.title}</span>
            <span className="dashboard__when">{label(a.id)}</span>
          </button>
        ))}
      </div>
      {agents.length > MAX_AGENTS && <p className="dashboard__more">e mais {agents.length - MAX_AGENTS}</p>}
    </Card>
  )
}

const MAX_ACTIVITY = 4

function ActivityCard(): React.JSX.Element {
  const activity = useWorkspace((s) => s.activity)
  return (
    <Card title="Atividade recente">
      {activity.length === 0 && <p className="dashboard__empty">Quando os agentes trocarem mensagens, aparece aqui.</p>}
      <div className="dashboard__list">
        {activity.slice(0, MAX_ACTIVITY).map((e) => (
          <div key={e.id} className="dashboard__event">
            <span className="dashboard__event-route">
              {e.fromTitle} → {e.toTitle}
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
      title="Neste computador"
      action={
        updates.length > 0 ? (
          <button className="dashboard__link" onClick={() => useWorkspace.getState().setOnboardingOpen(true)}>
            {updates.length === 1 ? 'Atualizar 1 agente' : `Atualizar ${updates.length} agentes`}
          </button>
        ) : missing > 0 ? (
          <button className="dashboard__link" onClick={() => useWorkspace.getState().setOnboardingOpen(true)}>
            Instalar o que falta
          </button>
        ) : undefined
      }
    >
      <div className="dashboard__tools">
        {items.map((item) => {
          const installed = check?.installed[item.id]
          const update = updates.find((u) => u.id === item.id)
          return (
            <span key={item.id} className={`dashboard__tool${check && !installed ? ' is-missing' : ''}`} title={check ? (installed ? 'Instalado' : 'Não instalado') : undefined}>
              <span className={`status-dot${installed ? '' : ' status-dot--off'}`} />
              {item.label}
              {check && !installed && <span className="dashboard__tool-state">não instalado</span>}
              {update && (
                <span className="dashboard__tool-state is-update" title={`Você tem ${update.current}`}>
                  {update.latest} disponível
                </span>
              )}
            </span>
          )
        })}
      </div>
    </Card>
  )
}
