import crypto from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  app,
  autoUpdater as electronAutoUpdater,
  BrowserWindow,
  clipboard,
  crashReporter,
  dialog,
  ipcMain,
  nativeImage,
  nativeTheme,
  systemPreferences,
  Notification,
  screen,
  powerSaveBlocker,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent
} from 'electron'
import {
  AGENT_LABELS,
  pendingGitDelivery,
  AI_AGENTS,
  IPC,
  type ActivityEntry,
  type AgentRequestResult,
  type AllowAll,
  type AgentKind,
  type AttentionItem,
  type BoardNodeData,
  type WorkspaceMeta,
  type RaceRequest,
  type SetupItemId,
  type BoardAction,
  type DeliveryAction,
  type TerminalNodeData,
  type TaskCheckout,
  type PhoneDeviceAction,
  type ExecutionIntegrationAction,
  type ExecutionRequest,
  type ExecutionControlAction,
  type ExecutionPlanningRequest,
  type GeneratorRun,
  type ImageSetupChoice,
  type Prefs,
  type PtyOpenRequest,
  type PtyStatusEvent,
  type Role,
  type Routine,
  type SavedTeam,
  type Topology,
  type WorkspaceFile
} from '@shared/ipc'
import { onLanguageChange, t } from '@shared/i18n'
import { buildTopology } from '@shared/project'
import { discardTaskCheckout, prepareTaskCheckouts, readDeliveryDiff } from './delivery-git'
import { getPrefs, getWindowState, initLanguage, setPrefs, setWindowState } from './app-settings'
import { BackgroundWindow } from './background-window'
import { attentionHasNotice } from '@shared/attention'
import { taskExecution } from '@shared/execution-plan'
import { boardAttention } from './boards'
import { AgentBus } from './bus'
import { AllowAllStore } from '../core/allow-all'
import { PermissionSwitcher } from '../core/permission-switch'
import { messageOf, ProjectEngine } from '../core/engine'
import { PtyHostClient } from '../core/pty-host-client'
import { AgentTrust } from './agent-trust'
import { cliScript, setupCli } from './cli-setup'
import { ComfyLauncher } from './comfy-launcher'
import { ComfySetup, takePendingChoice } from './comfy-setup'
import { fileInfo, listFolder, openFile, revealFile } from './files'
import { GeneratorManager, imagesFolder } from './generators'
import { openPartitura, readPartitura, savePartitura } from './partituras'
import { commitFloor, createFloor, discardFloor, finishFloor, landFloor, previewLanding, removeFloor } from './floors'
import { FloorTools } from './floor-tools'
import { installLogging, logDir, writeLog } from './log'
import { PortalManager } from './portals'
import { PtyManager, type SpawnContext } from './pty-manager'
import { openLicenses, reportProblem, setupCheck } from './support'
import { ActivityLog } from './activity-log'
import { agentUpdates } from './agent-updates'
import { cancelSetup, isSetupRunning, runSetup, runToolsSetup, takeToolsPending, type AgentTool } from './setup-runner'
import { listSkills } from './skills'
import { PhoneBridge } from './phone'
import { DEFAULT_ROLES, findRole, loadRoles, saveRoles } from './roles'
import { RoutineRunner } from './routines'
import { insideBrain, inspectSecondBrain, readNote, recentNotes } from './second-brain'
import { checkForUpdate, offerUpdate } from './updater'
import { windowPalette } from './window-theme'
import { loadTeams, removeTeam, saveTeam } from './teams-store'
import {
  backupsFolder,
  activityDir,
  cleanupTempFiles,
  createWorkspace,
  deleteWorkspace,
  emptyWorkspace,
  getCurrentWorkspace,
  latestWorkspace,
  listBackups,
  listWorkspaces,
  loadWorkspace,
  migrateFromCanvas,
  migration,
  migrationSeen,
  pauseWorkspaceTerminals,
  peekWorkspace,
  renameWorkspace,
  restoreBackup,
  saveBoardProgress,
  saveWorkspace,
  saveWorkspaceSync,
  setCurrentWorkspace,
  withUnloadedTerminals
} from './workspace-store'
import { isBeta, legacyData } from './beta'
import { readLimits, scanTokens } from './usage-report'
import { WorkService } from './work-service'
import type { WorkApi } from '@shared/work'
import { handleZoomKeys } from './zoom'

// Perfil alternativo: outra pasta de dados (workspaces, papéis, configurações). Usado nos
// testes para não mexer nos dados de quem está usando o app ao mesmo tempo.
if (process.env.SPACEPART_PROFILE_DIR) app.setPath('userData', process.env.SPACEPART_PROFILE_DIR)
else if (!isBeta) {
  const legacy = legacyData()
  if (legacy) app.setPath('userData', legacy)
}

// Abrir pelo atalho novamente mostra a janela que já está rodando na bandeja.
if (!app.requestSingleInstanceLock()) app.exit(0)

installLogging()
// Quedas nativas não passam pelo log: guarda um relatório só neste computador, em Crashpad, sem enviar
crashReporter.start({ uploadToServer: false })

let mainWindow: BrowserWindow | null = null
let shuttingDown = false
const creatingExecutions = new Set<string>()
const stoppedTerminals = new Map<string, Set<string>>()
const savedAttention = new Map<string, AttentionItem[]>()
let attention: AttentionItem[] = []
let attentionKey = ''
let attentionScheduled = false

// Conversas abertas numa janela própria. Só recebem o que uma conversa usa: avisos, sons e pedidos
// dos agentes são da janela principal
const talkWindows = new Set<BrowserWindow>()
const TALK_CHANNELS = new Set<string>([IPC.ptyOutput, IPC.ptyStatus, IPC.ptyExit, IPC.ptyRelaunched, IPC.ptyUsage, IPC.workEvent])

const send = (channel: string, ...args: unknown[]): void => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args)
  if (TALK_CHANNELS.has(channel)) for (const win of talkWindows) if (!win.isDestroyed()) win.webContents.send(channel, ...args)
}

const activity = new ActivityLog(activityDir)

const bus = new AgentBus({
  attentionChanged: scheduleAttention,
  deliveryFolder: (workspaceId, terminalId) => {
    const node = peekWorkspace(workspaceId)?.nodes.find((item) => item.id === terminalId && item.type === 'terminal')
    const data = node?.data as TerminalNodeData | undefined
    return data && (!data.host || data.host.type === 'local') ? data.cwd : undefined
  },
  guardResolved: (id) => send(IPC.guardResolved, id),
  activity: (a) => {
    const workspaceId = bus.projectOf(a.from) ?? bus.projectOf(a.to)
    if (!workspaceId) return
    const nameOf = (id: string): string => bus.nameOf(workspaceId, id) ?? '?'
    const entry: ActivityEntry = { ...a, id: crypto.randomUUID(), at: Date.now(), fromTitle: nameOf(a.from), toTitle: nameOf(a.to), summary: a.summary.replace(/\s+/g, ' ').trim().slice(0, 500) }
    activity.add(workspaceId, entry)
    send(IPC.busActivity, workspaceId, entry)
  },
  noteAppend: (n) => engine.appendNote(n),
  guardOff: (workspaceId) => allowAll.get(workspaceId) === 'total',
  boardUpdate: (u) => send(IPC.boardUpdate, u),
  persistBoard: (u) => {
    try {
      saveBoardProgress(u)
    } catch (err) {
      send(IPC.workspaceSaveFailed, { id: u.workspaceId, error: (err as Error).message })
      throw err
    }
  },
  // No projeto que está na tela, quem cria é a interface (ela tem a cópia viva do projeto); nos
  // outros, o motor cria direto no projeto
  bandRequest: async (r) => {
    if (engine.isOnScreen(r.workspaceId)) send(IPC.bandRequest, r)
    else await engine.createBand(r)
  },
  agentRequest: (r) => {
    if (engine.isOnScreen(r.workspaceId)) return send(IPC.agentRequest, r)
    engine.createAgent(r).then(
      (result) => bus.resolveAgentRequest(r.requestId, result),
      (err) => bus.resolveAgentRequest(r.requestId, { error: messageOf(err) })
    )
  },
  guardRequest: (r) => {
    send(IPC.guardRequest, r)
    // A pessoa pode estar em outra janela: avisa
    if (!mainWindow || mainWindow.isFocused()) return
    mainWindow.flashFrame(true)
    const { chime } = getPrefs()
    if (chime) send(IPC.chime, 'waiting')
    if (!Notification.isSupported()) return
    // Com o som do app ligado, a notificação fica muda (senão tocam dois sons)
    const n = new Notification({ title: t('main.notify.permissionTitle', { title: r.title }), body: t('main.notify.permissionBody', { reason: r.reason }), silent: chime })
    n.on('click', openAttention)
    n.show()
  }
})

// Projetos com "/all on" (agentes sem pedir permissão)
const agentTrust = new AgentTrust(join(app.getPath('userData'), 'pastas-de-confianca.json'), homedir(), process.env)
const allowAll = new AllowAllStore(join(app.getPath('userData'), 'liberados.json'))

// Liga os agentes e grava o que eles escrevem, com o projeto aberto na tela ou não
const engine = new ProjectEngine({
  read: latestWorkspace,
  write: (id, ws) =>
    saveWorkspace(id, withUnloadedTerminals(ws, stoppedTerminals.get(id))).catch((err) => {
      console.error('Falha ao salvar o workspace:', err)
      send(IPC.workspaceSaveFailed, { id, error: messageOf(err) })
      throw err
    }),
  topology: (id) => bus.topologyOf(id),
  register: (id, topology) => {
    savedAttention.delete(id)
    bus.setTopology(id, topology)
  },
  roles: loadRoles,
  spawn: (opts) => ptys.spawn(opts),
  kill: (id) => ptys.kill(id),
  allowAll: (id) => allowAll.get(id),
  noteWritten: (note) => send(IPC.noteAppend, note)
})

let ptys: PtyManager
// Trocar "/all" com os agentes ligados
const permissions = new PermissionSwitcher({
  running: (workspaceId) => ptys.launched(workspaceId),
  ownBypass: (workspaceId, id) => bus.topologyOf(workspaceId)?.terminals.find((terminal) => terminal.id === id)?.launch?.bypass === true,
  isFree: (id) => ptys.canDispatchTask(id),
  isWaiting: (id) => bus.reasonOf(id) === 'waiting',
  relaunch: async (workspaceId, id, resumes) => {
    ptys.kill(id)
    await engine.reopen(id, workspaceId, resumes ? t('agenttext.permission.resume') : undefined)
    send(IPC.ptyRelaunched, id)
  }
})
const work = new WorkService({
  dir: app.getPath('userData'), bus, engine,
  ptys: () => ptys,
  context: () => spawnContext,
  prefs: getPrefs,
  list: listWorkspaces,
  read: latestWorkspace,
  emit: (event) => send(IPC.workEvent, event),
  openWindow: openTalkWindow
})

// O PC não dorme enquanto alguém trabalha (só se a pessoa ligar)
let awake: number | undefined
function keepAwake(): void {
  const wanted = getPrefs().keepAwake === true && !shuttingDown && ptys.list().some((one) => one.state === 'working')
  if (wanted === (awake !== undefined)) return
  if (wanted) awake = powerSaveBlocker.start('prevent-app-suspension')
  else {
    powerSaveBlocker.stop(awake!)
    awake = undefined
  }
}

function openTalkWindow(workspaceId: string, id: string): void {
  const hash = `talk=${encodeURIComponent(workspaceId)}/${encodeURIComponent(id)}`
  for (const win of talkWindows) {
    if (!win.webContents.getURL().endsWith(`#${hash}`)) continue
    win.show()
    return win.focus()
  }
  const win = new BrowserWindow({
    width: 720, height: 820, minWidth: 380, minHeight: 320, show: false,
    backgroundColor: windowPalette(getPrefs()).light ? '#f4f4f2' : '#0a0a0b',
    icon: app.isPackaged ? undefined : join(__dirname, '../../build/icon.png'),
    titleBarStyle: 'hidden',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: true, contextIsolation: true }
  })
  talkWindows.add(win)
  handleZoomKeys(win.webContents)
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => talkWindows.delete(win))
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault()
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#${hash}`)
  else void win.loadFile(join(__dirname, '../renderer/index.html'), { hash })
}

// Os terminais rodam num processo à parte (compilado em out/main/pty-host.js)
const terminalHost = new PtyHostClient(join(__dirname, 'pty-host.js'))
// Agentes que estavam ligados quando esse processo caiu, com o projeto de cada um
const lostAgents = new Map<string, string>()
// Ambiente dos terminais (PATH e como achar os agentes), também usado pelos Primeiros passos
let spawnContext: SpawnContext
// Andares: teste do projeto depois de cada turno, o que mudou e conflitos entre andares
let floorTools: FloorTools
// Celular na rede local
let phone: PhoneBridge
const portals = new PortalManager()
const comfy = new ComfyLauncher(() => getPrefs())
const comfySetup = new ComfySetup(
  (p) => send(IPC.imageSetupProgress, p),
  () => getPrefs().comfyPath
)
const generators = new GeneratorManager(
  (e) => {
    send(IPC.generatorUpdate, e)
    if (e.state !== 'done' || !e.images?.length || engine.isOnScreen(e.workspaceId)) return
    engine.addImages(e.workspaceId, e.nodeId, e.images).catch((err) => console.error('Falha ao guardar as imagens na galeria:', err))
  },
  () => getPrefs().comfyUrl,
  () => comfy.ensure(),
  () => comfy.checkpoints()
)

const routines = new RoutineRunner({
  isRunning: (id) => ptys.has(id),
  isWorking: (id) => ptys.isWorking(id),
  submit: (id, text) => ptys.submit(id, text),
  changed: (list) => send(IPC.routinesChanged, list),
  fired: (event) => send(IPC.routineFired, event)
})

function showMainWindow(): void {
  if (shuttingDown) return
  if (!mainWindow) {
    if (ptys) createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

const background = new BackgroundWindow(() => mainWindow, showMainWindow, () => {
  const sessions = ptys?.list() ?? []
  const shells = sessions.filter((s) => s.kind === 'shell').length
  const otherWork = isSetupRunning() || comfySetup.running || generators.isBusy() || Boolean(floorTools?.hasRunningTests()) || bus.hasDeliveryTests() || creatingExecutions.size > 0
  return { agents: sessions.length - shells, shells, otherWork }
}, () => app.quit(), openAttention)

const LEAVE_MS = 220
background.leave = async () => {
  if (!mainWindow?.isVisible() || mainWindow.isMinimized() || getPrefs().animations === false || systemPreferences.getAnimationSettings().prefersReducedMotion) return
  send(IPC.windowLeaving)
  await new Promise((resolve) => setTimeout(resolve, LEAVE_MS))
}

// A pergunta de fechar aparece como diálogo do app. Se a interface não confirmar que mostrou em
// 3 s (travada ou carregando), volta para a caixa do Windows.
const pendingAsks = new Map<string, { shown: boolean; resolve: (choice: number | undefined) => void }>()
background.askInApp = (options) => new Promise((resolve) => {
  const win = mainWindow
  if (!win || win.isDestroyed() || win.webContents.isLoading() || win.webContents.isCrashed()) return resolve(undefined)
  const requestId = crypto.randomUUID()
  const entry = { shown: false, resolve }
  pendingAsks.set(requestId, entry)
  setTimeout(() => {
    if (pendingAsks.get(requestId) === entry && !entry.shown) {
      pendingAsks.delete(requestId)
      resolve(undefined)
    }
  }, 3000)
  send(IPC.windowAsk, { requestId, ...options })
})

function openAttention(): void {
  showMainWindow()
  send(IPC.attentionOpen)
}

function scheduleAttention(): void {
  if (shuttingDown || attentionScheduled) return
  attentionScheduled = true
  queueMicrotask(() => {
    attentionScheduled = false
    if (shuttingDown) return
    const items = [...bus.attentionItems(), ...Array.from(savedAttention.values()).flat()]
      .sort((a, b) => b.since - a.since)
    const key = JSON.stringify(items)
    if (key === attentionKey) return
    attentionKey = key
    attention = items
    background.setAttentionCount(items.filter(attentionHasNotice).length)
    send(IPC.attentionChanged, attention)
  })
}

function ensureAttentionWorkspace(workspaceId: string, workspace: WorkspaceFile): void {
  if (bus.topologyOf(workspaceId)) return
  bus.setTopology(workspaceId, buildTopology(workspace.nodes, workspace.edges, loadRoles()))
  savedAttention.delete(workspaceId)
}

function phoneReview(itemId: string, receiptId: string) {
  const item = attention.find((entry) => entry.id === itemId && entry.kind === 'review' && entry.deliveryId === receiptId)
  if (item?.taskId === undefined) throw new Error(t('main.error.deliveryChanged'))
  const workspace = peekWorkspace(item.workspaceId)
  const node = workspace?.nodes.find((candidate) => candidate.id === item.nodeId && candidate.type === 'board')
  const board = node?.data as BoardNodeData | undefined
  const task = board?.tasks.find((candidate) => candidate.id === item.taskId)
  const delivery = board && task && taskExecution(board, task)?.control?.state !== 'cancelled' ? pendingGitDelivery(task) : undefined
  if (!workspace || delivery?.id !== receiptId) throw new Error(t('main.error.deliveryReviewed'))
  return { item, workspace, delivery, taskId: item.taskId }
}

function beginShutdown(): void {
  if (shuttingDown) return
  shuttingDown = true
  routines.stop()
  permissions.stop()
  work.stop()
  bus.stop()
  phone?.stop()
  for (const { id, workspaceId } of ptys?.list() ?? []) {
    const group = stoppedTerminals.get(workspaceId) ?? new Set<string>()
    group.add(id)
    stoppedTerminals.set(workspaceId, group)
  }
  ptys?.shutdown()
  terminalHost.stop()
  floorTools?.stopAllTests()
  generators.stop()
  cancelSetup()
  comfySetup.cancel()
  comfy.stop()
  background.stop()
}

function saveStoppedTerminals(): void {
  for (const [id, terminals] of stoppedTerminals) {
    try {
      pauseWorkspaceTerminals(id, terminals)
    } catch (err) {
      console.error('Falha ao guardar os terminais encerrados de', id, err)
    }
  }
}

// O andar de um workspace, lido do arquivo salvo (a interface só diz qual workspace é)
function floorOf(id: string): NonNullable<WorkspaceFile['floor']> {
  const floor = peekWorkspace(id)?.floor
  if (!floor) throw new Error(t('main.error.notFloor'))
  return floor
}

// Aviso quando um agente para de trabalhar e o app não está em foco: pisca a barra de tarefas,
// toca o som do app (se ligado) e mostra a notificação do Windows (se ligada).
function notifyIdle(ev: PtyStatusEvent): void {
  if (!ev.notify || !mainWindow || mainWindow.isFocused()) return
  const { notifications, chime } = getPrefs()
  if (!notifications && !chime) return
  const title = bus.titleOf(ev.id) ?? t('main.notify.someAgent')
  mainWindow.flashFrame(true)
  if (chime) send(IPC.chime, ev.reason === 'waiting' ? 'waiting' : 'done')
  if (!notifications || !Notification.isSupported()) return
  const text =
    ev.reason === 'waiting'
      ? { title: t('main.notify.waitingTitle', { title }), body: t('main.notify.waitingBody') }
      : ev.reason === 'done'
        ? { title: t('main.notify.doneTitle', { title }), body: t('main.notify.doneBody') }
        : { title: t('main.notify.stoppedTitle', { title }), body: t('main.notify.stoppedBody') }
  const n = new Notification({ ...text, silent: chime })
  n.on('click', () => {
    if (ev.reason === 'waiting') {
      openAttention()
      return
    }
    mainWindow?.show()
    mainWindow?.focus()
    send(IPC.focusNode, ev.id)
  })
  n.show()
}

// Posição salva, se ainda couber numa tela (o monitor pode ter sido desconectado)
function restoredBounds(): { x?: number; y?: number; width: number; height: number; maximized: boolean } {
  const saved = getWindowState()
  if (!saved) return { width: 1500, height: 950, maximized: false }
  const visible =
    saved.x === undefined ||
    saved.y === undefined ||
    screen.getAllDisplays().some(({ workArea: a }) => {
      const [x, y] = [saved.x!, saved.y!]
      return x >= a.x - 50 && y >= a.y - 50 && x < a.x + a.width - 100 && y < a.y + a.height - 100
    })
  return visible ? saved : { width: saved.width, height: saved.height, maximized: saved.maximized }
}

// As partes desenhadas pelo Windows (bandeja, caixas de escolher pasta) seguem o tema do app
function syncNativeTheme(theme: Prefs['theme']): void {
  nativeTheme.themeSource = theme === 'papel' ? 'light' : theme === 'sistema' ? 'system' : 'dark'
}

// Identidade do app no Windows (barra de tarefas, notificações). O modo de desenvolvimento usa
// outra: com a mesma, o Windows passava a mostrar o ícone do electron.exe também no app instalado.
const APP_ID = !app.isPackaged ? 'com.codingparty.app.dev' : isBeta ? 'com.codingparty.beta' : 'com.spacepart.app'
const picture = (installed: string, source: string): string => app.isPackaged ? join(process.resourcesPath, installed) : join(__dirname, '../../build', source)

function createWindow(): void {
  const bounds = restoredBounds()
  syncNativeTheme(getPrefs().theme)
  mainWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 800,
    minHeight: 500,
    show: false,
    backgroundColor: windowPalette(getPrefs()).light ? '#f4f4f2' : '#0a0a0b',
    // Empacotado, a janela usa o ícone do .exe
    icon: app.isPackaged ? undefined : join(__dirname, '../../build/icon.png'),
    // Sem a barra do Windows: minimizar, maximizar e fechar são desenhados pela interface,
    // alinhados com os outros botões da barra de título (o titleBarOverlay ficava cortado)
    titleBarStyle: 'hidden',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      // Portals usam <webview>; ver o endurecimento em 'will-attach-webview'
      webviewTag: true
    }
  })

  handleZoomKeys(mainWindow.webContents)
  // A interface caiu ou recarregou: os terminais que ela desenhava não existem mais
  mainWindow.webContents.on('render-process-gone', () => ptys.detachAll())
  mainWindow.webContents.on('did-navigate', () => ptys.detachAll())

  // Portals: a página nunca ganha preload nem acesso ao Node, e fica numa sessão própria.
  mainWindow.webContents.on('will-attach-webview', (e, prefs, params) => {
    // Só páginas: sites, arquivos locais (a pessoa pode abrir um HTML seu) e a página em branco
    if (params.src && !/^(https?:|file:|about:blank)/i.test(params.src)) return e.preventDefault()
    delete prefs.preload
    prefs.nodeIntegration = false
    prefs.contextIsolation = true
    prefs.sandbox = true
    params.partition = 'persist:spacepart-portais'
  })
  const contents = mainWindow.webContents
  // A interface nunca sai do app: um link ou arquivo solto na janela navegaria para fora, e a
  // página nova herdaria o preload, com acesso aos terminais
  contents.on('will-navigate', (e, url) => {
    if (url !== contents.getURL()) e.preventDefault()
  })
  contents.on('did-attach-webview', (_e, guest) => {
    handleZoomKeys(guest, contents)
    // Links que abririam outra janela navegam dentro do próprio portal
    guest.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) guest.loadURL(url)
      return { action: 'deny' }
    })
  })

  // Aparece assim que há o que desenhar; o projeto termina de carregar já na tela
  mainWindow.once('ready-to-show', () => {
    if (shuttingDown || !mainWindow || mainWindow.isDestroyed()) return
    if (bounds.maximized) mainWindow.maximize()
    mainWindow.show()
    // Barras personalizadas (mods do Windhawk) copiam o ícone com o botão ainda entrando e o guardam
    // pela metade. Entregar outra imagem igual, com o botão já parado, faz a cópia sair inteira.
    const opened = mainWindow
    setTimeout(() => {
      if (!opened.isDestroyed()) opened.setIcon(picture('window.png', 'window.png'))
    }, 1500)
  })
  mainWindow.on('focus', () => mainWindow?.flashFrame(false))
  for (const event of ['maximize', 'unmaximize'] as const)
    mainWindow.on(event as 'maximize', () => mainWindow?.webContents.send(IPC.windowMaximized, mainWindow.isMaximized()))
  // Lembra tamanho e posição (sem maximizar) para a próxima vez. Salva ao mexer na janela,
  // não só ao fechar: se o app cair, a posição não se perde.
  let saveBoundsTimer: ReturnType<typeof setTimeout> | undefined
  const saveBounds = (): void => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) return
    setWindowState({ ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() })
  }
  const saveBoundsSoon = (): void => {
    clearTimeout(saveBoundsTimer)
    saveBoundsTimer = setTimeout(saveBounds, 500)
  }
  for (const event of ['resize', 'move', 'maximize', 'unmaximize'] as const) mainWindow.on(event as 'resize', saveBoundsSoon)
  mainWindow.once('show', saveBoundsSoon)
  mainWindow.on('close', (event) => {
    if (!shuttingDown) event.preventDefault()
    clearTimeout(saveBoundsTimer)
    try {
      saveBounds()
    } catch (err) {
      console.error('Falha ao salvar a posição da janela:', err)
    }
    if (!shuttingDown) void background.closeWindow()
  })
  // O Windows pode encerrar a sessão sem emitir before-quit e will-quit.
  mainWindow.on('session-end', () => {
    beginShutdown()
    saveStoppedTerminals()
  })

  // Links abrem no navegador do sistema, nunca dentro do app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) shell.openExternal(url)
    return { action: 'deny' }
  })

  if (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
    engine.setScreen('')
    ptys.detachAll()
  })
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

// Só a interface do app fala com o main: a janela principal, no quadro principal e na página do
// próprio app (os portals rodam em outro webContents e não têm preload, mas a conferência fica aqui)
function fromApp(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const ours = e.sender === mainWindow?.webContents || [...talkWindows].some((win) => win.webContents === e.sender)
  if (!ours || e.senderFrame !== e.sender.mainFrame) return false
  const url = e.senderFrame?.url ?? ''
  const dev = !app.isPackaged ? process.env['ELECTRON_RENDERER_URL'] : undefined
  return url.startsWith('file:') || Boolean(dev && url.startsWith(dev))
}

function refuse(channel: string, e: IpcMainEvent | IpcMainInvokeEvent): void {
  writeLog('ERRO', `Pedido recusado no canal ${channel}, de ${e.senderFrame?.url ?? 'origem desconhecida'}`)
}

function handleIpc(channel: string, listener: (e: IpcMainInvokeEvent, ...args: never[]) => unknown): void {
  ipcMain.handle(channel, (e, ...args) => {
    if (fromApp(e)) return listener(e, ...(args as never[]))
    refuse(channel, e)
    throw new Error('Pedido recusado.')
  })
}

function onIpc(channel: string, listener: (e: IpcMainEvent, ...args: never[]) => void): void {
  ipcMain.on(channel, (e, ...args) => {
    if (fromApp(e)) return listener(e, ...(args as never[]))
    refuse(channel, e)
    // Quem chama com sendSync fica parado até receber uma resposta
    e.returnValue = false
  })
}

function registerIpc(): void {
  // Área de transferência (copiar e colar nos terminais)
  handleIpc(IPC.clipboardRead, () => clipboard.readText())
  onIpc(IPC.clipboardWrite, (_e, text: string) => clipboard.writeText(text))

  // Preferências e log
  handleIpc(IPC.prefsGet, () => getPrefs())
  handleIpc(IPC.prefsSet, (_e, patch: Partial<Prefs>) => {
    if (patch.theme) syncNativeTheme(patch.theme)
    return setPrefs(patch)
  })
  onIpc(IPC.logError, (_e, message: string) => writeLog('ERRO', 'Interface:', message))
  onIpc(IPC.openLogs, () => shell.openPath(logDir()))
  // Só pastas que existem: openPath também abriria (executaria) arquivos
  onIpc(IPC.openFolder, (_e, path: string) => {
    if (typeof path === 'string' && existsSync(path) && statSync(path).isDirectory()) shell.openPath(path)
  })
  onIpc(IPC.appReady, () => console.log(`Pronto para usar em ${Math.round(process.uptime() * 1000)} ms`))
  // -1: a interface mostrou a pergunta; >= 0: botão escolhido
  onIpc(IPC.windowAskDone, (_e, requestId: string, choice: number) => {
    const entry = pendingAsks.get(requestId)
    if (!entry || typeof choice !== 'number') return
    if (choice < 0) {
      entry.shown = true
      return
    }
    pendingAsks.delete(requestId)
    entry.resolve(choice)
  })
  // Devolve se a janela ficou maximizada (o ícone do botão do meio muda)
  handleIpc(IPC.windowControl, (e, action: 'minimize' | 'maximize' | 'close' | 'state' | 'quit') => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return false
    if (action === 'quit') {
      void background.requestQuit()
      return false
    }
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    } else if (action === 'close') win.close()
    return win.isMaximized()
  })
  handleIpc(IPC.secondBrainCheck, (_e, dir: string) => inspectSecondBrain(dir))
  // Painel do segundo cérebro: só a pasta configurada nas Configurações
  handleIpc(IPC.brainRecent, () => recentNotes(getPrefs().secondBrainPath))
  handleIpc(IPC.brainRead, (_e, rel: string) => readNote(getPrefs().secondBrainPath, rel))
  onIpc(IPC.brainOpen, (_e, rel: string) => {
    const full = insideBrain(getPrefs().secondBrainPath, rel)
    if (full) shell.openExternal(`obsidian://open?path=${encodeURIComponent(full)}`)
  })

  // Terminais
  handleIpc(IPC.ptySpawn, (_e, request: PtyOpenRequest, topology?: Topology) => {
    if (topology) {
      if (!topology.terminals.some((terminal) => terminal.id === request.id)) {
        throw new Error(t('main.error.terminalNotOnCanvas'))
      }
      bus.setTopology(request.workspaceId, topology)
      savedAttention.delete(request.workspaceId)
    }
    // Já nasce com um pedido: guarda os arquivos antes. A foto anda junto da abertura, que demora mais
    if (request.prompt) {
      const launch = bus.topologyOf(request.workspaceId)?.terminals.find((one) => one.id === request.id)
      if (launch && launch.kind !== 'shell') void work.snapshot(request.id, launch.launch?.cwd, request.prompt)
    }
    // A janela já fica ligada ao agente enquanto ele abre: nada do que ele escrever se perde
    const opened = engine.open(request)
    if (request.view) ptys.attach(request.id, request.view.token, request.view.visible)
    return opened
  })
  onIpc(IPC.ptyDrawn, (_e, id: string, token: number, length: number) => ptys.drawn(id, token, length))
  onIpc(IPC.ptyVisible, (_e, id: string, token: number, visible: boolean) => ptys.setVisible(id, token, visible))
  onIpc(IPC.ptyDetach, (_e, id: string, token: number) => ptys.detach(id, token))
  // Religar depois de uma queda; devolve os que voltaram, para a janela se ligar a eles
  handleIpc(IPC.ptyReopenLost, async () => {
    const agents = [...lostAgents]
    lostAgents.clear()
    const reopened = await Promise.all(agents.map(async ([id, workspaceId]) => {
      try {
        await engine.reopen(id, workspaceId)
        return [id]
      } catch (err) {
        // Apagado enquanto isso, ou a pasta não existe mais
        console.error('Não religou o terminal', id, err)
        return []
      }
    }))
    return reopened.flat()
  })
  handleIpc(IPC.allowAllGet, (_e, workspaceId: string) => allowAll.state(workspaceId))
  handleIpc(IPC.allowAllSet, (_e, workspaceId: string, mode?: AllowAll) => {
    allowAll.set(workspaceId, mode)
    return permissions.apply(workspaceId, mode)
  })
  onIpc(IPC.ptyWrite, (_e, id: string, data: string) => ptys.userWrite(id, data))
  handleIpc(IPC.ptySubmit, (_e, id: string, text: string) => work.submit(id, text))
  handleIpc(IPC.workCall, (_e, name: keyof WorkApi, args: unknown[]) => {
    if (!Object.hasOwn(work.api, name)) throw new Error('?')
    return (work.api[name] as (...values: unknown[]) => unknown)(...args)
  })
  onIpc(IPC.ptyResize, (_e, id: string, cols: number, rows: number) => ptys.resize(id, cols, rows))
  onIpc(IPC.ptyKill, (_e, id: string) => {
    lostAgents.delete(id)
    ptys.kill(id)
  })

  // Workspaces
  handleIpc(IPC.workspaceList, () => listWorkspaces())
  handleIpc(IPC.workspaceCurrent, () => getCurrentWorkspace())
  handleIpc(IPC.workspaceCreate, (_e, name: string) => createWorkspace(name))
  handleIpc(IPC.workspaceRename, (_e, id: string, name: string) => renameWorkspace(id, name))
  handleIpc(IPC.workspaceDelete, async (_e, id: string, removeWorktrees: boolean) => {
    savedAttention.delete(id)
    ptys.killWorkspace(id)
    bus.forgetWorkspace(id)
    activity.forget(id)
    routines.forgetWorkspace(id)
    // Lê o andar antes de o arquivo ir para a Lixeira
    const saved = peekWorkspace(id)?.floor
    if (saved) floorTools.stopTests(saved)
    const floor = removeWorktrees ? saved : undefined
    await deleteWorkspace(id)
    allowAll.forget(id)
    return floor ? removeFloor(floor) : []
  })
  // Descarregar: encerra os processos do workspace para liberar memória. O projeto fica salvo e
  // eles voltam, continuando a conversa, quando o workspace é aberto de novo.
  handleIpc(IPC.workspaceUnload, (_e, id: string) => {
    if (engine.isOnScreen(id)) engine.setScreen('')
    for (const [terminalId, workspaceId] of lostAgents) if (workspaceId === id) lostAgents.delete(terminalId)
    return ptys.killWorkspace(id)
  })
  handleIpc(IPC.workspaceRunning, () => ptys.runningByWorkspace())
  handleIpc(IPC.workspacePeek, (_e, id: string) => peekWorkspace(id))
  handleIpc(IPC.workspaceLoad, (_e, id: string) => {
    setCurrentWorkspace(id)
    engine.setScreen(id)
    return loadWorkspace(id)
  })
  onIpc(IPC.workspaceSave, (_e, id: string, ws: WorkspaceFile) => {
    saveWorkspace(id, withUnloadedTerminals(engine.withRecentNotes(id, ws), stoppedTerminals.get(id))).catch((err) => {
      console.error('Falha ao salvar o workspace:', err)
      send(IPC.workspaceSaveFailed, { id, error: (err as Error).message })
    })
  })
  handleIpc(IPC.migrationGet, () => migration())
  onIpc(IPC.migrationSeen, () => migrationSeen())
  handleIpc(IPC.activityList, (_e, id: string) => activity.read(id))
  onIpc(IPC.activityAdd, (_e, id: string, entry: ActivityEntry) => activity.add(id, entry))
  handleIpc(IPC.workspaceBackups, (_e, id: string) => listBackups(id))
  handleIpc(IPC.workspaceRestore, (_e, id: string, name: string) => {
    const restored = restoreBackup(id, name)
    bus.forgetWorkspace(id)
    return restored
  })
  onIpc(IPC.workspaceBackupsFolder, (_e, id: string) => void shell.openPath(backupsFolder(id)))
  onIpc(IPC.workspaceSaveSync, (e, id: string, ws: WorkspaceFile) => {
    try {
      saveWorkspaceSync(id, withUnloadedTerminals(engine.withRecentNotes(id, ws), stoppedTerminals.get(id)))
    } catch (err) {
      console.error('Falha ao salvar o workspace ao fechar:', err)
    } finally {
      e.returnValue = true
    }
  })

  // Papéis
  handleIpc(IPC.rolesLoad, () => loadRoles())
  handleIpc(IPC.rolesSave, (_e, roles: Role[]) => saveRoles(roles))
  handleIpc(IPC.rolesDefaults, () => DEFAULT_ROLES)

  onIpc(IPC.topology, (_e, workspaceId: string, t: Topology) => {
    savedAttention.delete(workspaceId)
    bus.setTopology(workspaceId, t)
  })
  handleIpc(IPC.attentionList, () => attention)
  handleIpc(IPC.attentionSeen, (_e, workspaceId: string, boardId: string, taskId: number, at: number) => {
    const workspace = peekWorkspace(workspaceId)
    if (!workspace) return
    ensureAttentionWorkspace(workspaceId, workspace)
    bus.markCompletionSeen(workspaceId, boardId, taskId, at)
  })
  // Consumo de contexto dos agentes, para o painel de economia
  let lastUsage = ''
  setInterval(() => {
    if (!ptys) return
    const report = ptys.usageReport()
    const json = JSON.stringify(report)
    if (json === lastUsage) return
    lastUsage = json
    send(IPC.ptyUsage, report)
  }, 4000)
  handleIpc(IPC.partituraSave, (_e, content: string, name: string) => savePartitura(mainWindow, content, name))
  handleIpc(IPC.partituraOpen, () => openPartitura(mainWindow))
  handleIpc(IPC.partituraRead, (_e, path: string) => readPartitura(path))
  handleIpc(IPC.fileInfo, (_e, path: string) => fileInfo(path))
  handleIpc(IPC.fileList, (_e, path: string) => listFolder(path))
  onIpc(IPC.fileReveal, (_e, path: string) => revealFile(path))
  onIpc(IPC.fileOpen, (_e, path: string) => openFile(path))
  handleIpc(IPC.chatRead, (_e, id: string, kind: AgentKind, cwd: string, rev?: string) => ptys.chatOf(id, kind, String(cwd ?? ''), rev))
  handleIpc(IPC.ptyScreen, (_e, id: string, lines: number) => ptys.readScreen(id, Math.min(60, Number(lines) || 12)) ?? '')
  onIpc(IPC.guardAnswer, (_e, id: string, allow: boolean) => bus.answerGuard(id, allow === true))
  onIpc(IPC.boardAction, (_e, workspaceId: string, boardId: string, action: BoardAction) => {
    try {
      bus.applyBoardAction(workspaceId, boardId, action)
    } catch (err) {
      console.error('Falha ao salvar a tarefa:', err)
    }
  })

  handleIpc(IPC.executionCreate, async (_e, workspaceId: string, boardId: string, request: ExecutionRequest, ws: WorkspaceFile, topology: Topology) => {
    if (!peekWorkspace(workspaceId) || !ws.nodes.some((node) => node.id === boardId && node.type === 'board')) {
      throw new Error(t('main.error.executionUnavailable'))
    }
    const existing = bus.findExecution(workspaceId, request.id)
    if (existing) return existing
    if (creatingExecutions.has(workspaceId)) throw new Error(t('main.error.executionPreparing'))
    creatingExecutions.add(workspaceId)
    let checkouts = new Map<string, TaskCheckout>()
    let rollback: WorkspaceFile | undefined
    try {
      checkouts = await prepareTaskCheckouts(workspaceId, ws.nodes, request, (id) => ptys.has(id))
      const previous = peekWorkspace(workspaceId)
      if (!previous) throw new Error(t('main.error.executionClosed'))
      const nodes = ws.nodes.map((node) => {
        const checkout = checkouts.get(node.id)
        return checkout ? { ...node, data: { ...node.data, cwd: checkout.cwd, unloaded: true } } : node
      })
      // Um quadro recém-criado precisa existir no disco antes de receber seu primeiro cartão.
      saveWorkspaceSync(workspaceId, withUnloadedTerminals({ ...ws, nodes }, stoppedTerminals.get(workspaceId)))
      if (checkouts.size) rollback = previous
      savedAttention.delete(workspaceId)
      bus.setTopology(workspaceId, topology)
      return bus.createExecution(workspaceId, boardId, request, checkouts)
    } catch (error) {
      if (rollback) {
        try { saveWorkspaceSync(workspaceId, rollback) } catch (failure) { console.error(failure) }
      }
      for (const checkout of checkouts.values()) await discardTaskCheckout(checkout).catch(console.error)
      throw error
    } finally {
      creatingExecutions.delete(workspaceId)
    }
  })
  handleIpc(IPC.executionPlanRequest, (_e, workspaceId: string, request: ExecutionPlanningRequest, topology: Topology) => {
    if (!peekWorkspace(workspaceId)) throw new Error(t('main.error.planUnavailable'))
    bus.setTopology(workspaceId, topology)
    return bus.requestExecutionPlan(workspaceId, request)
  })
  handleIpc(IPC.executionPlanCancel, (_e, workspaceId: string, id: string) => bus.cancelExecutionPlan(workspaceId, id))
  handleIpc(IPC.executionControl, (_e, workspaceId: string, boardId: string, taskId: number, action: ExecutionControlAction) =>
    bus.executionControl(workspaceId, boardId, taskId, action)
  )
  handleIpc(IPC.executionIntegration, (_e, workspaceId: string, boardId: string, taskId: number, action: ExecutionIntegrationAction) =>
    bus.executionIntegration(workspaceId, boardId, taskId, action)
  )
  handleIpc(IPC.executionStart, (_e, workspaceId: string, boardId: string, executionId: string) => {
    bus.startExecution(workspaceId, boardId, executionId)
  })

  handleIpc(IPC.taskDelivery, (_e, workspaceId: string, boardId: string, taskId: number, action: DeliveryAction) =>
    bus.taskDelivery(workspaceId, boardId, taskId, action)
  )

  // Equipes salvas pela pessoa
  handleIpc(IPC.teamsList, () => loadTeams())
  handleIpc(IPC.teamsSave, (_e, team: SavedTeam) => saveTeam(team))
  handleIpc(IPC.teamsRemove, (_e, id: string) => removeTeam(id))

  handleIpc(IPC.floorCreate, async (_e, sourceId: string, ws: WorkspaceFile, name: string) => {
    const result = await createFloor(sourceId, ws, name)
    // A cópia isolada segue a permissão do projeto de onde saiu
    allowAll.set(result.meta.id, allowAll.get(sourceId))
    return result
  })
  handleIpc(IPC.floorStatus, () => {
    const floors = listWorkspaces().flatMap((meta) => {
      const floor = meta.floor ? peekWorkspace(meta.id)?.floor : undefined
      return floor ? [{ meta, floor }] : []
    })
    return floorTools.status(floors)
  })
  handleIpc(IPC.floorTrust, (_e, repo: string, command: string) => floorTools.trust(String(repo), String(command)))
  // Corrida: um andar por agente, só com ele, que já começa na tarefa
  handleIpc(IPC.floorRace, async (_e, sourceId: string, req: RaceRequest) => {
    const allowed: AgentKind[] = AI_AGENTS
    const kinds = (Array.isArray(req.kinds) ? req.kinds : []).filter((k) => allowed.includes(k)).slice(0, 4)
    const task = String(req.task ?? '').trim()
    if (kinds.length < 2) throw new Error(t('main.error.raceAgents'))
    if (!task) throw new Error(t('main.error.raceTask'))
    const race = { id: `corrida-${Date.now().toString(36)}`, task }
    const short = task.split(/\s+/).slice(0, 4).join(' ')
    const created: WorkspaceMeta[] = []
    for (const [i, kind] of kinds.entries()) {
      const ws = emptyWorkspace('Corrida')
      ws.nodes.push({
        id: `t-${crypto.randomUUID().slice(0, 8)}`,
        type: 'terminal',
        position: { x: 0, y: 0 },
        width: 900,
        height: 600,
        data: { title: `${AGENT_LABELS[kind]} ${i + 1}`, kind, cwd: String(req.cwd ?? '') }
      })
      const result = await createFloor(sourceId, ws, `${kind} ${short}`, race)
      created.push(result.meta)
      allowAll.set(result.meta.id, allowAll.get(sourceId))
      const node = peekWorkspace(result.meta.id)?.nodes[0]
      if (node) {
        await engine.open({ id: node.id, workspaceId: result.meta.id, cols: 110, rows: 34, fresh: true, prompt: task })
          .catch((err) => console.error('Um agente da corrida não abriu:', err))
      }
    }
    return created
  })
  // Depois de escolher o vencedor: os outros andares da corrida saem (worktrees e branches)
  handleIpc(IPC.floorDiscardRace, async (_e, raceId: string, keepId: string) => {
    const failures: string[] = []
    for (const meta of listWorkspaces()) {
      const floor = meta.floor && meta.id !== keepId ? peekWorkspace(meta.id)?.floor : undefined
      if (!floor || floor.race?.id !== raceId) continue
      ptys.killWorkspace(meta.id)
      bus.forgetWorkspace(meta.id)
      routines.forgetWorkspace(meta.id)
      floorTools.stopTests(floor)
      failures.push(...(await discardFloor(floor)))
      await deleteWorkspace(meta.id)
    }
    return failures
  })
  handleIpc(IPC.floorPreview, (_e, id: string) => previewLanding(floorOf(id)))
  handleIpc(IPC.floorCommit, (_e, id: string, message: string) => commitFloor(floorOf(id), String(message)))
  handleIpc(IPC.floorLand, (_e, id: string) => landFloor(floorOf(id)))
  handleIpc(IPC.floorFinish, async (_e, id: string) => {
    const floor = floorOf(id)
    ptys.killWorkspace(id)
    bus.forgetWorkspace(id)
    activity.forget(id)
    routines.forgetWorkspace(id)
    floorTools.stopTests(floor)
    const failures = await finishFloor(floor)
    await deleteWorkspace(id)
    return failures
  })

  // Painel de uso: limites do plano e tokens gastos, lidos do que os agentes guardam neste computador
  handleIpc(IPC.usageLimits, () => readLimits())
  handleIpc(IPC.usageScan, (_e, force: boolean) => scanTokens(cliScript('usage-scan.cjs'), force === true))

  // Rotinas: rodam aqui no main, para valerem em qualquer workspace aberto ou não
  handleIpc(IPC.routinesList, () => routines.all())
  handleIpc(IPC.routinesSave, (_e, routine: Routine) => routines.save(routine))
  handleIpc(IPC.routinesRemove, (_e, id: string) => routines.remove(id))
  onIpc(IPC.routinesRunNow, (_e, id: string) => routines.runNow(id))

  // Versão do app e atualizações (Configurações → Sobre)
  handleIpc(IPC.appInfo, () => ({
    version: app.getVersion(),
    portable: Boolean(process.env.PORTABLE_EXECUTABLE_DIR),
    dev: !app.isPackaged
  }))
  handleIpc(IPC.updateCheck, () => checkForUpdate())
  handleIpc(IPC.updateInstall, async () => offerUpdate(await checkForUpdate(), mainWindow, () => undefined))

  // Primeiros passos, relatório de problema e licenças
  handleIpc(IPC.setupCheck, () => setupCheck(spawnContext.findExecutable))
  onIpc(IPC.agentRequestDone, (_e, requestId: string, result: AgentRequestResult) => bus.resolveAgentRequest(requestId, result))
  // Instalar e atualizar agentes sem abrir um terminal (janela de instalação)
  handleIpc(IPC.toolsPending, () => takeToolsPending())
  // Só o que falta: com os dois instalados, nada roda
  handleIpc(IPC.setupTools, () => {
    const { installed } = setupCheck(spawnContext.findExecutable)
    const missing = (['node', 'git'] as AgentTool[]).filter((t) => !installed[t])
    if (!missing.length) return { nothing: true as const }
    return runToolsSetup(missing, spawnContext.env, (ev) => send(IPC.setupRunEvent, ev))
  })
  handleIpc(IPC.setupRun, (_e, id: SetupItemId, action: 'install' | 'update') =>
    runSetup(id, action === 'update' ? 'update' : 'install', spawnContext.env, (ev) => send(IPC.setupRunEvent, ev))
  )
  onIpc(IPC.setupCancel, () => cancelSetup())
  // Celular na rede local
  handleIpc(IPC.phoneStatus, () => phone.status())
  handleIpc(IPC.phoneSet, (_e, enabled: boolean) => phone.setEnabled(enabled === true))
  handleIpc(IPC.phoneDevice, (_e, action: PhoneDeviceAction) => phone.device(action))
  // Skills e comandos dos agentes, para o "/" do Composer
  handleIpc(IPC.skillsList, (_e, target: AgentKind, cwd: string) => listSkills(target, String(cwd ?? ''), AI_AGENTS))
  handleIpc(IPC.agentUpdates, (_e, force: boolean) => agentUpdates(spawnContext.findExecutable, force === true))
  handleIpc(IPC.reportProblem, async () => reportProblem(setupCheck(spawnContext.findExecutable), await comfy.status(undefined, false)))
  onIpc(IPC.openLicenses, () => openLicenses())

  // Instalação da geração de imagens (ComfyUI e modelos), escolhida no instalador ou no app
  handleIpc(IPC.imageSetupPending, () => takePendingChoice())
  onIpc(IPC.imageSetupStart, (_e, choice: ImageSetupChoice) => void comfySetup.run({ anime: choice?.anime === true, realista: choice?.realista === true }))
  onIpc(IPC.imageSetupCancel, () => comfySetup.cancel())

  // Geradores de imagem (ComfyUI)
  // Desligado e com uma instalação por perto: o CodingParty liga sozinho (status vem com starting)
  handleIpc(IPC.comfyStatus, (_e, start?: boolean) => comfy.status(undefined, start !== false))
  handleIpc(IPC.generatorRun, (_e, run: GeneratorRun) => generators.run(run))
  onIpc(IPC.generatorCancel, (_e, nodeId: string) => generators.cancel(nodeId))
  onIpc(IPC.generatorFolder, () => {
    const folder = imagesFolder()
    void mkdir(folder, { recursive: true }).then(() => shell.openPath(folder))
  })
  // Imagem reduzida para o nó (data URL); só arquivos de imagem
  handleIpc(IPC.generatorImage, (_e, path: string, maxWidth: number) => {
    if (typeof path !== 'string' || !IMAGE_EXTENSIONS.has(path.split('.').pop()?.toLowerCase() ?? '') || !existsSync(path)) return null
    const image = nativeImage.createFromPath(path)
    if (image.isEmpty()) return null
    const width = Math.max(32, Math.min(Number(maxWidth) || 512, 2048))
    return (image.getSize().width > width ? image.resize({ width, quality: 'good' }) : image).toDataURL()
  })

  onIpc(IPC.portalRegister,(_e, nodeId: string, wcId: number) => portals.register(nodeId, wcId))
  onIpc(IPC.portalUnregister, (_e, nodeId: string, wcId: number) => portals.unregister(nodeId, wcId))

  // Imagem colada no Prompt Composer: vira um arquivo que o agente pode abrir
  handleIpc(IPC.saveAttachment, async (_e, bytes: Uint8Array, ext: string) => {
    const safeExt = IMAGE_EXTENSIONS.has(ext) ? ext : 'png'
    const folder = join(app.getPath('userData'), 'anexos')
    await mkdir(folder, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const file = join(folder, `imagem-${stamp}-${crypto.randomBytes(2).toString('hex')}.${safeExt}`)
    await writeFile(file, Buffer.from(bytes))
    return file
  })

  handleIpc(IPC.folderChoose, (_e, folder: string) => agentTrust.choose(String(folder)))
  handleIpc(IPC.folderAnswer, (_e, folder: string, yes: boolean) => agentTrust.answer(String(folder), yes === true))
  handleIpc(IPC.pickFolder, async (_e, defaultPath?: string) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: t('main.pickFolder.title'),
      defaultPath,
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled ? null : result.filePaths[0]
  })
  handleIpc(IPC.makeFolder, async (_e, name: string) => {
    // Nome que o Windows aceita
    const clean = String(name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 80)
    if (!clean || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean)) return { error: t('main.makeFolder.badName') }
    const path = join(app.getPath('documents'), 'CodingParty', clean)
    if (existsSync(path)) return { error: t('main.makeFolder.exists', { path }) }
    try {
      await mkdir(path, { recursive: true })
      return { path }
    } catch (err) {
      return { error: messageOf(err) }
    }
  })
}

app.setAppUserModelId(APP_ID)

app.whenReady().then(async () => {
  initLanguage()
  try {
    const converted = migrateFromCanvas()
    if (converted) console.info(`Projetos convertidos do canvas: ${converted.projects.length}. Ilegíveis: ${converted.unreadable.join(', ') || 'nenhum'}`)
  } catch (err) {
    // Abrir assim mostraria o app vazio, como se os projetos tivessem sumido
    console.error('Falha ao converter os projetos:', err)
    dialog.showErrorBox('CodingParty', t('main.migration.failed', { error: messageOf(err) }))
    return app.exit(1)
  }
  await Promise.all([bus.start(), work.link.start()])
  cleanupTempFiles()
  for (const { id } of listWorkspaces()) {
    const ws = peekWorkspace(id)
    const items = ws?.nodes.flatMap((node) => node.type === 'board' ? boardAttention(id, node.id, node.data as BoardNodeData) : [])
    if (items?.length) savedAttention.set(id, items)
  }
  scheduleAttention()
  spawnContext = setupCli(bus, findRole, getPrefs, agentTrust, work.forkOf, work.link.urlFor, work.connections)
  floorTools = new FloorTools(join(app.getPath('userData'), 'testes-aprovados.json'))
  phone = new PhoneBridge(join(app.getPath('userData'), 'celular.json'), {
    agents: () => {
      const names = new Map(listWorkspaces().map((w) => [w.id, w.name]))
      return ptys
        .list()
        .filter((s) => s.kind !== 'shell')
        .map((s) => ({
          id: s.id,
          title: bus.titleOf(s.id) ?? AGENT_LABELS[s.kind],
          kind: s.kind,
          workspace: names.get(s.workspaceId) ?? t('common.workspace'),
          state: s.state,
          reason: bus.reasonOf(s.id)
        }))
    },
    items: () => {
      const names = new Map(listWorkspaces().map((ws) => [ws.id, ws.name]))
      return attention.map((item) => ({ ...item, project: names.get(item.workspaceId) ?? item.workspaceId }))
    },
    screen: (id, lines) => ptys.readScreen(id, lines),
    send: (id, text) => ptys.submitAgent(id, text, () => bus.reasonOf(id) !== 'waiting'),
    interrupt: (id) => ptys.write(id, '\x03'),
    asks: () => work.link.asks(),
    answer: (id, answer) => work.link.answer(id, answer),
    review: async (id, receipt) => {
      const { delivery } = phoneReview(id, receipt)
      return { diff: await readDeliveryDiff(delivery), test: delivery.test?.state, requiresTest: Boolean(delivery.testCommand) }
    },
    approve: async (id, receipt, device) => {
      const { item, workspace, taskId } = phoneReview(id, receipt)
      ensureAttentionWorkspace(item.workspaceId, workspace)
      await bus.taskDelivery(item.workspaceId, item.nodeId, taskId, { type: 'review', decision: 'approved', deliveryId: receipt }, 'Celular · ' + device)
    }
  })
  ptys = new PtyManager(spawnContext, {
    output: (items) => send(IPC.ptyOutput, items),
    exit: (id, exitCode) => {
      work.onExit(id)
      send(IPC.ptyExit, { id, exitCode })
    },
    lost: (id, workspaceId) => {
      lostAgents.set(id, workspaceId)
      send(IPC.ptyLost, lostAgents.size)
    },
    stopped: (id) => bus.onTerminalStopped(id),
    status: (ev) => {
      if (shuttingDown) return
      send(IPC.ptyStatus, ev)
      bus.onStatus(ev)
      // Um agente de um andar terminou o turno: roda o teste do projeto (se aprovado)
      if (ev.state === 'idle' && (ev.reason === 'done' || (ev.notify && !ev.reason))) {
        const info = ptys.infoOf(ev.id)
        const floor = info ? peekWorkspace(info.workspaceId)?.floor : undefined
        if (info && floor) floorTools.runTestFor(floor, info.cwd)
      }
      notifyIdle(ev)
      work.onStatus(ev.id, ev.state, ev.reason)
      keepAwake()
      routines.onStatus(ev.id, ev.state)
    }
  }, terminalHost.spawn)
  terminalHost.start()
  ptys.watchSignals()
  void phone.start()
  bus.attach(ptys, portals, generators)
  routines.start()
  registerIpc()
  background.start(picture('tray.ico', 'icon.ico'))
  // Trocar o idioma nas Configurações refaz o menu da bandeja na hora
  onLanguageChange(() => background.updateMenu())
  createWindow()

  app.on('activate', showMainWindow)
})

app.on('second-instance', () => {
  if (mainWindow) showMainWindow()
})
electronAutoUpdater.on('before-quit-for-update', beginShutdown)
app.on('before-quit', beginShutdown)
app.on('will-quit', saveStoppedTerminals)
app.on('window-all-closed', () => {
  if (!shuttingDown && ptys && !background.canHide) app.quit()
})
