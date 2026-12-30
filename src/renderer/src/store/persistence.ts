import {
  AGENT_LABELS,
  AI_AGENTS,
  type AgentRequest,
  type AgentRequestResult,
  type ExecutionLocation,
  type FloorRepoStatus,
  type FloorResult,
  type Level,
  type RaceRequest,
  type WorkspaceMeta
} from '@shared/ipc'
import { t } from '@shared/i18n'
import { findRoleByName } from '@shared/project'
import { applyTheme } from '../components/theme'
import { clearHistory, initHistory } from './history'
import { newId, setPendingPrompt, useWorkspace, type TerminalFlowNode } from './workspace'
import { startToolsSetup } from '../dialogs/SetupRunDialog'

// Liga o estado do projeto ao disco e ao AgentBus:
// - carrega o último workspace aberto e os papéis
// - salva sozinho a cada mudança (com um pequeno atraso para não gravar a cada pixel arrastado)
// - mantém o main sabendo quem está ligado a quem, por workspace
// - troca, cria, renomeia e apaga workspaces

const SAVE_DELAY_MS = 600
const TOPOLOGY_DELAY_MS = 100

const api = (): typeof window.spacepart => window.spacepart

let saveTimer: ReturnType<typeof setTimeout> | undefined
let topologyTimer: ReturnType<typeof setTimeout> | undefined
let lastTopology = ''

export function saveNow(): void {
  clearTimeout(saveTimer)
  saveTimer = undefined
  const s = useWorkspace.getState()
  if (s.workspaceId) api().workspace.save(s.workspaceId, s.toFile())
}

export function pushTopology(): void {
  const s = useWorkspace.getState()
  const topology = s.topology()
  const json = s.workspaceId + JSON.stringify(topology)
  if (json === lastTopology) return
  lastTopology = json
  api().bus.setTopology(s.workspaceId, topology)
}

async function refreshList(): Promise<WorkspaceMeta[]> {
  const list = await api().workspace.list()
  useWorkspace.getState().setWorkspaces(list)
  return list
}

export async function initWorkspace(): Promise<void> {
  // Erros da interface vão para o mesmo arquivo de log do app
  window.addEventListener('error', (e) => api().log.error(`${e.message} (${e.filename}:${e.lineno})`))
  window.addEventListener('unhandledrejection', (e) => api().log.error(`Promise rejeitada: ${String(e.reason)}`))

  const [roles, current, saved] = await Promise.all([api().roles.load(), api().workspace.current(), api().prefs.get()])
  useWorkspace.getState().setRoles(roles)
  useWorkspace.getState().setRoutines(await api().routines.list())
  api().routines.onChanged((list) => useWorkspace.getState().setRoutines(list))
  // Rotina num workspace que não está aberto: só o que está à vista entra na atividade
  api().routines.onFired((e) => {
    if (e.workspaceId !== useWorkspace.getState().workspaceId) return
    useWorkspace.getState().logActivity({ from: 'voce', to: e.targetId, kind: 'composer', summary: t('panels.routineActivity', { name: e.name, text: e.text }) })
  })
  applyTheme(saved.theme, saved.accent)
  useWorkspace.setState({ prefs: saved })
  await offerNewRole('cerebro')
  const list = await refreshList()
  // Primeira vez no 2.0: quem já juntava vários agentes num projeto começa vendo tudo
  if (!saved.level) useWorkspace.getState().setPrefs({ level: await guessLevel(list) })
  // O último projeto só carrega (e liga os agentes) quando a pessoa entra nele
  useWorkspace.setState({ pendingWorkspace: current })
  initHistory()
  // Título da janela (aparece na barra de tarefas): quantos agentes esperam você
  // (escreve de novo também quando o idioma muda)
  useWorkspace.subscribe((s, prev) => {
    if (s.attention === prev.attention && s.prefs.language === prev.prefs.language) return
    const waiting = Object.keys(s.attention).length
    document.title = waiting ? t('panels.windowTitleWaiting', { n: waiting }) : 'CodingParty'
  })

  useWorkspace.subscribe((s, prev) => {
    if (s.workspaceId !== prev.workspaceId) return // troca de workspace: tratada em switchWorkspace
    const persisted =
      s.nodes !== prev.nodes ||
      s.edges !== prev.edges ||
      s.name !== prev.name ||
      s.drafts !== prev.drafts ||
      s.view !== prev.view ||
      s.lastCwd !== prev.lastCwd ||
      s.lastKind !== prev.lastKind ||
      s.lastRoleId !== prev.lastRoleId
    if (persisted) {
      clearTimeout(saveTimer)
      saveTimer = setTimeout(saveNow, SAVE_DELAY_MS)
    }
    if (s.nodes !== prev.nodes || s.edges !== prev.edges || s.roles !== prev.roles) {
      clearTimeout(topologyTimer)
      topologyTimer = setTimeout(pushTopology, TOPOLOGY_DELAY_MS)
    }
  })

  window.addEventListener('beforeunload', () => {
    clearTimeout(saveTimer)
    const s = useWorkspace.getState()
    if (s.workspaceId) api().workspace.saveSync(s.workspaceId, s.toFile())
  })

  // Já está guardada no disco pelo motor
  api().bus.onActivity((id, entry) => {
    if (id === useWorkspace.getState().workspaceId) useWorkspace.getState().addActivity(entry)
  })
  // Já está gravada: falta só aparecer aqui
  api().bus.onNoteAppend((n) => void whenOpen(n.workspaceId, () => useWorkspace.getState().appendNote(n.noteId, n.text)))
  // Pedidos da trava de segurança de qualquer workspace aparecem (o agente está esperando);
  // sem resposta em 3 minutos o bus bloqueia e o pedido some da tela
  api().bus.onGuardRequest((r) => useWorkspace.getState().addGuard(r))
  api().bus.onGuardResolved((id) => useWorkspace.getState().resolveGuard(id))
  // Um agente pediu outro (spacepart agente novo): nasce ao lado dele, ligado (ele manda no novo)
  // (só pedidos do projeto que está na tela; os dos outros o motor atende)
  api().bus.onAgentRequest(async (r) => {
    await opening
    api().bus.agentRequestDone(r.requestId, createLedAgent(r))
  })
  api().bus.onBandRequest((r) => void whenOpen(r.workspaceId, () => useWorkspace.getState().createBand(r.members, r.title)))
  api().bus.onBoardUpdate((u) => {
    if (u.workspaceId === useWorkspace.getState().workspaceId) useWorkspace.getState().applyBoardUpdate(u)
  })
  api().generator.onUpdate((e) => void whenOpen(e.workspaceId, () => useWorkspace.getState().applyGeneratorEvent(e)))
  api().pty.onUsage((report) => useWorkspace.getState().setUsage(report))
  // Geração de imagens: o andamento da instalação e, no primeiro início, a escolha feita no
  // instalador do CodingParty (o download começa na hora)
  api().generator.onSetupProgress((p) => useWorkspace.getState().setImageSetupProgress(p))
  const pending = await api().generator.setupPending()
  if (pending) api().generator.setupStart(pending)
  // O instalador pediu o Node.js e o Git: confere e instala só o que faltar
  if (await api().app.toolsPending()) void startToolsSetup()
  // O instalador pediu modelos: a janela das imagens mostra o andamento
  if (pending) useWorkspace.getState().openImageSetup(pending)
  api().pty.onStatus(({ id, state, notify, reason }) => useWorkspace.getState().setStatus(id, state, notify, reason))
}

async function guessLevel(list: WorkspaceMeta[]): Promise<Level> {
  for (const { id } of list) {
    const ws = await api().workspace.peek(id)
    if ((ws?.nodes ?? []).filter((node) => node.type === 'terminal').length > 1) return 'completo'
  }
  return 'essencial'
}

function createLedAgent(r: AgentRequest): AgentRequestResult {
  const s = useWorkspace.getState()
  if (r.workspaceId !== s.workspaceId) {
    return { error: t('agenttext.newAgent.workspaceClosed') }
  }
  const leader = s.nodes.find((n): n is TerminalFlowNode => n.id === r.leaderId && n.type === 'terminal')
  if (!leader) return { error: t('agenttext.newAgent.notFound') }
  const role = findRoleByName(r.role, s.roles)
  if (r.role?.trim() && !role) return { error: t('agenttext.newAgent.unknownRole', { role: r.role, roles: s.roles.map((x) => x.name).join(', ') }) }
  const id = s.addTerminal({
    title: r.title?.trim() || role?.name || AGENT_LABELS[r.kind],
    kind: r.kind,
    cwd: r.cwd?.trim() || leader.data.cwd,
    roleId: role?.id,
    delegatedBy: r.leaderId,
    // Só ganha o bypass quem foi criado por um líder em bypass
    bypass: leader.data.bypass === true
  })
  setPendingPrompt(id, r.prompt)
  useWorkspace.setState({ edges: [...useWorkspace.getState().edges, { id: newId('e'), source: leader.id, target: id, data: { kind: 'comanda' } }] })
  const title = useWorkspace.getState().nodes.find((n) => n.id === id)?.data.title ?? r.title ?? AGENT_LABELS[r.kind]
  useWorkspace.getState().logActivity({ from: leader.id, to: id, kind: 'message', summary: t('panels.newAgentActivity', { prompt: r.prompt }) })
  pushTopology()
  return { id, title }
}

// Projeto sendo aberto agora: o que chegar para ele espera a tela ter o conteúdo
let opening: Promise<void> | undefined

async function whenOpen(workspaceId: string, run: () => void): Promise<void> {
  await opening
  if (workspaceId === useWorkspace.getState().workspaceId) run()
}

function openWorkspace(meta: WorkspaceMeta): Promise<void> {
  const run = loadIntoScreen(meta)
  const settled = run.catch(() => undefined).then(() => {
    if (opening === settled) opening = undefined
  })
  opening = settled
  return run
}

async function loadIntoScreen(meta: WorkspaceMeta): Promise<void> {
  const [ws, activity] = await Promise.all([api().workspace.load(meta.id), api().bus.activity(meta.id)])
  useWorkspace.getState().hydrate(meta.id, ws, meta.name)
  useWorkspace.setState({ activity })
  pushTopology()
}

// Volta o workspace aberto a uma cópia de segurança. Terminais que não existem na cópia são
// encerrados (como ao apagar o nó); os que existem continuam rodando.
export async function restoreBackup(name: string): Promise<void> {
  const s = useWorkspace.getState()
  saveNow()
  const ws = await api().workspace.restore(s.workspaceId, name)
  const kept = new Set(ws.nodes.map((n) => n.id))
  const gone = s.nodes.filter((n) => !kept.has(n.id)).map((n) => n.id)
  if (gone.length) s.removeNodes(gone)
  useWorkspace.getState().hydrate(s.workspaceId, ws, s.name)
  clearHistory()
  saveNow()
  pushTopology()
}

// Os terminais do workspace anterior continuam rodando em segundo plano.
export async function switchWorkspace(id: string): Promise<void> {
  if (useWorkspace.getState().pendingWorkspace) useWorkspace.setState({ pendingWorkspace: null })
  const s = useWorkspace.getState()
  if (id === s.workspaceId) return
  saveNow()
  const meta = s.workspaces.find((w) => w.id === id)
  if (!meta) return
  await openWorkspace(meta)
}

export async function openExecution(workspaceId: string, location: ExecutionLocation): Promise<void> {
  await switchWorkspace(workspaceId)
  if (useWorkspace.getState().workspaceId !== workspaceId) throw new Error(t('panels.executionUnavailable'))
  useWorkspace.setState({ attentionTarget: { workspaceId, nodeId: location.boardId, taskId: location.taskId } })
}

export async function cycleWorkspace(step: 1 | -1): Promise<void> {
  const { workspaces, workspaceId } = useWorkspace.getState()
  if (workspaces.length < 2) return
  const index = workspaces.findIndex((w) => w.id === workspaceId)
  await switchWorkspace(workspaces[(index + step + workspaces.length) % workspaces.length].id)
}

export async function createWorkspace(name: string): Promise<void> {
  const meta = await api().workspace.create(name.trim() || t('panels.newWorkspace'))
  await refreshList()
  await switchWorkspace(meta.id)
}

export async function renameWorkspace(id: string, name: string): Promise<void> {
  const clean = name.trim()
  if (!clean) return
  const s = useWorkspace.getState()
  if (id === s.workspaceId) {
    s.setName(clean) // o salvamento automático grava o nome
  } else {
    await api().workspace.rename(id, clean)
    await refreshList()
  }
}

// Encerra os terminais do workspace e manda o arquivo para a Lixeira. Num andar, pode também
// remover as worktrees; devolve as que não puderam ser removidas.
export async function deleteWorkspace(id: string, removeWorktrees = false): Promise<string[]> {
  const s = useWorkspace.getState()
  if (s.workspaces.length < 2) return []
  if (id === s.workspaceId) {
    const other = s.workspaces.find((w) => w.id !== id)!
    await switchWorkspace(other.id)
  }
  const failures = await api().workspace.remove(id, removeWorktrees)
  await refreshList()
  return failures
}

// Descarrega um workspace: os processos dele saem da memória e voltam, continuando as conversas,
// quando ele for aberto de novo. Se é o aberto, ele fecha e fica a tela inicial, sem abrir outro
// (o botão Abrir dela volta para ele).
export async function unloadWorkspace(id: string): Promise<void> {
  const s = useWorkspace.getState()
  if (id === s.workspaceId) {
    saveNow()
    const meta = s.workspaces.find((w) => w.id === id) ?? { id, name: s.name }
    useWorkspace.getState().closeWorkspace()
    useWorkspace.setState({ pendingWorkspace: meta, name: meta.name })
    lastTopology = ''
  }
  useWorkspace.getState().forgetProcesses(await api().workspace.unload(id))
}

// Andar já aterrissado: volta para o workspace de origem e tira o andar (terminais, worktrees e a
// branch juntada). Devolve o que não saiu.
export async function finishLanding(id: string, baseId: string): Promise<string[]> {
  const s = useWorkspace.getState()
  const target = s.workspaces.find((w) => w.id === baseId) ?? s.workspaces.find((w) => w.id !== id)
  if (!target) return []
  await switchWorkspace(target.id)
  const failures = await api().floor.finish(id)
  await refreshList()
  return failures
}

// Cria um andar (cópia do workspace atual em git worktrees) e abre ele.
export async function createFloor(name: string): Promise<FloorResult> {
  saveNow()
  const s = useWorkspace.getState()
  const result = await api().floor.create(s.workspaceId, s.toFile(), name)
  await refreshList()
  await switchWorkspace(result.meta.id)
  return result
}

// Corrida: a mesma tarefa para 2 a 4 agentes, cada um num andar só dele (já começam trabalhando)
export async function startRace(req: RaceRequest): Promise<WorkspaceMeta[]> {
  saveNow()
  const created = await api().floor.race(useWorkspace.getState().workspaceId, req)
  await refreshList()
  return created
}

// Escolheu o vencedor da corrida (aterrissou): os outros andares saem, com worktrees e branches
export async function discardRace(raceId: string, keepId: string): Promise<string[]> {
  const failures = await api().floor.discardRace(raceId, keepId)
  await refreshList()
  return failures
}

// Revisão cruzada: um agente de outro tipo revisa o trabalho do andar aberto, sem mudar nada
export async function startCrossReview(repos: FloorRepoStatus[]): Promise<string | null> {
  const s = useWorkspace.getState()
  if (!s.floor) return null
  const terminals = s.nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal' && n.data.kind !== 'shell')
  const count = new Map<string, number>()
  for (const t of terminals) count.set(t.data.kind, (count.get(t.data.kind) ?? 0) + 1)
  const main = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const check = await api().app.setupCheck()
  const order = AI_AGENTS
  const kind = order.find((k) => k !== main && check.installed[k]) ?? order.find((k) => check.installed[k])
  if (!kind) return null
  const parts = repos.flatMap((r) => {
    const base = r.base?.slice(0, 12)
    return base && !r.missing ? [t('agenttext.crossReview.repo', { path: r.path, base })] : []
  })
  if (!parts.length) return null
  const prompt = t('agenttext.crossReview.prompt', { branch: s.floor.branch, parts: parts.join('; ') })
  // O papel padrão pelo id (o nome pode estar traduzido); o nome continua valendo para papéis antigos
  const reviewer = s.roles.find((r) => r.id === 'revisor') ?? s.roles.find((r) => r.name.toLowerCase() === 'revisor')
  const id = s.addTerminal({ title: t('panels.reviewTitle', { agent: AGENT_LABELS[kind] }), kind, cwd: repos[0].path, roleId: reviewer?.id })
  setPendingPrompt(id, prompt)
  return id
}

// Papel padrão novo numa versão nova: aparece uma vez para quem já tinha papéis salvos.
// Se a pessoa apagar depois, não volta sozinho.
async function offerNewRole(id: string): Promise<void> {
  const key = `spacepart.papel-oferecido.${id}`
  try {
    if (localStorage.getItem(key)) return
    localStorage.setItem(key, '1')
  } catch {
    return
  }
  await ensureRole(id)
}

// Garante que um papel padrão existe (quem já tinha roles.json não recebe papéis novos sozinho).
export async function ensureRole(id: string): Promise<void> {
  const { roles, setRoles } = useWorkspace.getState()
  if (roles.some((r) => r.id === id)) return
  const role = (await api().roles.defaults()).find((r) => r.id === id)
  if (!role) return
  const next = [...roles, role]
  await api().roles.save(next)
  setRoles(next)
}
