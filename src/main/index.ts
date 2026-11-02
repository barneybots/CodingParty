import crypto from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { release } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, nativeTheme, Notification, screen, shell } from 'electron'
import {
  IPC,
  type BoardAction,
  type GeneratorRun,
  type ImageSetupChoice,
  type Prefs,
  type PtySpawnOptions,
  type PtyStatusEvent,
  type Role,
  type SavedTeam,
  type Topology,
  type WorkspaceFile
} from '@shared/ipc'
import { getPrefs, getWindowState, setPrefs, setWindowState } from './app-settings'
import { AgentBus } from './bus'
import { setupCli } from './cli-setup'
import { ComfyLauncher } from './comfy-launcher'
import { ComfySetup, takePendingChoice } from './comfy-setup'
import { fileInfo, openFile, revealFile } from './files'
import { GeneratorManager, imagesFolder } from './generators'
import { openPartitura, readPartitura, savePartitura } from './partituras'
import { createFloor, removeFloor } from './floors'
import { installLogging, logDir, writeLog } from './log'
import { PortalManager } from './portals'
import { PtyManager, type SpawnContext } from './pty-manager'
import { openLicenses, reportProblem, setupCheck } from './support'
import { DEFAULT_ROLES, findRole, loadRoles, saveRoles } from './roles'
import { insideBrain, inspectSecondBrain, readNote, recentNotes } from './second-brain'
import { Splash } from './splash'
import { checkForUpdate, offerUpdate } from './updater'
import { loadTeams, removeTeam, saveTeam } from './teams-store'
import {
  backupsFolder,
  cleanupTempFiles,
  createWorkspace,
  deleteWorkspace,
  getCurrentWorkspace,
  listBackups,
  listWorkspaces,
  loadWorkspace,
  peekWorkspace,
  renameWorkspace,
  restoreBackup,
  saveWorkspace,
  saveWorkspaceSync,
  setCurrentWorkspace
} from './workspace-store'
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

installLogging()

let mainWindow: BrowserWindow | null = null
let splash: Splash | null = null
// Mostra a janela principal (definida em createWindow)
let revealMain: (() => void) | null = null

const send = (channel: string, ...args: unknown[]): void => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args)
}

const bus = new AgentBus({
  activity: (a) => send(IPC.busActivity, a),
  noteAppend: (n) => send(IPC.noteAppend, n),
  boardUpdate: (u) => send(IPC.boardUpdate, u),
  bandRequest: (r) => send(IPC.bandRequest, r),
  guardRequest: (r) => {
    send(IPC.guardRequest, r)
    // A pessoa pode estar em outra janela: avisa
    if (!mainWindow || mainWindow.isFocused()) return
    mainWindow.flashFrame(true)
    if (!Notification.isSupported()) return
    const n = new Notification({ title: `${r.title} pede permissão`, body: `${r.reason}. Clique para responder.`, silent: false })
    n.on('click', () => {
      mainWindow?.show()
      mainWindow?.focus()
    })
    n.show()
  }
})

let ptys: PtyManager
// Ambiente dos terminais (PATH e como achar os agentes), também usado pelos Primeiros passos
let spawnContext: SpawnContext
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

// Aviso do Windows quando um agente para de trabalhar e o app não está em foco.
function notifyIdle(ev: PtyStatusEvent): void {
  if (!ev.notify || !mainWindow || mainWindow.isFocused() || !getPrefs().notifications) return
  const title = bus.titleOf(ev.id) ?? 'Um agente'
  mainWindow.flashFrame(true)
  if (!Notification.isSupported()) return
  const n = new Notification({
    title: `${title} parou`,
    body: 'Terminou ou está esperando você. Clique para ver.',
    silent: false
  })
  n.on('click', () => {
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
  mainWindow.webContents.on('will-attach-webview', (_e, prefs, params) => {
    delete prefs.preload
    prefs.nodeIntegration = false
    prefs.contextIsolation = true
    prefs.sandbox = true
    params.partition = 'persist:spacepart-portais'
  })
  const contents = mainWindow.webContents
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
    if (shown || !mainWindow || mainWindow.isDestroyed()) return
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
    splash?.status('Carregando seu workspace…')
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
  mainWindow.on('close', () => {
    clearTimeout(saveBoundsTimer)
    saveBounds()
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
    ptys.killAll()
    mainWindow = null
  })
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])

function registerIpc(): void {
  // Área de transferência (copiar e colar nos terminais)
  ipcMain.handle(IPC.clipboardRead, () => clipboard.readText())
  ipcMain.on(IPC.clipboardWrite, (_e, text: string) => clipboard.writeText(text))

  // Preferências e log
  ipcMain.handle(IPC.prefsGet, () => getPrefs())
  ipcMain.handle(IPC.prefsSet, (_e, patch: Partial<Prefs>) => {
    if (patch.theme) syncNativeTheme(patch.theme)
    return setPrefs(patch)
  })
  ipcMain.on(IPC.logError, (_e, message: string) => writeLog('ERRO', 'Interface:', message))
  ipcMain.on(IPC.openLogs, () => shell.openPath(logDir()))
  // Só pastas que existem: openPath também abriria (executaria) arquivos
  ipcMain.on(IPC.openFolder, (_e, path: string) => {
    if (typeof path === 'string' && existsSync(path) && statSync(path).isDirectory()) shell.openPath(path)
  })
  ipcMain.on(IPC.appReady, () => revealMain?.())
  // Devolve se a janela ficou maximizada (o ícone do botão do meio muda)
  ipcMain.handle(IPC.windowControl, (e, action: 'minimize' | 'maximize' | 'close' | 'state') => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return false
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    } else if (action === 'close') win.close()
    return win.isMaximized()
  })
  ipcMain.handle(IPC.secondBrainCheck, (_e, dir: string) => inspectSecondBrain(dir))
  // Painel do segundo cérebro: só a pasta configurada nas Configurações
  ipcMain.handle(IPC.brainRecent, () => recentNotes(getPrefs().secondBrainPath))
  ipcMain.handle(IPC.brainRead, (_e, rel: string) => readNote(getPrefs().secondBrainPath, rel))
  ipcMain.on(IPC.brainOpen, (_e, rel: string) => {
    const full = insideBrain(getPrefs().secondBrainPath, rel)
    if (full) shell.openExternal(`obsidian://open?path=${encodeURIComponent(full)}`)
  })

  // Terminais
  ipcMain.handle(IPC.ptySpawn, (_e, opts: PtySpawnOptions) => ptys.spawn(opts))
  ipcMain.on(IPC.ptyWrite, (_e, id: string, data: string) => ptys.write(id, data))
  ipcMain.handle(IPC.ptySubmit, (_e, id: string, text: string) => ptys.submit(id, text))
  ipcMain.on(IPC.ptyResize, (_e, id: string, cols: number, rows: number) => ptys.resize(id, cols, rows))
  ipcMain.on(IPC.ptyKill, (_e, id: string) => ptys.kill(id))

  // Workspaces
  ipcMain.handle(IPC.workspaceList, () => listWorkspaces())
  ipcMain.handle(IPC.workspaceCurrent, () => getCurrentWorkspace())
  ipcMain.handle(IPC.workspaceCreate, (_e, name: string) => createWorkspace(name))
  ipcMain.handle(IPC.workspaceRename, (_e, id: string, name: string) => renameWorkspace(id, name))
  ipcMain.handle(IPC.workspaceDelete, async (_e, id: string, removeWorktrees: boolean) => {
    ptys.killWorkspace(id)
    bus.forgetWorkspace(id)
    // Lê o andar antes de o arquivo ir para a Lixeira
    const floor = removeWorktrees ? peekWorkspace(id)?.floor : undefined
    await deleteWorkspace(id)
    return floor ? removeFloor(floor) : []
  })
  ipcMain.handle(IPC.workspacePeek, (_e, id: string) => peekWorkspace(id))
  ipcMain.handle(IPC.workspaceLoad, (_e, id: string) => {
    setCurrentWorkspace(id)
    return loadWorkspace(id)
  })
  ipcMain.on(IPC.workspaceSave, (_e, id: string, ws: WorkspaceFile) => {
    saveWorkspace(id, ws).catch((err) => {
      console.error('Falha ao salvar o workspace:', err)
      send(IPC.workspaceSaveFailed, { id, error: (err as Error).message })
    })
  })
  ipcMain.handle(IPC.workspaceBackups, (_e, id: string) => listBackups(id))
  ipcMain.handle(IPC.workspaceRestore, (_e, id: string, name: string) => restoreBackup(id, name))
  ipcMain.on(IPC.workspaceBackupsFolder, (_e, id: string) => void shell.openPath(backupsFolder(id)))
  ipcMain.on(IPC.workspaceSaveSync, (e, id: string, ws: WorkspaceFile) => {
    try {
      saveWorkspaceSync(id, ws)
    } catch (err) {
      console.error('Falha ao salvar o workspace ao fechar:', err)
    } finally {
      e.returnValue = true
    }
  })

  // Papéis
  ipcMain.handle(IPC.rolesLoad, () => loadRoles())
  ipcMain.handle(IPC.rolesSave, (_e, roles: Role[]) => saveRoles(roles))
  ipcMain.handle(IPC.rolesDefaults, () => DEFAULT_ROLES)

  ipcMain.on(IPC.topology, (_e, workspaceId: string, t: Topology) => bus.setTopology(workspaceId, t))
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
  ipcMain.handle(IPC.partituraSave, (_e, content: string, name: string) => savePartitura(mainWindow, content, name))
  ipcMain.handle(IPC.partituraOpen, () => openPartitura(mainWindow))
  ipcMain.handle(IPC.partituraRead, (_e, path: string) => readPartitura(path))
  ipcMain.handle(IPC.fileInfo, (_e, path: string) => fileInfo(path))
  ipcMain.on(IPC.fileReveal, (_e, path: string) => revealFile(path))
  ipcMain.on(IPC.fileOpen, (_e, path: string) => openFile(path))
  ipcMain.handle(IPC.chatRead, (_e, id: string, cwd: string) => ptys?.chatOf(id, String(cwd ?? '')) ?? [])
  ipcMain.on(IPC.guardAnswer, (_e, id: string, allow: boolean) => bus.answerGuard(id, allow === true))
  ipcMain.on(IPC.boardAction, (_e, workspaceId: string, boardId: string, action: BoardAction) =>
    bus.applyBoardAction(workspaceId, boardId, action)
  )

  // Equipes salvas pela pessoa
  ipcMain.handle(IPC.teamsList, () => loadTeams())
  ipcMain.handle(IPC.teamsSave, (_e, team: SavedTeam) => saveTeam(team))
  ipcMain.handle(IPC.teamsRemove, (_e, id: string) => removeTeam(id))

  ipcMain.handle(IPC.floorCreate, (_e, sourceId: string, ws: WorkspaceFile, name: string) =>
    createFloor(sourceId, ws, name)
  )

  // Versão do app e atualizações (Configurações → Sobre)
  ipcMain.handle(IPC.appInfo, () => ({
    version: app.getVersion(),
    portable: Boolean(process.env.PORTABLE_EXECUTABLE_DIR),
    dev: !app.isPackaged,
    mica: MICA
  }))
  ipcMain.handle(IPC.updateCheck, () => checkForUpdate())
  ipcMain.handle(IPC.updateInstall, async () => offerUpdate(await checkForUpdate(), mainWindow, () => undefined))

  // Primeiros passos, relatório de problema e licenças
  ipcMain.handle(IPC.setupCheck, () => setupCheck(spawnContext.findExecutable))
  ipcMain.handle(IPC.reportProblem, async () => reportProblem(setupCheck(spawnContext.findExecutable), await comfy.status(undefined, false)))
  ipcMain.on(IPC.openLicenses, () => openLicenses())

  // Instalação da geração de imagens (ComfyUI e modelos), escolhida no instalador ou no app
  ipcMain.handle(IPC.imageSetupPending, () => takePendingChoice())
  ipcMain.on(IPC.imageSetupStart, (_e, choice: ImageSetupChoice) => void comfySetup.run({ anime: choice?.anime === true, realista: choice?.realista === true }))
  ipcMain.on(IPC.imageSetupCancel, () => comfySetup.cancel())

  // Geradores de imagem (ComfyUI)
  // Desligado e com uma instalação por perto: o CodingParty liga sozinho (status vem com starting)
  ipcMain.handle(IPC.comfyStatus, (_e, start?: boolean) => comfy.status(undefined, start !== false))
  ipcMain.handle(IPC.generatorRun, (_e, run: GeneratorRun) => generators.run(run))
  ipcMain.on(IPC.generatorCancel, (_e, nodeId: string) => generators.cancel(nodeId))
  ipcMain.on(IPC.generatorFolder, () => {
    const folder = imagesFolder()
    void mkdir(folder, { recursive: true }).then(() => shell.openPath(folder))
  })
  // Imagem reduzida para o nó (data URL); só arquivos de imagem
  ipcMain.handle(IPC.generatorImage, (_e, path: string, maxWidth: number) => {
    if (typeof path !== 'string' || !IMAGE_EXTENSIONS.has(path.split('.').pop()?.toLowerCase() ?? '') || !existsSync(path)) return null
    const image = nativeImage.createFromPath(path)
    if (image.isEmpty()) return null
    const width = Math.max(32, Math.min(Number(maxWidth) || 512, 2048))
    return (image.getSize().width > width ? image.resize({ width, quality: 'good' }) : image).toDataURL()
  })

  ipcMain.on(IPC.portalRegister,(_e, nodeId: string, wcId: number) => portals.register(nodeId, wcId))
  ipcMain.on(IPC.portalUnregister, (_e, nodeId: string, wcId: number) => portals.unregister(nodeId, wcId))

  // Imagem colada no Prompt Composer: vira um arquivo que o agente pode abrir
  ipcMain.handle(IPC.saveAttachment, async (_e, bytes: Uint8Array, ext: string) => {
    const safeExt = IMAGE_EXTENSIONS.has(ext) ? ext : 'png'
    const folder = join(app.getPath('userData'), 'anexos')
    await mkdir(folder, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const file = join(folder, `imagem-${stamp}-${crypto.randomBytes(2).toString('hex')}.${safeExt}`)
    await writeFile(file, Buffer.from(bytes))
    return file
  })

  ipcMain.handle(IPC.pickFolder, async (_e, defaultPath?: string) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Pasta do agente',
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
  splash = new Splash()
  // Versão nova antes de abrir: se a pessoa quiser atualizar, o app fecha e reabre já atualizado
  splash.status('Procurando atualizações…')
  if (await offerUpdate(await checkForUpdate(), splash.window, (text) => splash?.status(text))) return
  await bus.start()
  cleanupTempFiles()
  splash.status('Preparando os terminais…')
  spawnContext = setupCli(bus, findRole, getPrefs)
  ptys = new PtyManager(spawnContext, {
    data: (id, data, offset) => send(IPC.ptyData, id, data, offset),
    exit: (id, exitCode) => send(IPC.ptyExit, { id, exitCode }),
    status: (ev) => {
      send(IPC.ptyStatus, ev)
      notifyIdle(ev)
    }
  })
  bus.attach(ptys, portals, generators)
  registerIpc()
  splash.status('Abrindo a janela…')
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  ptys?.killAll()
  bus.stop()
  // O ComfyUI que o app ligou sai junto (libera a memória da placa de vídeo)
  comfy.stop()
  if (process.platform !== 'darwin') app.quit()
})
