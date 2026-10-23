import { memo, useState } from 'react'
import { NodeResizer, useReactFlow, type NodeProps } from '@xyflow/react'
import { AGENT_LABELS, HOST_LABELS, type TerminalHost } from '@shared/ipc'
import { TerminalView } from '../terminal/TerminalView'
import { useWorkspace, wasCreatedThisSession, type AppNode, type TerminalFlowNode } from '../store/workspace'
import { EditableTitle } from './EditableTitle'
import { NodeHandles } from './NodeHandles'
import { RoleChip } from './RoleChip'
import { confirmRemove, focusNode } from './actions'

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
  // OpenCode e Freebuff retomam "a última conversa da pasta": com outro agente do mesmo tipo
  // na mesma pasta, os dois pegariam a mesma. Aí cada um começa do zero.
  const sharesFolder = useWorkspace((s) =>
    s.nodes.some((n) => n.id !== id && n.type === 'terminal' && n.data.kind === data.kind && n.data.cwd === data.cwd)
  )
  const { renameNode, removeNodes, setTerminalRole, clearAttention, openComposer } = useWorkspace.getState()

  // Cada reinício monta um TerminalView novo com o mesmo id de processo
  const [generation, setGeneration] = useState(0)
  const [exited, setExited] = useState(false)
  // Papel com que o processo atual foi iniciado
  const [spawnedRoleId, setSpawnedRoleId] = useState(data.roleId)

  const restart = (): void => {
    window.spacepart.pty.kill(id)
    setExited(false)
    setSpawnedRoleId(data.roleId)
    setGeneration((g) => g + 1)
  }

  const close = (): void => {
    if (confirmRemove([id])) removeNodes([id])
  }

  const dotClass = exited
    ? 'status-dot--off'
    : attention
      ? 'status-dot--attention'
      : status === 'working'
        ? 'status-dot--working'
        : ''

  return (
    <div
      className={`term-node${selected ? ' is-selected' : ''}${attention ? ' needs-attention' : ''}`}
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
        <span
          className={`status-dot ${dotClass}`}
          title={exited ? 'Encerrado' : attention ? 'Parou: pode estar esperando você' : status === 'working' ? 'Trabalhando' : 'Parado'}
        />
        <EditableTitle className="node-title" value={data.title} onChange={(t) => renameNode(id, t)} />
        <span className="kind-chip">{AGENT_LABELS[data.kind]}</span>
        {data.host && data.host.type !== 'local' && (
          <span className="host-chip" title={hostDescription(data.host)}>
            {HOST_LABELS[data.host.type]}
          </span>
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
        // Ao reabrir o app, continua a conversa; terminal novo ou reiniciado começa do zero
        resume={generation === 0 && !wasCreatedThisSession(id) && (data.kind === 'claude' || !sharesFolder)}
        fontSize={fontSize}
        autoFocus={generation > 0}
        onExit={() => setExited(true)}
        onFocus={() => clearAttention(id)}
      />
    </div>
  )
})
