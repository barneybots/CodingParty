import crypto from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron'
import {
  IPC,
  type PtySpawnOptions,
  type PtyStatusEvent,
  type Role,
  type Topology,
  type WorkspaceFile
} from '@shared/ipc'
import { AgentBus } from './bus'
import { setupCli } from './cli-setup'
import { PtyManager } from './pty-manager'
import { DEFAULT_ROLES, findRole, loadRoles, saveRoles } from './roles'
import {
  createWorkspace,
  deleteWorkspace,
  getCurrentWorkspace,
  listWorkspaces,
  loadWorkspace,
  renameWorkspace,
  saveWorkspace,
  saveWorkspaceSync,
  setCurrentWorkspace
} from './workspace-store'

let mainWindow: BrowserWindow | null = null

const send = (channel: string, ...args: unknown[]): void => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args)
}

const bus = new AgentBus({
  activity: (a) => send(IPC.busActivity, a),
  noteAppend: (n) => send(IPC.noteAppend, n)
})

let ptys: PtyManager

// Aviso do Windows quando um agente para de trabalhar e o app não está em foco.
function notifyIdle(ev: PtyStatusEvent): void {
  if (!ev.notify || !mainWindow || mainWindow.isFocused()) return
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

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 800,
    minHeight: 500,
    show: false,
    backgroundColor: '#07070d',
    // Empacotado, a janela usa o ícone do .exe
    icon: app.isPackaged ? undefined : join(__dirname, '../../build/icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#07070d',
      symbolColor: '#8b8ba7',
      height: 40
    },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('focus', () => mainWindow?.flashFrame(false))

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
  ipcMain.handle(IPC.workspaceDelete, async (_e, id: string) => {
    ptys.killWorkspace(id)
    bus.forgetWorkspace(id)
    await deleteWorkspace(id)
  })
  ipcMain.handle(IPC.workspaceLoad, (_e, id: string) => {
    setCurrentWorkspace(id)
    return loadWorkspace(id)
  })
  ipcMain.on(IPC.workspaceSave, (_e, id: string, ws: WorkspaceFile) => {
    saveWorkspace(id, ws).catch((err) => console.error('Falha ao salvar o workspace:', err))
  })
  ipcMain.on(IPC.workspaceSaveSync, (e, id: string, ws: WorkspaceFile) => {
    try {
      saveWorkspaceSync(id, ws)
    } finally {
      e.returnValue = true
    }
  })

  // Papéis
  ipcMain.handle(IPC.rolesLoad, () => loadRoles())
  ipcMain.handle(IPC.rolesSave, (_e, roles: Role[]) => saveRoles(roles))
  ipcMain.handle(IPC.rolesDefaults, () => DEFAULT_ROLES)

  ipcMain.on(IPC.topology, (_e, workspaceId: string, t: Topology) => bus.setTopology(workspaceId, t))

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

app.setAppUserModelId('com.spacepart.app')

app.whenReady().then(async () => {
  await bus.start()
  ptys = new PtyManager(setupCli(bus, findRole), {
    data: (id, data, offset) => send(IPC.ptyData, id, data, offset),
    exit: (id, exitCode) => send(IPC.ptyExit, { id, exitCode }),
    status: (ev) => {
      send(IPC.ptyStatus, ev)
      notifyIdle(ev)
    }
  })
  bus.attach(ptys)
  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  ptys?.killAll()
  bus.stop()
  if (process.platform !== 'darwin') app.quit()
})
