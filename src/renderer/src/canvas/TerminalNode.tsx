import { memo, useState } from 'react'
import { NodeResizer, useReactFlow, useStore, type NodeProps } from '@xyflow/react'
import { AGENT_LABELS, HOST_LABELS, type TerminalHost } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { TerminalView } from '../terminal/TerminalView'
import { useWorkspace, wasCreatedThisSession, type AppNode, type TerminalFlowNode } from '../store/workspace'
import { EditableTitle } from './EditableTitle'
import { NodeHandles } from './NodeHandles'
import { ModelChip } from './ModelChip'
import { RoleChip } from './RoleChip'
import { confirmRemove, focusNode } from './actions'

// Abaixo deste zoom o texto do terminal fica ilegível: o nó vira um cartão
export const CARD_ZOOM = 0.45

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
  const hasDraft = useWorkspace((s) => Boolean(s.drafts[id]))
  const fontSize = useWorkspace((s) => s.prefs.terminalFontSize)
  const roleName = useWorkspace((s) => s.roles.find((r) => r.id === data.roleId)?.name)
  // OpenCode e Freebuff retomam "a última conversa da pasta": com outro agente do mesmo tipo
  // na mesma pasta, os dois pegariam a mesma. Aí cada um começa do zero.
  const sharesFolder = useWorkspace((s) =>
    s.nodes.some((n) => n.id !== id && n.type === 'terminal' && n.data.kind === data.kind && n.data.cwd === data.cwd)
  )
  const isCard = useStore((s) => s.transform[2] < CARD_ZOOM)
  const { renameNode, removeNodes, setTerminalRole, setTerminalModel, clearAttention, openComposer } =
    useWorkspace.getState()
  const agent = AGENT_STYLE[data.kind]

  // Cada reinício monta um TerminalView novo com o mesmo id de processo
  const [generation, setGeneration] = useState(0)
  const [exited, setExited] = useState(false)
  // Papel e modelo com que o processo atual foi iniciado
  const [spawnedRoleId, setSpawnedRoleId] = useState(data.roleId)
  const [spawnedModel, setSpawnedModel] = useState(data.model)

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

  const state = exited ? 'off' : attention ? 'attention' : status === 'working' ? 'working' : 'idle'
  const stateLabel = { off: 'Encerrado', attention: 'Esperando você', working: 'Trabalhando…', idle: 'Parado' }[state]

  return (
    <div
      className={`term-node${selected ? ' is-selected' : ''}${attention ? ' needs-attention' : ''}`}
      style={{ '--agent-color': agent.color } as React.CSSProperties}
      onMouseDown={() => clearAttention(id)}
    >
      <NodeResizer
        minWidth={360}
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
        <span className="kind-chip">
          <span className="kind-chip__glyph">{agent.glyph}</span>
          {AGENT_LABELS[data.kind]}
        </span>
        {data.host && data.host.type !== 'local' && (
          <span className="host-chip" title={hostDescription(data.host)}>
            {HOST_LABELS[data.host.type]}
          </span>
        )}
        {data.kind === 'claude' && (!data.host || data.host.type === 'local') && (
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
        {data.cwd && (
          <span className="node-cwd" title={data.cwd}>
            {folderName(data.cwd)}
          </span>
        )}
        <span className="node-spacer" />
        <button
          className={`icon-button nodrag${hasDraft ? ' icon-button--marked' : ''}`}
          title={hasDraft ? 'Prompt Composer (há um rascunho) · Ctrl+Shift+Espaço' : 'Prompt Composer · Ctrl+Shift+Espaço'}
          onClick={() => openComposer(id)}
        >
          ✎
        </button>
        <button className="icon-button nodrag" title="Reiniciar" onClick={restart}>
          ↻
        </button>
        <button className="icon-button icon-button--danger nodrag" title="Fechar terminal" onClick={close}>
          ×
        </button>
      </header>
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
        autoFocus={generation > 0}
        onExit={() => setExited(true)}
        onFocus={() => clearAttention(id)}
      />
      {isCard && (
        <AgentCard
          id={id}
          title={data.title}
          glyph={agent.glyph}
          subtitle={[AGENT_LABELS[data.kind], roleName].filter(Boolean).join(' · ')}
          state={state}
          stateLabel={stateLabel}
          onOpen={() => focusNode(rf, id)}
        />
      )}
    </div>
  )
})

// Com o canvas afastado, o terminal vira um cartão legível: nome, tipo, estado e a última
// mensagem trocada pelo SpacePart. O tamanho do texto compensa o zoom (ver --canvas-zoom).
function AgentCard({
  id,
  title,
  glyph,
  subtitle,
  state,
  stateLabel,
  onOpen
}: {
  id: string
  title: string
  glyph: string
  subtitle: string
  state: string
  stateLabel: string
  onOpen(): void
}): React.JSX.Element {
  const last = useWorkspace((s) => s.activity.find((a) => a.from === id || a.to === id))
  return (
    <div className={`agent-card agent-card--${state}`} onDoubleClick={onOpen} title="Duplo clique para abrir">
      <div className="agent-card__glyph">{glyph}</div>
      <div className="agent-card__title">{title}</div>
      <div className="agent-card__subtitle">{subtitle}</div>
      <div className="agent-card__state">
        <span className={`status-dot status-dot--${state}`} />
        {stateLabel}
      </div>
      {last && (
        <div className="agent-card__last">
          {last.from === id ? `→ ${last.toTitle}` : `${last.fromTitle} →`} {last.summary}
        </div>
      )}
    </div>
  )
}
