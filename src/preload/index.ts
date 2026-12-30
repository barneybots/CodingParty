import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import {
  IPC,
  type ActivityEntry,
  type AgentLimits,
  type MigrationReport,
  type AgentUsage,
  type AppInfo,
  type SetupCheck,
  type AgentRequest,
  type AgentRequestResult,
  type WindowAsk,
  type AgentUpdate,
  type FloorStatusMap,
  type FolderTrust,
  type RaceRequest,
  type SetupItemId,
  type SetupRunEvent,
  type SkillInfo,
  type PhoneStatus,
  type PhoneDeviceAction,
  type AgentKind,
  type AttentionItem,
  type UpdateCheck,
  type BandRequest,
  type BoardAction,
  type DeliveryAction,
  type DeliveryDiff,
  type ExecutionLocation,
  type ExecutionRequest,
  type ExecutionControlAction,
  type ExecutionIntegrationAction,
  type ExecutionPlanningRequest,
  type ExecutionPlanStep,
  type BrainNote,
  type AllowAll,
  type AllowAllState,
  type ChatSnapshot,
  type PermissionSwitch,
  type BoardUpdate,
  type ComfyStatus,
  type DirListing,
  type FileInfo,
  type FloorResult,
  type LandPreview,
  type LandResult,
  type Routine,
  type UsageScan,
  type RoutineFired,
  type GeneratorEvent,
  type GeneratorRun,
  type ImageSetupChoice,
  type ImageSetupProgress,
  type GuardRequest,
  type NoteAppend,
  type Prefs,
  type SecondBrainInfo,
  type PtyExitEvent,
  type PtyOpenRequest,
  type PtyOutput,
  type PtyStatusEvent,
  type Role,
  type SavedTeam,
  type Topology,
  type WorkspaceBackup,
  type WorkspaceFile,
  type WorkspaceMeta
} from '@shared/ipc'
import type { WorkEvent } from '@shared/work'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

// Um ouvinte só para a saída de todos os terminais; cada pacote vai direto a quem desenha aquele
const outputListeners = new Map<string, Set<(data: string, whole: boolean) => void>>()
ipcRenderer.on(IPC.ptyOutput, (_e: IpcRendererEvent, items: PtyOutput[]) => {
  for (const { id, data, whole } of items) for (const cb of outputListeners.get(id) ?? []) cb(data, whole)
})

const api = {
  pty: {
    spawn: (opts: PtyOpenRequest, topology?: Topology): Promise<void> => ipcRenderer.invoke(IPC.ptySpawn, opts, topology),
    write: (id: string, data: string): void => ipcRenderer.send(IPC.ptyWrite, id, data),
    // Digita o texto e aperta Enter (com colagem segura para textos de várias linhas)
    submit: (id: string, text: string): Promise<void> => ipcRenderer.invoke(IPC.ptySubmit, id, text),
    // Conversa do Claude Code do terminal, já resumida para a visão de conversa
    // Só o que mudou desde a revisão conhecida (null: nada)
    chat: (id: string, kind: AgentKind, cwd: string, rev?: string): Promise<ChatSnapshot | null> => ipcRenderer.invoke(IPC.chatRead, id, kind, cwd, rev),
    // Últimas linhas da tela do agente, sem cores
    screen: (id: string, lines: number): Promise<string> => ipcRenderer.invoke(IPC.ptyScreen, id, lines),
    resize: (id: string, cols: number, rows: number): void =>
      ipcRenderer.send(IPC.ptyResize, id, cols, rows),
    kill: (id: string): void => ipcRenderer.send(IPC.ptyKill, id),

    // whole: a tela inteira, em vez de uma continuação
    onOutput(id: string, cb: (data: string, whole: boolean) => void): () => void {
      const listeners = outputListeners.get(id) ?? new Set()
      outputListeners.set(id, listeners.add(cb))
      return () => {
        listeners.delete(cb)
        if (!listeners.size && outputListeners.get(id) === listeners) outputListeners.delete(id)
      }
    },
    // O terminal da janela (token) desenhou o que recebeu, apareceu ou sumiu da vista, ou fechou
    drawn: (id: string, token: number, length: number): void => ipcRenderer.send(IPC.ptyDrawn, id, token, length),
    setVisible: (id: string, token: number, visible: boolean): void => ipcRenderer.send(IPC.ptyVisible, id, token, visible),
    detach: (id: string, token: number): void => ipcRenderer.send(IPC.ptyDetach, id, token),

    // O processo dos terminais caiu (quantos agentes estavam ligados) e o pedido para religar
    onLost: (cb: (count: number) => void): (() => void) => subscribe(IPC.ptyLost, cb),
    reopenLost: (): Promise<string[]> => ipcRenderer.invoke(IPC.ptyReopenLost),

    // Um agente reabriu com outra permissão ("/all"): as telas dele se ligam ao processo novo
    onRelaunched: (cb: (id: string) => void): (() => void) => subscribe(IPC.ptyRelaunched, cb),

    // Fim de qualquer agente, com ou sem terminal na tela
    onAnyExit: (cb: (ev: PtyExitEvent) => void): (() => void) => subscribe(IPC.ptyExit, cb),

    onExit(id: string, cb: (exitCode: number) => void): () => void {
      return subscribe<PtyExitEvent>(IPC.ptyExit, (ev) => {
        if (ev.id === id) cb(ev.exitCode)
      })
    },

    // Consumo de contexto dos agentes (painel de economia)
    onUsage: (cb: (report: AgentUsage[]) => void): (() => void) => subscribe(IPC.ptyUsage, cb),
    onStatus: (cb: (ev: PtyStatusEvent) => void): (() => void) => subscribe(IPC.ptyStatus, cb)
  },

  // Conversas, fila, permissões, fotos dos arquivos, mudanças e arquivos (shared/work.ts)
  work: {
    call: (name: string, args: unknown[]): Promise<unknown> => ipcRenderer.invoke(IPC.workCall, name, args),
    onEvent: (cb: (event: WorkEvent) => void): (() => void) => subscribe(IPC.workEvent, cb)
  },

  workspace: {
    list: (): Promise<WorkspaceMeta[]> => ipcRenderer.invoke(IPC.workspaceList),
    current: (): Promise<WorkspaceMeta> => ipcRenderer.invoke(IPC.workspaceCurrent),
    create: (name: string): Promise<WorkspaceMeta> => ipcRenderer.invoke(IPC.workspaceCreate, name),
    rename: (id: string, name: string): Promise<void> => ipcRenderer.invoke(IPC.workspaceRename, id, name),
    // Num andar, removeWorktrees também apaga as worktrees; devolve as que falharam
    remove: (id: string, removeWorktrees = false): Promise<string[]> =>
      ipcRenderer.invoke(IPC.workspaceDelete, id, removeWorktrees),
    // "/all": os agentes do projeto não pedem permissão
    allowAll: (id: string): Promise<AllowAllState> => ipcRenderer.invoke(IPC.allowAllGet, id),
    setAllowAll: (id: string, mode: AllowAll | undefined): Promise<PermissionSwitch> => ipcRenderer.invoke(IPC.allowAllSet, id, mode),
    load: (id: string): Promise<WorkspaceFile | null> => ipcRenderer.invoke(IPC.workspaceLoad, id),
    // Lê outro workspace sem abrir (visão dos andares)
    peek: (id: string): Promise<WorkspaceFile | null> => ipcRenderer.invoke(IPC.workspacePeek, id),
    save: (id: string, ws: WorkspaceFile): void => ipcRenderer.send(IPC.workspaceSave, id, ws),
    // Usado ao fechar a janela, quando não dá tempo de esperar uma gravação assíncrona
    saveSync: (id: string, ws: WorkspaceFile): void => {
      ipcRenderer.sendSync(IPC.workspaceSaveSync, id, ws)
    },
    // Gravação que falhou mesmo depois das novas tentativas (a mensagem do erro)
    onSaveFailed: (cb: (e: { id: string; error: string }) => void): (() => void) => subscribe(IPC.workspaceSaveFailed, cb),
    // O que veio da versão 1.x (null: não havia nada para trazer)
    migration: (): Promise<MigrationReport | null> => ipcRenderer.invoke(IPC.migrationGet),
    migrationSeen: (): void => ipcRenderer.send(IPC.migrationSeen),
    backups: (id: string): Promise<WorkspaceBackup[]> => ipcRenderer.invoke(IPC.workspaceBackups, id),
    // Devolve o conteúdo da cópia; o estado atual fica guardado como "antes de voltar"
    restore: (id: string, name: string): Promise<WorkspaceFile> => ipcRenderer.invoke(IPC.workspaceRestore, id, name),
    openBackups: (id: string): void => ipcRenderer.send(IPC.workspaceBackupsFolder, id),
    // Encerra os processos do workspace (voltam ao abrir de novo); devolve os terminais encerrados
    unload: (id: string): Promise<string[]> => ipcRenderer.invoke(IPC.workspaceUnload, id),
    // Quantos processos cada workspace tem rodando
    running: (): Promise<Record<string, number>> => ipcRenderer.invoke(IPC.workspaceRunning)
  },

  // Painel de uso: limites do plano (leitura rápida) e tokens gastos (pode demorar)
  usage: {
    limits: (): Promise<AgentLimits[]> => ipcRenderer.invoke(IPC.usageLimits),
    scan: (force = false): Promise<UsageScan> => ipcRenderer.invoke(IPC.usageScan, force)
  },

  // Prompts mandados a um agente de tempos em tempos
  routines: {
    list: (): Promise<Routine[]> => ipcRenderer.invoke(IPC.routinesList),
    save: (routine: Routine): Promise<Routine[]> => ipcRenderer.invoke(IPC.routinesSave, routine),
    remove: (id: string): Promise<Routine[]> => ipcRenderer.invoke(IPC.routinesRemove, id),
    runNow: (id: string): void => ipcRenderer.send(IPC.routinesRunNow, id),
    onChanged: (cb: (list: Routine[]) => void): (() => void) => subscribe(IPC.routinesChanged, cb),
    onFired: (cb: (event: RoutineFired) => void): (() => void) => subscribe(IPC.routineFired, cb)
  },

  roles: {
    load: (): Promise<Role[]> => ipcRenderer.invoke(IPC.rolesLoad),
    save: (roles: Role[]): Promise<void> => ipcRenderer.invoke(IPC.rolesSave, roles),
    defaults: (): Promise<Role[]> => ipcRenderer.invoke(IPC.rolesDefaults)
  },

  bus: {
    setTopology: (workspaceId: string, t: Topology): void => ipcRenderer.send(IPC.topology, workspaceId, t),
    onActivity: (cb: (workspaceId: string, entry: ActivityEntry) => void): (() => void) => {
      const listener = (_e: unknown, workspaceId: string, entry: ActivityEntry): void => cb(workspaceId, entry)
      ipcRenderer.on(IPC.busActivity, listener)
      return () => void ipcRenderer.off(IPC.busActivity, listener)
    },
    // O histórico guardado do projeto, do mais novo para o mais antigo
    activity: (id: string): Promise<ActivityEntry[]> => ipcRenderer.invoke(IPC.activityList, id),
    addActivity: (id: string, entry: ActivityEntry): void => ipcRenderer.send(IPC.activityAdd, id, entry),
    onNoteAppend: (cb: (n: NoteAppend) => void): (() => void) => subscribe(IPC.noteAppend, cb),
    // Quadros de tarefas: as mudanças passam pelo bus, que entrega a tarefa a quem for a vez
    onBoardUpdate: (cb: (u: BoardUpdate) => void): (() => void) => subscribe(IPC.boardUpdate, cb),
    // Trava de segurança: pedidos de aprovação e a resposta da pessoa
    onGuardRequest: (cb: (r: GuardRequest) => void): (() => void) => subscribe(IPC.guardRequest, cb),
    onGuardResolved: (cb: (id: string) => void): (() => void) => subscribe(IPC.guardResolved, cb),
    answerGuard: (id: string, allow: boolean): void => ipcRenderer.send(IPC.guardAnswer, id, allow),
    // Um agente pediu uma banda (spacepart banda)
    onBandRequest: (cb: (r: BandRequest) => void): (() => void) => subscribe(IPC.bandRequest, cb),
    // Agente pedido por outro agente: a interface cria e responde
    onAgentRequest: (cb: (r: AgentRequest) => void): (() => void) => subscribe(IPC.agentRequest, cb),
    agentRequestDone: (requestId: string, result: AgentRequestResult): void =>
      ipcRenderer.send(IPC.agentRequestDone, requestId, result),
    boardAction: (workspaceId: string, boardId: string, action: BoardAction): void =>
      ipcRenderer.send(IPC.boardAction, workspaceId, boardId, action),
    executionIntegration: (workspaceId: string, boardId: string, taskId: number, action: ExecutionIntegrationAction): Promise<void> =>
      ipcRenderer.invoke(IPC.executionIntegration, workspaceId, boardId, taskId, action),
    createExecution: (workspaceId: string, boardId: string, request: ExecutionRequest, ws: WorkspaceFile, topology: Topology): Promise<ExecutionLocation> =>
      ipcRenderer.invoke(IPC.executionCreate, workspaceId, boardId, request, ws, topology),
    requestExecutionPlan: (workspaceId: string, request: ExecutionPlanningRequest, topology: Topology): Promise<ExecutionPlanStep[]> =>
      ipcRenderer.invoke(IPC.executionPlanRequest, workspaceId, request, topology),
    cancelExecutionPlan: (workspaceId: string, id: string): Promise<void> => ipcRenderer.invoke(IPC.executionPlanCancel, workspaceId, id),
    executionControl: (workspaceId: string, boardId: string, taskId: number, action: ExecutionControlAction): Promise<string[]> =>
      ipcRenderer.invoke(IPC.executionControl, workspaceId, boardId, taskId, action),
    startExecution: (workspaceId: string, boardId: string, executionId: string): Promise<void> =>
      ipcRenderer.invoke(IPC.executionStart, workspaceId, boardId, executionId),
    taskDelivery: (workspaceId: string, boardId: string, taskId: number, action: DeliveryAction): Promise<DeliveryDiff | void> =>
      ipcRenderer.invoke(IPC.taskDelivery, workspaceId, boardId, taskId, action)
  },

  // Equipes salvas pela pessoa (valem para todos os workspaces)
  teams: {
    list: (): Promise<SavedTeam[]> => ipcRenderer.invoke(IPC.teamsList),
    save: (team: SavedTeam): Promise<SavedTeam[]> => ipcRenderer.invoke(IPC.teamsSave, team),
    remove: (id: string): Promise<SavedTeam[]> => ipcRenderer.invoke(IPC.teamsRemove, id)
  },

  app: {
    // Avisa que o workspace carregou: a tela de carregamento dá lugar à janela principal
    ready: (): void => ipcRenderer.send(IPC.appReady),
    info: (): Promise<AppInfo> => ipcRenderer.invoke(IPC.appInfo),
    // Procura versão nova sem perguntar nada / pergunta e, se a pessoa quiser, atualiza
    checkUpdate: (): Promise<UpdateCheck> => ipcRenderer.invoke(IPC.updateCheck),
    installUpdate: (): Promise<boolean> => ipcRenderer.invoke(IPC.updateInstall),
    // Primeiros passos: o que está instalado (agentes, Node.js, Git)
    setupCheck: (): Promise<SetupCheck> => ipcRenderer.invoke(IPC.setupCheck),
    // Agentes do npm com versão nova (force: confere de novo em vez de usar o resultado guardado)
    agentUpdates: (force = false): Promise<AgentUpdate[]> => ipcRenderer.invoke(IPC.agentUpdates, force),
    // Instala ou atualiza um item dos Primeiros passos sem abrir um terminal; a saída chega por onSetupRun
    setupRun: (id: SetupItemId, action: 'install' | 'update'): Promise<{ runId: string; command: string } | { error: string }> =>
      ipcRenderer.invoke(IPC.setupRun, id, action),
    // O instalador pediu o Node.js e o Git? (lê e apaga a marca)
    toolsPending: (): Promise<boolean> => ipcRenderer.invoke(IPC.toolsPending),
    // Instala o Node.js e o Git que faltarem; { nothing } quando os dois já estão aqui
    setupTools: (): Promise<{ runId: string; command: string } | { error: string } | { nothing: true }> => ipcRenderer.invoke(IPC.setupTools),
    setupCancel: (): void => ipcRenderer.send(IPC.setupCancel),
    // Celular na rede local: estado (com o QR), ligar/desligar e código novo
    phone: {
      status: (): Promise<PhoneStatus> => ipcRenderer.invoke(IPC.phoneStatus),
      set: (enabled: boolean): Promise<PhoneStatus> => ipcRenderer.invoke(IPC.phoneSet, enabled),
      device: (action: PhoneDeviceAction): Promise<PhoneStatus> => ipcRenderer.invoke(IPC.phoneDevice, action)
    },
    // Skills e comandos de todos os agentes (as do agente de destino primeiro)
    skills: (target: AgentKind, cwd: string): Promise<SkillInfo[]> => ipcRenderer.invoke(IPC.skillsList, target, cwd),
    onSetupRun: (cb: (ev: SetupRunEvent) => void): (() => void) => subscribe(IPC.setupRunEvent, cb),
    // Gera o relatório na Área de Trabalho e mostra na pasta; devolve o caminho
    reportProblem: (): Promise<string> => ipcRenderer.invoke(IPC.reportProblem),
    openLicenses: (): void => ipcRenderer.send(IPC.openLicenses),
    onFocusNode: (cb: (id: string) => void): (() => void) => subscribe(IPC.focusNode, cb),
    // Som de aviso: a interface toca ("waiting" quando espera você, "done" quando termina)
    onChime: (cb: (kind: 'waiting' | 'done') => void): (() => void) => subscribe(IPC.chime, cb),
    attentionList: (): Promise<AttentionItem[]> => ipcRenderer.invoke(IPC.attentionList),
    markCompletionSeen: (workspaceId: string, boardId: string, taskId: number, at: number): Promise<void> =>
      ipcRenderer.invoke(IPC.attentionSeen, workspaceId, boardId, taskId, at),
    onAttentionChanged: (cb: (items: AttentionItem[]) => void): (() => void) => subscribe(IPC.attentionChanged, cb),
    onAttentionOpen: (cb: () => void): (() => void) => subscribe(IPC.attentionOpen, cb),
    saveAttachment: (bytes: Uint8Array, ext: string): Promise<string> =>
      ipcRenderer.invoke(IPC.saveAttachment, bytes, ext)
  },

  // Botões da janela (minimizar, maximizar, fechar), desenhados pela própria barra de título
  window: {
    control: (action: 'minimize' | 'maximize' | 'close' | 'state' | 'quit'): Promise<boolean> => ipcRenderer.invoke(IPC.windowControl, action),
    // A janela vai se esconder ou fechar já, já
    onLeaving: (cb: () => void): (() => void) => subscribe(IPC.windowLeaving, cb),
    onMaximized: (cb: (maximized: boolean) => void): (() => void) => subscribe(IPC.windowMaximized, cb),
    // Pergunta de fechar: a interface mostra e devolve o índice do botão escolhido
    onAsk: (cb: (ask: WindowAsk) => void): (() => void) => subscribe(IPC.windowAsk, cb),
    askDone: (requestId: string, choice: number): void => ipcRenderer.send(IPC.windowAskDone, requestId, choice)
  },

  portal: {
    // Liga a página do projeto ao conteúdo dela, para os agentes poderem agir nela
    register: (nodeId: string, webContentsId: number): void =>
      ipcRenderer.send(IPC.portalRegister, nodeId, webContentsId),
    unregister: (nodeId: string, webContentsId: number): void =>
      ipcRenderer.send(IPC.portalUnregister, nodeId, webContentsId)
  },

  floor: {
    create: (sourceId: string, ws: WorkspaceFile, name: string): Promise<FloorResult> =>
      ipcRenderer.invoke(IPC.floorCreate, sourceId, ws, name),
    // Aterrissar: o que entraria, commitar o que falta, juntar e remover o andar
    preview: (id: string): Promise<LandPreview> => ipcRenderer.invoke(IPC.floorPreview, id),
    commit: (id: string, message: string): Promise<string[]> => ipcRenderer.invoke(IPC.floorCommit, id, message),
    land: (id: string): Promise<LandResult> => ipcRenderer.invoke(IPC.floorLand, id),
    finish: (id: string): Promise<string[]> => ipcRenderer.invoke(IPC.floorFinish, id),
    // O que mudou em cada andar, conflitos entre andares e o teste do projeto
    status: (): Promise<FloorStatusMap> => ipcRenderer.invoke(IPC.floorStatus),
    // A pessoa aprova o comando de teste do .codingparty.json deste repositório
    trust: (repo: string, command: string): Promise<boolean> => ipcRenderer.invoke(IPC.floorTrust, repo, command),
    race: (sourceId: string, req: RaceRequest): Promise<WorkspaceMeta[]> => ipcRenderer.invoke(IPC.floorRace, sourceId, req),
    discardRace: (raceId: string, keepId: string): Promise<string[]> => ipcRenderer.invoke(IPC.floorDiscardRace, raceId, keepId)
  },

  dialog: {
    pickFolder: (defaultPath?: string): Promise<string | null> =>
      ipcRenderer.invoke(IPC.pickFolder, defaultPath),
    // A pessoa escolheu esta pasta para os agentes, e a resposta dela quando é preciso perguntar
    trustFolder: (folder: string): Promise<FolderTrust> => ipcRenderer.invoke(IPC.folderChoose, folder),
    answerTrust: (folder: string, yes: boolean): Promise<void> => ipcRenderer.invoke(IPC.folderAnswer, folder, yes),
    // Pasta nova em Documentos\\CodingParty
    makeFolder: (name: string): Promise<{ path: string } | { error: string }> => ipcRenderer.invoke(IPC.makeFolder, name)
  },

  clipboard: {
    readText: (): Promise<string> => ipcRenderer.invoke(IPC.clipboardRead),
    writeText: (text: string): void => ipcRenderer.send(IPC.clipboardWrite, text)
  },

  prefs: {
    get: (): Promise<Prefs> => ipcRenderer.invoke(IPC.prefsGet),
    set: (patch: Partial<Prefs>): Promise<Prefs> => ipcRenderer.invoke(IPC.prefsSet, patch),
    // Confere a pasta do segundo cérebro (existe, nota de entrada, quantas notas)
    checkSecondBrain: (dir: string): Promise<SecondBrainInfo> => ipcRenderer.invoke(IPC.secondBrainCheck, dir)
  },

  // Notas do segundo cérebro (a pasta das Configurações)
  brain: {
    recent: (): Promise<BrainNote[]> => ipcRenderer.invoke(IPC.brainRecent),
    read: (path: string): Promise<string> => ipcRenderer.invoke(IPC.brainRead, path),
    openInObsidian: (path: string): void => ipcRenderer.send(IPC.brainOpen, path)
  },

  log: {
    error: (message: string): void => ipcRenderer.send(IPC.logError, message),
    openFolder: (): void => ipcRenderer.send(IPC.openLogs)
  },

  // Partituras: uma equipe inteira num arquivo .spacepart
  partituras: {
    save: (content: string, name: string): Promise<string | null> => ipcRenderer.invoke(IPC.partituraSave, content, name),
    open: (): Promise<{ path: string; content: string } | null> => ipcRenderer.invoke(IPC.partituraOpen),
    read: (path: string): Promise<string | null> => ipcRenderer.invoke(IPC.partituraRead, path)
  },

  // Arquivos arrastados para o app
  files: {
    // Caminho no disco de um arquivo arrastado (o File do navegador não traz o caminho)
    pathOf: (file: File): string => webUtils.getPathForFile(file),
    info: (path: string): Promise<FileInfo> => ipcRenderer.invoke(IPC.fileInfo, path),
    list: (path: string): Promise<DirListing> => ipcRenderer.invoke(IPC.fileList, path),
    reveal: (path: string): void => ipcRenderer.send(IPC.fileReveal, path),
    open: (path: string): void => ipcRenderer.send(IPC.fileOpen, path)
  },

  // Geradores de imagem: falam com o ComfyUI pelo processo main
  generator: {
    // Estado do ComfyUI do endereço das Configurações; se ele estiver desligado e houver uma
    // instalação, o app começa a ligá-lo (starting)
    // start: false só confere, sem ligar
    status: (start = true): Promise<ComfyStatus> => ipcRenderer.invoke(IPC.comfyStatus, start),
    // Devolve quantos pedidos há na frente na fila do nó
    run: (run: GeneratorRun): Promise<number> => ipcRenderer.invoke(IPC.generatorRun, run),
    cancel: (nodeId: string): void => ipcRenderer.send(IPC.generatorCancel, nodeId),
    // Imagem reduzida (data URL) para mostrar no nó
    image: (path: string, maxWidth: number): Promise<string | null> => ipcRenderer.invoke(IPC.generatorImage, path, maxWidth),
    openFolder: (): void => ipcRenderer.send(IPC.generatorFolder),
    // Instalar o ComfyUI e os modelos: a escolha feita no instalador (uma vez só), começar,
    // cancelar e o andamento
    setupPending: (): Promise<ImageSetupChoice | null> => ipcRenderer.invoke(IPC.imageSetupPending),
    setupStart: (choice: ImageSetupChoice): void => ipcRenderer.send(IPC.imageSetupStart, choice),
    setupCancel: (): void => ipcRenderer.send(IPC.imageSetupCancel),
    onSetupProgress: (cb: (p: ImageSetupProgress) => void): (() => void) => subscribe(IPC.imageSetupProgress, cb),
    onUpdate: (cb: (e: GeneratorEvent) => void): (() => void) => subscribe(IPC.generatorUpdate, cb)
  },

  // Abre uma pasta do computador no Explorador de Arquivos
  openFolder: (path: string): void => ipcRenderer.send(IPC.openFolder, path)
}

export type SpacePartApi = typeof api

contextBridge.exposeInMainWorld('spacepart', api)
