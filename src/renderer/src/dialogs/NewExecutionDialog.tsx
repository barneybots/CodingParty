import { useEffect, useRef, useState } from 'react'
import {
  AGENT_LABELS,
  EXECUTION_REPORT_LABELS,
  type BoardExecution,
  type BoardNodeData,
  type SavedNode,
  type TerminalNodeData,
  type WorkspaceFile
} from '@shared/ipc'
import { createAutomaticExecution } from '../store/execution-team'
import { AutomaticPlanFields, initialAutomaticSetup } from './AutomaticPlanFields'
import { ensureRole, openExecution, saveNow, switchWorkspace } from '../store/persistence'
import { useWorkspace } from '../store/workspace'
import { goToAgent } from '../canvas/actions'

type Mode = 'free' | BoardExecution['mode']
type Report = BoardExecution['report']

const MODES: { id: Mode; label: string; description: string }[] = [
  { id: 'free', label: 'Livre', description: 'Abra o Canvas e trabalhe com os agentes.' },
  { id: 'direct', label: 'Pedido direto', description: 'Envie um objetivo e acompanhe pelo quadro.' },
  { id: 'planned', label: 'Planejado', description: 'Prepare o briefing e inicie quando estiver pronto.' },
  { id: 'automatic', label: 'Automático', description: 'Execute uma partitura com tarefas e dependências.' }
]

type ProjectNode = Pick<SavedNode, 'id' | 'type' | 'data'>

function projectOptions(nodes: ProjectNode[]) {
  const boards = nodes.flatMap((node) => {
    if (node.type !== 'board') return []
    const data = node.data as BoardNodeData
    return !data.executionBoard && data.stages.length > 1 ? [{ id: node.id, data }] : []
  })
  const agents = nodes.flatMap((node) => {
    if (node.type !== 'terminal') return []
    const data = node.data as TerminalNodeData
    if (data.kind === 'shell' || data.host?.type === 'ssh' || data.host?.type === 'docker') return []
    return [{ id: node.id, data }]
  })
  return { boards, agents }
}

type PendingPlanning = { id: string; workspaceId: string; terminalId?: string }

const localBrains = (nodes: ProjectNode[]) => projectOptions(nodes).agents.filter(({ data }) =>
  data.roleId === 'cerebro' && (!data.host || data.host.type === 'local'))

function abandonPlanning(pending: PendingPlanning): void {
  void window.spacepart.bus.cancelExecutionPlan(pending.workspaceId, pending.id).catch(() => undefined)
}

export function NewExecutionDialog(): React.JSX.Element | null {
  const open = useWorkspace((state) => state.executionDialogOpen)
  return open ? <ExecutionForm /> : null
}

function ExecutionForm(): React.JSX.Element {
  const workspaces = useWorkspace((state) => state.workspaces)
  const workspaceId = useWorkspace((state) => state.workspaceId)
  const pendingId = useWorkspace((state) => state.pendingWorkspace?.id)
  const nodes = useWorkspace((state) => state.nodes)
  const [projectId, setProjectId] = useState(workspaceId || pendingId || workspaces[0]?.id || '')
  const [otherProject, setOtherProject] = useState<{ id: string; file: WorkspaceFile | null }>()
  const [mode, setMode] = useState<Mode>('direct')
  const [automatic, setAutomatic] = useState(initialAutomaticSetup)
  const [report, setReport] = useState<Report>('summary')
  const [boardId, setBoardId] = useState('')
  const [stageId, setStageId] = useState('')
  const [agentId, setAgentId] = useState<string>()
  const [title, setTitle] = useState('')
  const [detail, setDetail] = useState('')
  const [criteria, setCriteria] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [requestId] = useState(() => crypto.randomUUID())
  const dialog = useRef<HTMLDialogElement>(null)
  const submitting = useRef(false)
  const [plannerId, setPlannerId] = useState('')
  const [planning, setPlanning] = useState<PendingPlanning>()
  const [plannerHidden, setPlannerHidden] = useState(false)
  const [proposalPlanner, setProposalPlanner] = useState<string>()
  const hasProposal = Boolean(proposalPlanner)
  const planningRef = useRef<PendingPlanning | undefined>(undefined)

  useEffect(() => {
    if (plannerHidden) return
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [plannerHidden])

  useEffect(() => () => {
    if (planningRef.current) abandonPlanning(planningRef.current)
  }, [])

  useEffect(() => {
    if (!projectId || projectId === workspaceId) return
    let active = true
    void window.spacepart.workspace.peek(projectId).then(
      (file) => { if (active) setOtherProject({ id: projectId, file }) },
      () => { if (active) setOtherProject({ id: projectId, file: null }) }
    )
    return () => { active = false }
  }, [projectId, workspaceId])

  const current = projectId === workspaceId
  const file = otherProject?.id === projectId ? otherProject.file : undefined
  const { boards, agents } = projectOptions(current ? nodes : file?.nodes ?? [])
  const board = boards.find((item) => item.id === boardId) ?? boards[0]
  const stages = board?.data.stages.slice(0, -1) ?? []
  const stage = stages.find((item) => item.id === stageId) ?? stages[0]
  const suggestedAgent = agents.find((agent) => agent.data.roleId === 'cerebro') ??
    agents.find((agent) => agent.id === stage?.owner) ?? agents[0]
  const selectedAgent = agents.find((agent) => agent.id === agentId) ??
    (agentId === undefined && mode === 'direct' ? suggestedAgent : undefined)
  const loading = Boolean(projectId && !current && file === undefined && mode !== 'free')
  const planners = localBrains(current ? nodes : file?.nodes ?? [])
  const chosenPlanner = planners.find((agent) => agent.id === plannerId) ??
    planners.find((agent) => !agent.data.unloaded) ?? planners[0]
  const canPlan = Boolean(projectId && !loading && (current || file) && title.trim() &&
    automatic.team.members.some((member) => member.kind !== 'shell') && (chosenPlanner || automatic.cwd.trim()))

  const cancelPlanning = (): void => {
    if (planningRef.current) abandonPlanning(planningRef.current)
    planningRef.current = undefined
    setPlanning(undefined)
  }
  const close = (): void => {
    cancelPlanning()
    useWorkspace.setState({ executionDialogOpen: false })
  }

  const propose = async (): Promise<void> => {
    if (!canPlan || planningRef.current || submitting.current) return
    const pending: PendingPlanning = { id: crypto.randomUUID(), workspaceId: projectId }
    planningRef.current = pending
    setPlanning(pending)
    setError('')
    const active = (): boolean => planningRef.current === pending
    try {
      await switchWorkspace(projectId)
      if (!active()) return
      const state = useWorkspace.getState()
      if (state.workspaceId !== projectId) throw new Error('Não foi possível abrir o projeto do plano.')
      const existing = localBrains(state.nodes).find((agent) => agent.id === chosenPlanner?.id)
      if (chosenPlanner && !existing) throw new Error('O Cérebro escolhido mudou. Selecione outro.')
      let terminalId: string
      if (existing) {
        terminalId = existing.id
        if (existing.data.unloaded) state.setUnloaded([terminalId], false)
      } else {
        const cwd = automatic.cwd.trim()
        if (!cwd || !(await window.spacepart.files.info(cwd)).folder) throw new Error('Escolha uma pasta existente para abrir o Cérebro.')
        if (!active()) return
        const { installed } = await window.spacepart.app.setupCheck()
        if (!active()) return
        const kind = installed.claude ? 'claude' : installed.opencode ? 'opencode' : undefined
        if (!kind) throw new Error('Para abrir o Cérebro, instale o Claude Code ou o OpenCode em Primeiros passos.')
        await ensureRole('cerebro')
        if (!active()) return
        const latest = useWorkspace.getState()
        if (latest.workspaceId !== projectId) throw new Error('O projeto do plano foi trocado.')
        const { x, y, zoom } = latest.viewport
        const role = latest.roles.find((item) => item.id === 'cerebro')
        terminalId = latest.addTerminal({ title: 'Cérebro', kind, cwd, roleId: 'cerebro', model: role?.defaultModel,
          center: { x: (window.innerWidth / 2 - x) / zoom, y: (window.innerHeight / 2 - y) / zoom } })
      }
      pending.terminalId = terminalId
      setPlanning({ ...pending })
      const latest = useWorkspace.getState()
      saveNow()
      const steps = await window.spacepart.bus.requestExecutionPlan(projectId, {
        id: pending.id, plannerId: terminalId, objective: title, projectFolder: automatic.cwd.trim(), context: detail, criteria,
        members: automatic.team.members.filter((member) => member.kind !== 'shell').map((member) => ({
          key: member.key, title: member.title,
          role: automatic.roles.find((item) => item.id === member.roleId)?.name ??
            latest.roles.find((item) => item.id === member.roleId)?.name ?? member.roleId
        }))
      }, latest.topology())
      if (!active()) return
      setAutomatic((current) => ({ ...current, steps }))
      setProposalPlanner(terminalId)
    } catch (failure) {
      if (active()) setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (active()) {
        planningRef.current = undefined
        setPlanning(undefined)
      }
    }
  }

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (!projectId || loading || submitting.current || planningRef.current) return
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      await switchWorkspace(projectId)
      const state = useWorkspace.getState()
      if (state.workspaceId !== projectId) throw new Error('Não foi possível abrir o projeto escolhido.')
      if (mode === 'free') {
        close()
        return
      }

      if (mode === 'automatic') {
        const location = await createAutomaticExecution(projectId, automatic, { id: requestId, mode, report, title, detail, criteria, plannerId: proposalPlanner })
        await openExecution(projectId, location)
        close()
        return
      }

      let target = projectOptions(state.nodes).boards.find((item) => item.id === board?.id)
      if (!target && board) throw new Error('O quadro foi alterado. Escolha um quadro disponível.')
      if (!target) {
        const { x, y, zoom } = state.viewport
        const newId = state.addBoard({ x: (window.innerWidth / 2 - x) / zoom, y: (window.innerHeight / 2 - y) / zoom })
        state.setBoardData(newId, {
          title: 'Execuções',
          stages: [
            { id: 'execute', name: 'Executar' },
            { id: 'review', name: 'Revisar', onFail: 'execute' },
            { id: 'done', name: 'Concluída' }
          ]
        })
        target = projectOptions(useWorkspace.getState().nodes).boards.find((item) => item.id === newId)
      }
      const stage = target?.data.stages.find((item) => item.id === (stageId || stages[0]?.id)) ??
        (!board ? target?.data.stages[0] : undefined)
      if (!target || !stage) throw new Error('Escolha uma etapa inicial disponível.')
      const updated = useWorkspace.getState()
      const location = await window.spacepart.bus.createExecution(projectId, target.id, {
        id: requestId, mode, report, title, detail, criteria, stage: stage.id, agentId: selectedAgent?.id
      }, updated.toFile(), updated.topology())
      await openExecution(projectId, location)
      close()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  const canSubmit = Boolean(projectId && !loading && (mode === 'free' ||
    ((current || file) && title.trim() && (mode === 'automatic' ? automatic.cwd.trim() : mode === 'planned' || selectedAgent))))
  const action = mode === 'free' ? 'Abrir Canvas' : mode === 'planned' ? 'Salvar rascunho' : 'Iniciar execução'
  const reporting = (
    <label className="field">
      <span className="field__label">Nível de explicação</span>
      <select className="input" value={report} onChange={(event) => setReport(event.target.value as Report)}>
        {Object.entries(EXECUTION_REPORT_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
  )
  const briefing = (
    <div className="execution-dialog__briefing">
      <label className="field">
        <span className="field__label">Contexto</span>
        <textarea className="input" rows={3} value={detail} maxLength={6000} onChange={(event) => setDetail(event.target.value)} />
      </label>
      <label className="field">
        <span className="field__label">Critérios de aceite</span>
        <textarea className="input" rows={2} value={criteria} maxLength={2000} onChange={(event) => setCriteria(event.target.value)} />
      </label>
    </div>
  )

  if (plannerHidden) {
    return (
      <div className="execution-planner-return">
        <span role="status">{planning ? 'Aguardando proposta do Cérebro' : hasProposal ? 'Proposta de plano disponível' : 'Pedido de plano encerrado'}</span>
        <button type="button" className="button button--primary" onClick={() => setPlannerHidden(false)}>Voltar ao plano</button>
      </div>
    )
  }

  return (
    <dialog ref={dialog} className="dialog execution-dialog" aria-labelledby="execution-title"
      onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation() }}
      onCancel={(event) => { event.preventDefault(); if (!busy) close() }}>
      <h2 id="execution-title" className="dialog__title">Nova execução</h2>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={busy || Boolean(planning)} className="execution-dialog__form">
          <fieldset className="execution-dialog__modes">
            <legend className="field__label">Modo de trabalho</legend>
            <div className="execution-dialog__choices">
              {MODES.map((option) => (
                <label key={option.id} className="execution-dialog__choice">
                  <input type="radio" name="execution-mode" checked={option.id === mode}
                    onChange={() => { setMode(option.id); setAgentId(undefined); setError('') }} />
                  <span><strong>{option.label}</strong><small>{option.description}</small></span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="field">
            <span className="field__label">Projeto</span>
            <select className="input" value={projectId} onChange={(event) => {
              setProjectId(event.target.value); setBoardId(''); setStageId(''); setAgentId(undefined); setPlannerId(''); setError('')
            }}>
              {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
          </label>
          {mode !== 'free' && (
            <>
              <label className="field">
                <span className="field__label">Objetivo</span>
                <input className="input" value={title} maxLength={140} required placeholder="Ex.: corrigir o login quando a sessão expira"
                  onChange={(event) => setTitle(event.target.value)} />
              </label>
              {loading && <p role="status" className="field__hint">Carregando projeto…</p>}
              {!current && file === null && <p role="status" className="field__hint">Não foi possível carregar este projeto.</p>}
              {(current || file) && mode === 'automatic' && (
                <>
                  {reporting}
                  <AutomaticPlanFields setup={automatic} onChange={(next) => {
                    if (next.team.id !== automatic.team.id) setProposalPlanner(undefined)
                    setAutomatic(next)
                  }} planning={(
                    <div className="execution-planner">
                      {planners.length > 1 && (
                        <label className="field">
                          <span className="field__label">Cérebro do planejamento</span>
                          <select className="input" value={chosenPlanner?.id} onChange={(event) => setPlannerId(event.target.value)}>
                            {planners.map((agent) => <option key={agent.id} value={agent.id}>{agent.data.title}</option>)}
                          </select>
                        </label>
                      )}
                      <button type="button" className="button" disabled={!canPlan} onClick={() => void propose()}>
                        {hasProposal ? 'Gerar outra proposta' : 'Gerar plano com o Cérebro'}
                      </button>
                      {hasProposal
                        ? <p role="status" className="field__hint">Proposta recebida. Revise as tarefas abaixo antes de iniciar.</p>
                        : <p className="field__hint">{chosenPlanner
                          ? chosenPlanner.data.title + ' prepara a proposta com base no objetivo e na equipe da Partitura.'
                          : 'Ao gerar, o CodingParty abre um Cérebro na pasta escolhida.'}</p>}
                    </div>
                  )} />
                </>
              )}
              {(current || file) && mode !== 'automatic' && (
                <>
                  {board ? (
                    <div className="execution-dialog__columns">
                      <label className="field">
                        <span className="field__label">Quadro</span>
                        <select className="input" value={board.id} onChange={(event) => {
                          setBoardId(event.target.value); setStageId(''); setAgentId(undefined)
                        }}>
                          {boards.map((item) => <option key={item.id} value={item.id}>{item.data.title}</option>)}
                        </select>
                      </label>
                      <label className="field">
                        <span className="field__label">Etapa inicial</span>
                        <select className="input" value={stage?.id} onChange={(event) => {
                          setStageId(event.target.value); setAgentId(undefined)
                        }}>
                          {stages.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </select>
                      </label>
                    </div>
                  ) : <p className="field__hint">O projeto vai receber um quadro chamado Execuções.</p>}
                  <div className="execution-dialog__columns">
                    <label className="field">
                      <span className="field__label">Agente inicial</span>
                      <select className="input" value={selectedAgent?.id ?? ''} onChange={(event) => setAgentId(event.target.value)}>
                        {mode === 'planned' && <option value="">Responsável da etapa, se houver</option>}
                        {mode === 'direct' && agents.length === 0 && <option value="">Nenhum agente disponível</option>}
                        {agents.map(({ id, data }) => (
                          <option key={id} value={id}>{data.title} · {AGENT_LABELS[data.kind]}{data.unloaded ? ' · descarregado' : ''}</option>
                        ))}
                      </select>
                      {mode === 'direct' && agents.length === 0 && <small className="field__hint">Abra o Canvas no modo Livre para adicionar um agente.</small>}
                    </label>
                    {reporting}
                  </div>
                </>
              )}
              {mode === 'planned' ? briefing : <details><summary>Adicionar contexto e critérios</summary>{briefing}</details>}
            </>
          )}
        </fieldset>
        {planning && (
          <div className="execution-planner__status">
            <span role="status">Aguardando proposta do Cérebro…</span>
            {planning.terminalId && <button type="button" className="button" onClick={() => {
              setPlannerHidden(true)
              goToAgent(planning.terminalId!)
            }}>Ver terminal</button>}
            <button type="button" className="button" onClick={cancelPlanning}>Cancelar pedido</button>
          </div>
        )}
        {error && <p role="alert" className="execution-dialog__error">{error}</p>}
        <div className="dialog__actions">
          <button type="button" className="button" onClick={close} disabled={busy}>Cancelar</button>
          <button type="submit" className="button button--primary" disabled={!canSubmit || busy || Boolean(planning)}>{busy ? 'Aguarde…' : action}</button>
        </div>
      </form>
    </dialog>
  )
}
