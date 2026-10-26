import { memo, useEffect, useState } from 'react'
import { NodeResizer, useReactFlow, useStore, type NodeProps } from '@xyflow/react'
import { AGENT_LABELS, CLAUDE_MODELS, HOST_LABELS, type ChatEntry, type TerminalHost } from '@shared/ipc'
import { AGENT_STYLE, MIN_COLS, minWidthFor } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon } from '../components/Icon'
import { ChatView } from '../terminal/ChatView'
import { TerminalView, terminalText } from '../terminal/TerminalView'
import { nodeSize, useWorkspace, waitingImage, wasCreatedThisSession, type AppNode, type TerminalFlowNode } from '../store/workspace'
import { useImage } from './useImage'
import { EditableTitle } from './EditableTitle'
import { NodeHandles } from './NodeHandles'
import { NodeMenu } from './NodeMenu'
import { ModelChip } from './ModelChip'
import { RoleChip } from './RoleChip'
import { confirmRemove, focusNode, openFocus } from './actions'

// Abaixo deste zoom o texto do terminal fica ilegível: o nó vira um cartão
export const CARD_ZOOM = 0.6

const folderName = (cwd: string): string => cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd

function hostDescription(host: TerminalHost): string {
  switch (host.type) {
    case 'wsl':
      return `WSL${host.distro ? ` (${host.distro})` : ''}`
    case 'ssh':
      return `SSH: ${host.target}`
    case 'docker':
      return `Docker: ${host.container}`
    default:
      return 'Windows'
  }
}

export const TerminalNode = memo(function TerminalNode({
  id,
  data,
  selected
}: NodeProps<TerminalFlowNode>): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const status = useWorkspace((s) => s.status[id])
  const attention = useWorkspace((s) => s.attention[id] === true)
  // Pediu uma imagem e espera o gerador
  const onImage = useWorkspace((s) => waitingImage(s.generating, id))
  const hasDraft = useWorkspace((s) => Boolean(s.drafts[id]))
  const fontSize = useWorkspace((s) => s.prefs.terminalFontSize)
  const fontFamily = useWorkspace((s) => s.prefs.terminalFont)
  const isFocused = useWorkspace((s) => s.focused === id)
  const roleName = useWorkspace((s) => s.roles.find((r) => r.id === data.roleId)?.name)
  // OpenCode e Freebuff retomam "a última conversa da pasta": com outro agente do mesmo tipo
  // na mesma pasta, os dois pegariam a mesma. Aí cada um começa do zero.
  const sharesFolder = useWorkspace((s) =>
    s.nodes.some((n) => n.id !== id && n.type === 'terminal' && n.data.kind === data.kind && n.data.cwd === data.cwd)
  )
  const isCard = useStore((s) => s.transform[2] < CARD_ZOOM)
  const { renameNode, removeNodes, setTerminalRole, setTerminalModel, setNodeWidth, setFocused, clearAttention, openComposer } =
    useWorkspace.getState()
  const agent = AGENT_STYLE[data.kind]
  const isLocal = !data.host || data.host.type === 'local'

  // Cada reinício monta um TerminalView novo com o mesmo id de processo
  const [generation, setGeneration] = useState(0)
  const [exited, setExited] = useState(false)
  // Papel e modelo com que o processo atual foi iniciado
  const [spawnedRoleId, setSpawnedRoleId] = useState(data.roleId)
  const [spawnedModel, setSpawnedModel] = useState(data.model)
  // Colunas que cabem hoje (para avisar quando o agente precisa de mais)
  const [cols, setCols] = useState<number>()
  // Claude Code no Windows tem a visão de conversa (lida da conversa que ele grava)
  const canChat = data.kind === 'claude' && isLocal
  const [view, setView] = useState<'terminal' | 'chat'>('terminal')
  const chatting = canChat && view === 'chat'
  const minCols = MIN_COLS[data.kind]
  const narrow = !isFocused && cols !== undefined && minCols > 0 && cols < minCols

  const restart = (): void => {
    window.spacepart.pty.kill(id)
    setExited(false)
    setSpawnedRoleId(data.roleId)
    setSpawnedModel(data.model)
    setGeneration((g) => g + 1)
  }

  const close = (): void => {
    if (confirmRemove([id])) removeNodes([id])
  }

  // Alarga o nó o bastante para as colunas que o agente pede (proporção da largura atual)
  const widen = (): void => {
    const node = rf.getNode(id)
    if (!node || !cols) return
    const width = nodeSize(node).width
    setNodeWidth(id, Math.max(minWidthFor(data.kind, fontSize), Math.ceil((width * minCols) / cols) + 12))
  }

  const state = exited ? 'off' : status === 'working' ? 'working' : onImage ? 'image' : attention ? 'attention' : 'idle'
  const stateLabel = { off: 'Encerrado', attention: 'Esperando você', working: 'Trabalhando…', image: 'Esperando a imagem', idle: 'Parado' }[state]
  const modelLabel = data.kind === 'claude' ? CLAUDE_MODELS.find((m) => m.id === data.model && m.id)?.label : undefined

  return (
    <div
      className={`term-node${selected ? ' is-selected' : ''}${attention ? ' needs-attention' : ''}${status === 'working' && !exited ? ' is-working' : ''}`}
      style={{ '--agent-color': agent.color } as React.CSSProperties}
      onMouseDown={() => clearAttention(id)}
    >
      <NodeResizer
        minWidth={Math.max(360, Math.min(minWidthFor(data.kind, fontSize), 900))}
        minHeight={200}
        isVisible={selected}
        lineClassName="node-resize-line"
        handleClassName="node-resize-handle"
      />
      <NodeHandles />
      <header
        className="node-header node-drag"
        onDoubleClick={(e) => e.target === e.currentTarget && focusNode(rf, id)}
      >
        <span className={`status-dot status-dot--${state}`} title={stateLabel} />
        <EditableTitle className="node-title" value={data.title} onChange={(t) => renameNode(id, t)} />
        <span className="kind-chip" title={AGENT_LABELS[data.kind]}>
          <AgentGlyph kind={data.kind} size={12} />
          <span className="kind-chip__label">{AGENT_LABELS[data.kind]}</span>
        </span>
        {data.host && data.host.type !== 'local' && (
          <span className="host-chip" title={hostDescription(data.host)}>
            {HOST_LABELS[data.host.type]}
          </span>
        )}
        {data.kind === 'claude' && isLocal && (
          <ModelChip
            model={data.model}
            onChange={(model) => setTerminalModel(id, model)}
            pendingRestart={!exited && spawnedModel !== data.model}
          />
        )}
        {/* Papel só faz efeito em agentes; num shell, só aparece se já tiver um */}
        {(data.kind !== 'shell' || data.roleId) && (
          <RoleChip
            roleId={data.roleId}
            onChange={(roleId) => setTerminalRole(id, roleId)}
            pendingRestart={data.kind !== 'shell' && !exited && spawnedRoleId !== data.roleId}
          />
        )}
        {narrow && (
          <button
            className="narrow-chip nodrag"
            title={`${AGENT_LABELS[data.kind]} precisa de ${minCols} colunas e aqui cabem ${cols}: a tela dele pode embaralhar. Clique para alargar.`}
            onClick={widen}
          >
            ↔ estreito
          </button>
        )}
        {data.cwd && (
          <span className="node-cwd" title={data.cwd}>
            {folderName(data.cwd)}
          </span>
        )}
        <span className="node-spacer" />
        {canChat && (
          <button
            className={`icon-button nodrag${chatting ? ' is-open' : ''}`}
            title={chatting ? 'Voltar ao terminal' : 'Ver como conversa (respostas formatadas)'}
            onClick={() => setView(chatting ? 'terminal' : 'chat')}
          >
            <Icon name={chatting ? 'terminal' : 'chat'} size={15} />
          </button>
        )}
        <button
          className={`icon-button nodrag${hasDraft ? ' icon-button--marked' : ''}`}
          title={hasDraft ? 'Prompt Composer (há um rascunho) · Ctrl+Shift+Espaço' : 'Prompt Composer · Ctrl+Shift+Espaço'}
          onClick={() => openComposer(id)}
        >
          <Icon name="pencil" size={15} />
        </button>
        <button
          className={`icon-button nodrag${isFocused ? ' is-open' : ''}`}
          title={isFocused ? 'Voltar ao canvas · Ctrl+Shift+F' : 'Abrir grande (modo foco) · Ctrl+Shift+F'}
          onClick={() => (isFocused ? setFocused(null) : openFocus(id))}
        >
          <Icon name="focus" size={15} />
        </button>
        <NodeMenu
          items={[
            { label: 'Abrir grande', icon: 'focus', hint: 'Ctrl+Shift+F', onClick: () => openFocus(id) },
            { label: 'Zoom 100% aqui', icon: 'target', hint: 'Ctrl+Shift+1', onClick: () => focusNode(rf, id) },
            { label: 'Reiniciar', icon: 'restart', onClick: restart },
            null,
            ...(data.cwd && isLocal
              ? [
                  { label: 'Abrir a pasta', icon: 'folder' as const, onClick: () => window.spacepart.openFolder(data.cwd) },
                  { label: 'Copiar o caminho', icon: 'copy' as const, onClick: () => window.spacepart.clipboard.writeText(data.cwd) },
                  null
                ]
              : []),
            { label: 'Fechar terminal', icon: 'close', danger: true, onClick: close }
          ]}
        />
      </header>
      {isFocused ? (
        <div className="term-node__away">
          <Icon name="focus" size={28} />
          <span>Aberto em modo foco</span>
          <button className="button nodrag" onClick={() => setFocused(null)}>
            Voltar para cá
          </button>
        </div>
      ) : (
        <TerminalView
          key={generation}
          id={id}
          workspaceId={workspaceId}
          kind={data.kind}
          cwd={data.cwd}
          roleId={data.roleId}
          host={data.host}
          model={data.model}
          // Ao reabrir o app, continua a conversa; terminal novo ou reiniciado começa do zero
          resume={generation === 0 && !wasCreatedThisSession(id) && (data.kind === 'claude' || !sharesFolder)}
          fontSize={fontSize}
          fontFamily={fontFamily}
          autoFocus={generation > 0}
          onExit={() => setExited(true)}
          onFocus={() => clearAttention(id)}
          onCols={setCols}
          hidden={chatting}
        />
      )}
      {!isFocused && chatting && <ChatView id={id} cwd={data.cwd} working={status === 'working'} />}
      {isCard && (
        <AgentCard
          id={id}
          title={data.title}
          kind={data.kind}
          subtitle={[AGENT_LABELS[data.kind], modelLabel, roleName].filter(Boolean).join(' · ')}
          state={state}
          stateLabel={stateLabel}
          live={!isFocused}
          chatCwd={canChat ? data.cwd : undefined}
          onOpen={() => openFocus(id)}
        />
      )}
    </div>
  )
})

// "há 3 min", atualizado sozinho
function useSince(since: number | undefined): string {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!since) return
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [since])
  if (!since) return ''
  const min = Math.floor((now - since) / 60_000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  return `há ${Math.floor(min / 60)} h`
}

// Uma linha do cartão: texto do agente, um pedido seu, uma ferramenta usada ou uma mensagem do SpacePart
interface CardLine {
  kind: 'text' | 'you' | 'tool' | 'spacepart'
  text: string
}

const CARD_LINES = 40
// Molduras, blocos e braille que os agentes desenham no terminal: no cartão viram espaço
const DRAWING = /[─-▟■-◿⠀-⣿-]/g

// Últimas linhas com texto do terminal, sem as molduras
function terminalLines(id: string): CardLine[] {
  const lines: CardLine[] = []
  for (const raw of terminalText(id, 160).split('\n')) {
    const text = raw.replace(DRAWING, ' ').replace(/\s{2,}/g, ' ').trim()
    if (!/[\p{L}\p{N}]/u.test(text) || lines.at(-1)?.text === text) continue
    lines.push({ kind: 'text', text })
  }
  return lines.slice(-CARD_LINES)
}

// Markdown simples vira texto corrido (títulos, negrito, código)
const plain = (s: string): string =>
  s
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`{1,3}/g, '')
    .replace(/^\s*[-*]\s+/gm, '• ')

// Conversa do Claude Code: seus pedidos, as respostas e as ferramentas, das mais antigas às mais novas
function chatLines(entries: ChatEntry[]): CardLine[] {
  const lines: CardLine[] = []
  for (const e of entries.slice(-14)) {
    if (e.role === 'tool') lines.push({ kind: 'tool', text: `· ${e.tool ?? 'ferramenta'}${e.text ? ` ${e.text}` : ''}`.slice(0, 160) })
    else if (e.role === 'user') lines.push({ kind: 'you', text: `› ${e.text.replace(/\s+/g, ' ').slice(0, 300)}` })
    else if (e.role === 'spacepart') lines.push({ kind: 'spacepart', text: e.text.replace(/\s+/g, ' ').slice(0, 300) })
    else for (const l of plain(e.text).split('\n')) if (l.trim()) lines.push({ kind: 'text', text: l.trim() })
  }
  return lines.slice(-CARD_LINES)
}

// O que o cartão mostra, lido de tempos em tempos enquanto ele aparece: a conversa (Claude Code
// no Windows) ou as últimas linhas do terminal
function useCardLines(id: string, enabled: boolean, chatCwd: string | undefined): CardLine[] {
  const [lines, setLines] = useState<CardLine[]>([])
  useEffect(() => {
    if (!enabled) return
    let alive = true
    const update = (next: CardLine[]): void => {
      // Só atualiza se mudou (evita redesenhar o cartão a cada leitura)
      if (alive) setLines((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    }
    const read = async (): Promise<void> => {
      if (chatCwd !== undefined) {
        const entries = await window.spacepart.pty.chat(id, chatCwd).catch(() => [])
        if (entries.length) return update(chatLines(entries))
      }
      update(terminalLines(id))
    }
    void read()
    const timer = setInterval(() => void read(), chatCwd !== undefined ? 3000 : 1500)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [id, enabled, chatCwd])
  return lines
}

// Miniatura de uma imagem gerada (na última atividade do cartão)
function CardImage({ path }: { path: string }): React.JSX.Element | null {
  const src = useImage(path, 160)
  return src ? <img className="agent-card__thumb" src={src} alt="" draggable={false} /> : null
}

// Com o canvas afastado, o terminal vira um cartão de leitura: nome, tipo e estado numa linha,
// a última coisa trocada pelo SpacePart e, no resto do espaço, o conteúdo em letra legível (a
// conversa do Claude Code ou as últimas linhas do terminal). O tamanho do texto compensa o zoom
// (ver --canvas-zoom). Arrasta como o cabeçalho; duplo clique abre grande.
function AgentCard({
  id,
  title,
  kind,
  subtitle,
  state,
  stateLabel,
  live,
  chatCwd,
  onOpen
}: {
  id: string
  title: string
  kind: TerminalFlowNode['data']['kind']
  subtitle: string
  state: string
  stateLabel: string
  live: boolean
  chatCwd?: string
  onOpen(): void
}): React.JSX.Element {
  const last = useWorkspace((s) => s.activity.find((a) => a.from === id || a.to === id))
  const since = useSince(useWorkspace((s) => s.statusSince[id]))
  const lines = useCardLines(id, live, chatCwd)
  return (
    <div className={`agent-card agent-card--${state} node-drag`} onDoubleClick={onOpen} title="Duplo clique para abrir grande">
      <div className="agent-card__bar">
        <AgentGlyph kind={kind} className="agent-card__glyph" />
        <div className="agent-card__title">{title}</div>
        <button className="agent-card__open nodrag" onClick={onOpen}>
          Abrir
        </button>
      </div>
      <div className="agent-card__meta">
        <span className="agent-card__state">
          <span className={`status-dot status-dot--${state}`} />
          {stateLabel}
          {since && state !== 'off' && <span className="agent-card__since">{since}</span>}
        </span>
        <span className="agent-card__subtitle">{subtitle}</span>
      </div>
      {last && (
        <div className="agent-card__last">
          {last.image && <CardImage path={last.image} />}
          <span>
            {last.from === id ? `→ ${last.toTitle}` : `${last.fromTitle} →`} {last.summary}
          </span>
        </div>
      )}
      <div className="agent-card__read">
        {lines.length === 0 ? (
          <div className="agent-card__empty">{live ? 'Nada no terminal ainda' : 'Aberto em modo foco'}</div>
        ) : (
          <div className="agent-card__lines">
            {lines.map((line, i) => (
              <div key={i} className={`agent-card__line agent-card__line--${line.kind}`}>
                {line.text}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
