import crypto from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { release } from 'node:os'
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
  Notification,
  screen,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent
} from 'electron'
import {
  AGENT_LABELS,
  pendingGitDelivery,
  AI_AGENTS,
  IPC,
  type AgentRequestResult,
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
  type PtySpawnOptions,
  type PtyStatusEvent,
  type Role,
  type Routine,
  type SavedTeam,
  type Topology,
  type WorkspaceFile
} from '@shared/ipc'
import { onLanguageChange, t } from '@shared/i18n'
import { discardTaskCheckout, prepareTaskCheckouts, readDeliveryDiff } from './delivery-git'
import { getPrefs, getWindowState, initLanguage, setPrefs, setWindowState } from './app-settings'
import { BackgroundWindow } from './background-window'
import { attentionHasNotice } from '@shared/attention'
import { taskExecution } from '@shared/execution-plan'
import { boardAttention } from './boards'
import { AgentBus } from './bus'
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
import { agentUpdates } from './agent-updates'
import { cancelSetup, isSetupRunning, runSetup, runToolsSetup, takeToolsPending, type AgentTool } from './setup-runner'
import { listSkills } from './skills'
import { PhoneBridge } from './phone'
import { DEFAULT_ROLES, findRole, loadRoles, saveRoles } from './roles'
import { RoutineRunner } from './routines'
import { insideBrain, inspectSecondBrain, readNote, recentNotes } from './second-brain'
import { Splash } from './splash'
import { checkForUpdate, offerUpdate } from './updater'
import { loadTeams, removeTeam, saveTeam } from './teams-store'
import {
  backupsFolder,
  cleanupTempFiles,
  createWorkspace,
  deleteWorkspace,
  emptyWorkspace,
  getCurrentWorkspace,
  listBackups,
  listWorkspaces,
  loadWorkspace,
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
import { readLimits, scanTokens } from './usage-report'
import { handleZoomKeys } from './zoom'

// Perfil alternativo: outra pasta de dados (workspaces, papéis, configurações). Usado nos
// testes para não mexer nos dados de quem está usando o app ao mesmo tempo.
if (process.env.SPACEPART_PROFILE_DIR) app.setPath('userData', process.env.SPACEPART_PROFILE_DIR)
// O app se chamava SpacePart: quem já usava continua com os dados na pasta antiga
// (%APPDATA%\SpacePart: workspaces, papéis, equipes, configurações e cópias de segurança)
else {
  const legacy = join(app.getPath('appData'), 'SpacePart')
  if (existsSync(legacy) && !existsSync(join(app.getPath('appData'), app.getName()))) app.setPath('userData', legacy)
}

// Abrir pelo atalho novamente mostra a janela que já está rodando na bandeja.
if (!app.requestSingleInstanceLock()) app.exit(0)

installLogging()
// Quedas nativas não passam pelo log: guarda um relatório só neste computador, em Crashpad, sem enviar
crashReporter.start({ uploadToServer: false })

let mainWindow: BrowserWindow | null = null
let splash: Splash | null = null
let shuttingDown = false
const creatingExecutions = new Set<string>()
const stoppedTerminals = new Map<string, Set<string>>()
const savedAttention = new Map<string, AttentionItem[]>()
let attention: AttentionItem[] = []
let attentionKey = ''
let attentionScheduled = false
// Mostra a janela principal (definida em createWindow)
let revealMain: (() => void) | null = null

const send = (channel: string, ...args: unknown[]): void => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args)
}

const bus = new AgentBus({
  attentionChanged: scheduleAttention,
  deliveryFolder: (workspaceId, terminalId) => {
    const node = peekWorkspace(workspaceId)?.nodes.find((item) => item.id === terminalId && item.type === 'terminal')
    const data = node?.data as TerminalNodeData | undefined
    return data && (!data.host || data.host.type === 'local') ? data.cwd : undefined
  },
  guardResolved: (id) => send(IPC.guardResolved, id),
  activity: (a) => send(IPC.busActivity, a),
  noteAppend: (n) => send(IPC.noteAppend, n),
  boardUpdate: (u) => send(IPC.boardUpdate, u),
  persistBoard: (u) => {
    try {
      saveBoardProgress(u)
    } catch (err) {
      send(IPC.workspaceSaveFailed, { id: u.workspaceId, error: (err as Error).message })
      throw err
    }
  },
  bandRequest: (r) => send(IPC.bandRequest, r),
  agentRequest: (r) => {
    if (mainWindow && !mainWindow.isDestroyed()) send(IPC.agentRequest, r)
    else bus.resolveAgentRequest(r.requestId, { error: t('agentsetup.windowClosed') })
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

let ptys: PtyManager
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
  (e) => send(IPC.generatorUpdate, e),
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
  if (bus.hasWorkspace(workspaceId)) return
  const terminals = workspace.nodes.flatMap((node) => {
    if (node.type !== 'terminal') return []
    const data = node.data as TerminalNodeData
    return [{ id: node.id, title: data.title, kind: data.kind, roleId: data.roleId, delegatedBy: data.delegatedBy,
      remote: data.host?.type === 'local' ? undefined : data.host?.type }]
  })
  const boards = workspace.nodes.flatMap((node) => node.type === 'board'
    ? [{ id: node.id, ...node.data as BoardNodeData }] : [])
  bus.setTopology(workspaceId, { terminals, boards, notes: [], portals: [], edges: [] })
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
  bus.stop()
  phone?.stop()
  for (const { id, workspaceId } of ptys?.list() ?? []) {
    const group = stoppedTerminals.get(workspaceId) ?? new Set<string>()
    group.add(id)
    stoppedTerminals.set(workspaceId, group)
  }
  ptys?.shutdown()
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

// Windows 11 22H2 ou mais novo: a janela usa o material Mica (a barra lateral deixa ver um tom
// do papel de parede, como nos apps do próprio Windows). No 10, fundo sólido.
const MICA = process.platform === 'win32' && Number(release().split('.')[2] ?? 0) >= 22621 && !process.env.SPACEPART_NO_MICA

// O Mica segue o tema claro/escuro do Windows; aqui ele segue o tema do app
function syncNativeTheme(theme: Prefs['theme']): void {
  nativeTheme.themeSource = theme === 'claro' ? 'light' : theme === 'sistema' ? 'system' : 'dark'
}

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
    backgroundColor: MICA ? '#00000000' : '#000000',
    ...(MICA ? { backgroundMaterial: 'mica' as const } : {}),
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

  // A janela principal aparece quando a interface avisa que o workspace carregou (app:ready),
  // trocando de lugar com a tela de carregamento. Se o aviso não vier, aparece mesmo assim.
  let shown = false
  revealMain = (): void => {
    if (shown || shuttingDown || !mainWindow || mainWindow.isDestroyed()) return
    shown = true
    const reveal = (): void => {
      if (bounds.maximized) mainWindow?.maximize()
      mainWindow?.show()
    }
    const current = splash
    splash = null
    if (current) current.close(reveal)
    else reveal()
  }
  mainWindow.once('ready-to-show', () => {
    splash?.status(t('main.splash.loadingWorkspace'))
    setTimeout(() => revealMain?.(), 10_000)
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
  })
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

// Só a interface do app fala com o main: a janela principal, no quadro principal e na página do
// próprio app (os portals rodam em outro webContents e não têm preload, mas a conferência fica aqui)
function fromApp(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  if (!mainWindow || e.sender !== mainWindow.webContents || e.senderFrame !== e.sender.mainFrame) return false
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
  onIpc(IPC.appReady, () => revealMain?.())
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
  handleIpc(IPC.ptySpawn, (_e, opts: PtySpawnOptions, topology?: Topology) => {
    if (topology) {
      if (!topology.terminals.some((terminal) => terminal.id === opts.id && terminal.kind === opts.kind)) {
        throw new Error(t('main.error.terminalNotOnCanvas'))
      }
      bus.setTopology(opts.workspaceId, topology)
      savedAttention.delete(opts.workspaceId)
    }
    if (!bus.terminalInWorkspace(opts.workspaceId, opts.id)) throw new Error(t('main.error.terminalNotRegistered'))
    return ptys.spawn(opts)
  })
  onIpc(IPC.ptyWrite, (_e, id: string, data: string) => ptys.userWrite(id, data))
  handleIpc(IPC.ptySubmit, (_e, id: string, text: string) => ptys.submit(id, text))
  onIpc(IPC.ptyResize, (_e, id: string, cols: number, rows: number) => ptys.resize(id, cols, rows))
  onIpc(IPC.ptyKill, (_e, id: string) => ptys.kill(id))

  // Workspaces
  handleIpc(IPC.workspaceList, () => listWorkspaces())
  handleIpc(IPC.workspaceCurrent, () => getCurrentWorkspace())
  handleIpc(IPC.workspaceCreate, (_e, name: string) => createWorkspace(name))
  handleIpc(IPC.workspaceRename, (_e, id: string, name: string) => renameWorkspace(id, name))
  handleIpc(IPC.workspaceDelete, async (_e, id: string, removeWorktrees: boolean) => {
    savedAttention.delete(id)
    ptys.killWorkspace(id)
    bus.forgetWorkspace(id)
    routines.forgetWorkspace(id)
    // Lê o andar antes de o arquivo ir para a Lixeira
    const saved = peekWorkspace(id)?.floor
    if (saved) floorTools.stopTests(saved)
    const floor = removeWorktrees ? saved : undefined
    await deleteWorkspace(id)
    return floor ? removeFloor(floor) : []
  })
  // Descarregar: encerra os processos do workspace para liberar memória. O canvas fica salvo e
  // eles voltam, continuando a conversa, quando o workspace é aberto de novo.
  handleIpc(IPC.workspaceUnload, (_e, id: string) => ptys.killWorkspace(id))
  handleIpc(IPC.workspaceRunning, () => ptys.runningByWorkspace())
  handleIpc(IPC.workspacePeek, (_e, id: string) => peekWorkspace(id))
  handleIpc(IPC.workspaceLoad, (_e, id: string) => {
    setCurrentWorkspace(id)
    return loadWorkspace(id)
  })
  onIpc(IPC.workspaceSave, (_e, id: string, ws: WorkspaceFile) => {
    saveWorkspace(id, withUnloadedTerminals(ws, stoppedTerminals.get(id))).catch((err) => {
      console.error('Falha ao salvar o workspace:', err)
      send(IPC.workspaceSaveFailed, { id, error: (err as Error).message })
    })
  })
  handleIpc(IPC.workspaceBackups, (_e, id: string) => listBackups(id))
  handleIpc(IPC.workspaceRestore, (_e, id: string, name: string) => {
    const restored = restoreBackup(id, name)
    bus.forgetWorkspace(id)
    return restored
  })
  onIpc(IPC.workspaceBackupsFolder, (_e, id: string) => void shell.openPath(backupsFolder(id)))
  onIpc(IPC.workspaceSaveSync, (e, id: string, ws: WorkspaceFile) => {
    try {
      saveWorkspaceSync(id, withUnloadedTerminals(ws, stoppedTerminals.get(id)))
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
  handleIpc(IPC.chatRead, (_e, id: string, cwd: string) => ptys?.chatOf(id, String(cwd ?? '')) ?? [])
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

  handleIpc(IPC.floorCreate, (_e, sourceId: string, ws: WorkspaceFile, name: string) =>
    createFloor(sourceId, ws, name)
  )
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
      const node = peekWorkspace(result.meta.id)?.nodes[0]
      const data = node?.data as { kind: AgentKind; cwd: string } | undefined
      if (node && data) ptys.spawn({ id: node.id, workspaceId: result.meta.id, kind, cwd: data.cwd, cols: 110, rows: 34, prompt: task })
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
    dev: !app.isPackaged,
    mica: MICA
  }))
  handleIpc(IPC.updateCheck, () => checkForUpdate())
  handleIpc(IPC.updateInstall, async () => offerUpdate(await checkForUpdate(), mainWindow, () => undefined))

  // Primeiros passos, relatório de problema e licenças
  handleIpc(IPC.setupCheck, () => setupCheck(spawnContext.findExecutable))
  onIpc(IPC.agentRequestDone, (_e, requestId: string, result: AgentRequestResult) => bus.resolveAgentRequest(requestId, result))
  // Instalar e atualizar agentes fora do canvas (janela de instalação)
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

  handleIpc(IPC.pickFolder, async (_e, defaultPath?: string) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: t('main.pickFolder.title'),
      defaultPath,
      properties: ['openDirectory', 'createDirectory']
    })
    return result.canceled ? null : result.filePaths[0]
  })
}

// Identidade do app no Windows (barra de tarefas, notificações). O modo de desenvolvimento usa
// outra: com a mesma, o Windows passava a mostrar o ícone do electron.exe também no app instalado.
app.setAppUserModelId(app.isPackaged ? 'com.spacepart.app' : 'com.spacepart.app.dev')

app.whenReady().then(async () => {
  initLanguage()
  splash = new Splash()
  // Versão nova antes de abrir: se a pessoa quiser atualizar, o app fecha e reabre já atualizado
  splash.status(t('main.splash.checkingUpdates'))
  if (await offerUpdate(await checkForUpdate(), splash.window, (text) => splash?.status(text))) return
  await bus.start()
  cleanupTempFiles()
  for (const { id } of listWorkspaces()) {
    const ws = peekWorkspace(id)
    const items = ws?.nodes.flatMap((node) => node.type === 'board' ? boardAttention(id, node.id, node.data as BoardNodeData) : [])
    if (items?.length) savedAttention.set(id, items)
  }
  scheduleAttention()
  splash.status(t('main.splash.preparingTerminals'))
  spawnContext = setupCli(bus, findRole, getPrefs)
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
    data: (id, data, offset) => send(IPC.ptyData, id, data, offset),
    exit: (id, exitCode) => send(IPC.ptyExit, { id, exitCode }),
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
      routines.onStatus(ev.id, ev.state)
    }
  })
  ptys.watchSignals()
  void phone.start()
  bus.attach(ptys, portals, generators)
  routines.start()
  registerIpc()
  background.start(app.isPackaged ? join(process.resourcesPath, 'tray.ico') : join(__dirname, '../../build/icon.ico'))
  // Trocar o idioma nas Configurações refaz o menu da bandeja na hora
  onLanguageChange(() => background.updateMenu())
  splash.status(t('main.splash.openingWindow'))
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
