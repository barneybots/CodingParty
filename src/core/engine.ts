import { randomUUID } from 'node:crypto'
import {
  AGENT_LABELS,
  type AgentRequest,
  type AgentRequestResult,
  type BandNodeData,
  type BandRequest,
  type GeneratorNodeData,
  type NoteAppend,
  type NoteNodeData,
  type PtyOpenRequest,
  type PtySpawnOptions,
  type Role,
  type SavedNode,
  type TerminalNodeData,
  type Topology,
  type WorkspaceFile
} from '@shared/ipc'
import { t } from '@shared/i18n'
import { appendLine, buildTopology, findRoleByName, hasEntry, maestrosFirst, MAX_GENERATOR_IMAGES, uniqueName } from '@shared/project'
import type { AllowAll } from './allow-all'

// O motor: liga os agentes e grava os projetos. Não conhece o Electron nem a janela (o que ele
// precisa chega por EngineDeps), então funciona igual com o projeto aberto ou não, e os testes
// rodam sem abrir o app.
//
// O projeto aberto na tela tem uma cópia viva na interface, que salva
// o arquivo inteiro a cada mudança. Por isso, nele, agente e banda novos nascem na interface; nos
// outros projetos, quem cria é o motor, direto no arquivo.

export interface EngineDeps {
  // A versão mais nova do projeto, inclusive a que ainda espera para ser gravada
  read(workspaceId: string): WorkspaceFile | null
  write(workspaceId: string, ws: WorkspaceFile): Promise<void>
  // Quem está no projeto agora (vindo da tela ou registrado pelo motor)
  topology(workspaceId: string): Topology | undefined
  register(workspaceId: string, topology: Topology): void
  roles(): Role[]
  // Termina quando o programa do agente abriu
  spawn(opts: PtySpawnOptions): Promise<void>
  kill(terminalId: string): void
  allowAll(workspaceId: string): AllowAll | undefined
  // O projeto está na tela: ela também precisa mostrar o que foi escrito na nota
  noteWritten(note: NoteAppend): void
}

type SavedTerminal = SavedNode & { data: TerminalNodeData }

const isTerminal = (node: SavedNode): node is SavedTerminal => node.type === 'terminal'
const newId = (prefix: string): string => `${prefix}-${randomUUID().slice(0, 8)}`

// Terminal que ninguém está vendo ainda
const HIDDEN_SIZE = { cols: 110, rows: 34 }
// Uma gravação da tela feita antes de ela saber da nota nova ainda pode chegar neste tempo
const RECENT_NOTE_MS = 3000

export class ProjectEngine {
  // Projeto aberto na janela ('' quando não há)
  private screen = ''
  private recentNotes: (NoteAppend & { at: number })[] = []

  constructor(private deps: EngineDeps) {}

  setScreen(workspaceId: string): void {
    this.screen = workspaceId
  }

  isOnScreen(workspaceId: string): boolean {
    return this.screen !== '' && this.screen === workspaceId
  }

  // ---------- Agentes ----------

  // Liga um agente com as opções guardadas dele (pasta, modelo, papel, sem aprovação…). Quem pede
  // só diz qual agente e o tamanho da tela: assim nenhuma tela esquece uma opção no caminho.
  // Já ligado, não faz nada.
  async open({ id, workspaceId, cols, rows, fresh, prompt }: PtyOpenRequest): Promise<void> {
    if (!this.deps.topology(workspaceId)) {
      const ws = this.deps.read(workspaceId)
      if (ws) this.register(workspaceId, ws)
    }
    const terminals = this.deps.topology(workspaceId)?.terminals ?? []
    const me = terminals.find((terminal) => terminal.id === id)
    if (!me?.launch) throw new Error(t('main.error.terminalNotRegistered'))
    const { cwd, host, model, bypass, fork, modelName, effort, mode } = me.launch
    // Outro agente do mesmo tipo na mesma pasta: "continuar a última conversa" pegaria a dele.
    // O Claude Code, o Codex e o OpenCode guardam a conversa de cada terminal, então continuam mesmo assim.
    const sharesFolder = terminals.some((other) => other.id !== id && other.kind === me.kind && other.launch?.cwd === cwd)
    const ownsConversation = me.kind === 'claude' || me.kind === 'codex' || me.kind === 'opencode'
    const allowAll = this.deps.allowAll(workspaceId)
    await this.deps.spawn({
      id, workspaceId, cols, rows, cwd, host, model, sharesFolder, prompt, fork, modelName, effort, mode,
      kind: me.kind,
      roleId: me.roleId,
      resume: !fresh && (ownsConversation || !sharesFolder),
      bypass: bypass === true || allowAll !== undefined,
      unguarded: allowAll === 'total'
    })
  }

  // Liga de novo quem estava rodando, continuando a conversa (o processo caiu, ou a permissão mudou)
  async reopen(id: string, workspaceId: string, prompt?: string): Promise<void> {
    await this.open({ id, workspaceId, ...HIDDEN_SIZE, prompt })
  }

  // Um agente pediu outro, num projeto que não está na tela: nasce no arquivo, ligado a quem
  // pediu (que manda nele), e já começa a trabalhar
  async createAgent(request: AgentRequest): Promise<AgentRequestResult> {
    const { workspaceId, leaderId, kind, prompt } = request
    const ws = this.deps.read(workspaceId)
    const leader = ws?.nodes.find((node): node is SavedTerminal => node.id === leaderId && isTerminal(node))
    if (!ws || !leader) return { error: t('agenttext.newAgent.notFound') }
    const roles = this.deps.roles()
    const role = findRoleByName(request.role, roles)
    if (request.role?.trim() && !role) {
      return { error: t('agenttext.newAgent.unknownRole', { role: request.role, roles: roles.map((r) => r.name).join(', ') }) }
    }
    const id = newId('t')
    const title = uniqueName(request.title?.trim() || role?.name || AGENT_LABELS[kind], ws.nodes.map((node) => node.data.title))
    const node: SavedTerminal = {
      id,
      type: 'terminal',
      data: {
        title,
        kind,
        cwd: request.cwd?.trim() || leader.data.cwd,
        roleId: role?.id,
        delegatedBy: leaderId,
        // Só ganha o bypass quem foi criado por um líder em bypass
        ...(leader.data.bypass ? { bypass: true } : {})
      }
    }
    const saved = this.save(workspaceId, {
      ...ws,
      nodes: [...ws.nodes, node],
      edges: [...ws.edges, { id: newId('e'), source: leaderId, target: id, data: { kind: 'comanda' } }]
    })
    try {
      await Promise.all([this.open({ id, workspaceId, ...HIDDEN_SIZE, fresh: true, prompt }), saved])
    } catch (err) {
      this.deps.kill(id)
      await saved.catch(() => undefined)
      await this.removeNode(workspaceId, id).catch(() => undefined)
      return { error: t('bus.notSaved', { error: messageOf(err) }) }
    }
    return { id, title }
  }

  // Conversa nova num projeto que não está na tela
  async addTalk(workspaceId: string, data: TerminalNodeData, prompt?: string): Promise<string> {
    const ws = this.deps.read(workspaceId)
    if (!ws) throw new Error(t('bus.nodeGone'))
    const id = newId('t')
    const title = uniqueName(data.title, ws.nodes.map((node) => node.data.title))
    await this.save(workspaceId, { ...ws, nodes: [...ws.nodes, { id, type: 'terminal', data: { ...data, title } }] })
    if (!data.unloaded) await this.open({ id, workspaceId, ...HIDDEN_SIZE, fresh: !data.forkOf, prompt })
    return id
  }

  patchTalk(workspaceId: string, id: string, patch: Partial<TerminalNodeData>): Promise<void> {
    return this.updateNode(workspaceId, id, 'terminal', (data: TerminalNodeData) => ({ ...data, ...patch }))
  }

  removeTalk(workspaceId: string, id: string): Promise<void> {
    this.deps.kill(id)
    return this.removeNode(workspaceId, id)
  }

  // ---------- O que os agentes escrevem ----------

  // Só termina depois de gravado: o agente que escreveu recebe "escrito" quando está no disco
  async appendNote(note: NoteAppend): Promise<void> {
    this.recentNotes = this.recentNotes.filter((recent) => Date.now() - recent.at < RECENT_NOTE_MS)
    this.recentNotes.push({ ...note, at: Date.now() })
    const onFile = this.deps.read(note.workspaceId)?.nodes.some((node) => node.id === note.noteId)
    // Nota criada na tela há um instante, que ainda não chegou ao arquivo: a tela salva as duas coisas
    if (!onFile && this.isOnScreen(note.workspaceId)) return this.deps.noteWritten(note)
    try {
      await this.updateNode(note.workspaceId, note.noteId, 'note', (data: NoteNodeData) => ({ ...data, text: appendLine(data.text, note.text) }))
    } catch (err) {
      this.recentNotes = this.recentNotes.filter((recent) => recent.noteId !== note.noteId || recent.text !== note.text)
      throw err
    }
    if (this.isOnScreen(note.workspaceId)) this.deps.noteWritten(note)
  }

  // A tela salva o projeto inteiro. Se ela ainda não sabia de uma nota escrita agora há pouco, a
  // nota entra na gravação (senão o arquivo voltaria a ficar sem ela).
  withRecentNotes(workspaceId: string, ws: WorkspaceFile): WorkspaceFile {
    const missing = this.recentNotes.filter((note) => note.workspaceId === workspaceId && Date.now() - note.at < RECENT_NOTE_MS)
    if (!missing.length) return ws
    const nodes = ws.nodes.map((node) => {
      if (node.type !== 'note') return node
      const data = node.data as NoteNodeData
      const text = missing.reduce((now, note) => (note.noteId === node.id && !hasEntry(now, note.text) ? appendLine(now, note.text) : now), data.text)
      return text === data.text ? node : { ...node, data: { ...data, text } }
    })
    return { ...ws, nodes }
  }

  async createBand({ workspaceId, title, members }: BandRequest): Promise<void> {
    const ws = this.deps.read(workspaceId)
    const terminals = (ws?.nodes ?? []).filter((node): node is SavedTerminal => isTerminal(node) && members.includes(node.id))
    if (!ws || terminals.length < 2) throw new Error(t('bus.band.twoAgents'))
    const ordered = maestrosFirst(terminals, (terminal) => terminal.data.roleId, this.deps.roles()).map((terminal) => terminal.id)
    // Quem já estava noutra banda sai dela; a que ficar vazia some, com as ligações dela
    const nodes = ws.nodes.flatMap((node): SavedNode[] => {
      if (node.type !== 'band') return [node]
      const data = node.data as BandNodeData
      const rest = data.members.filter((member) => !ordered.includes(member))
      if (rest.length === data.members.length) return [node]
      return rest.length ? [{ ...node, data: { ...data, members: rest, active: rest.includes(data.active ?? '') ? data.active : rest[0] } }] : []
    })
    const kept = new Set(nodes.map((node) => node.id))
    const band: SavedNode = {
      id: newId('b'),
      type: 'band',
      data: { title: uniqueName(title.trim(), nodes.map((node) => node.data.title)), members: ordered, active: ordered[0] }
    }
    await this.save(workspaceId, {
      ...ws,
      nodes: [...nodes, band],
      edges: ws.edges.filter((edge) => kept.has(edge.source) && kept.has(edge.target))
    })
  }

  // Imagens prontas num projeto que não está na tela também entram na galeria do gerador
  async addImages(workspaceId: string, nodeId: string, images: string[]): Promise<void> {
    await this.updateNode(workspaceId, nodeId, 'generator', (data: GeneratorNodeData) => ({
      ...data,
      images: [...images, ...(data.images ?? [])].slice(0, MAX_GENERATOR_IMAGES)
    }))
  }

  // ---------- Arquivo ----------

  // Ler, mudar e entrar na fila de gravação acontecem de uma vez, sem esperar nada no meio: duas
  // mudanças seguidas nunca se apagam.
  private updateNode<T extends SavedNode['data']>(workspaceId: string, nodeId: string, type: SavedNode['type'], patch: (data: T) => T): Promise<void> {
    const ws = this.deps.read(workspaceId)
    if (!ws?.nodes.some((node) => node.id === nodeId && node.type === type)) return Promise.reject(new Error(t('bus.nodeGone')))
    return this.save(workspaceId, { ...ws, nodes: ws.nodes.map((node) => (node.id === nodeId ? { ...node, data: patch(node.data as T) } : node)) })
  }

  private removeNode(workspaceId: string, nodeId: string): Promise<void> {
    const ws = this.deps.read(workspaceId)
    if (!ws) return Promise.resolve()
    return this.save(workspaceId, {
      ...ws,
      nodes: ws.nodes.filter((node) => node.id !== nodeId),
      edges: ws.edges.filter((edge) => edge.source !== nodeId && edge.target !== nodeId)
    })
  }

  private async save(workspaceId: string, ws: WorkspaceFile): Promise<void> {
    const written = this.deps.write(workspaceId, ws)
    // Na tela, quem conta ao bus o que existe é a interface (ela pode estar um passo à frente do arquivo)
    if (!this.isOnScreen(workspaceId)) this.register(workspaceId, ws)
    try {
      await written
    } catch (err) {
      // Não gravou: os agentes voltam a ver o que está no disco
      const saved = this.isOnScreen(workspaceId) ? null : this.deps.read(workspaceId)
      if (saved) this.register(workspaceId, saved)
      throw err
    }
  }

  private register(workspaceId: string, ws: WorkspaceFile): void {
    this.deps.register(workspaceId, structuredClone(buildTopology(ws.nodes, ws.edges, this.deps.roles())))
  }
}

export const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))
