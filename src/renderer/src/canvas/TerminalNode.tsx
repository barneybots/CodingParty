import { memo, useEffect, useState } from 'react'
import { NodeResizer, useReactFlow, type NodeProps } from '@xyflow/react'
import { AGENT_LABELS, BYPASS_FLAGS, HOST_LABELS, type TerminalHost } from '@shared/ipc'
import { AGENT_STYLE, MIN_COLS, minWidthFor } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon } from '../components/Icon'
import { ChatView } from '../terminal/ChatView'
import { TerminalView } from '../terminal/TerminalView'
import { nodeSize, openElsewhere, useWorkspace, waitingImage, wasCreatedThisSession, type AppNode, type TerminalFlowNode } from '../store/workspace'
import { EditableTitle } from './EditableTitle'
import { NodeHandles } from './NodeHandles'
import { NodeMenu } from './NodeMenu'
import { ModelChip } from './ModelChip'
import { RoleChip } from './RoleChip'
import { confirmRemove, focusNode, openFocus } from './actions'
import { closeMesa } from './MesaView'
import { askConfirm } from '../dialogs/ConfirmDialog'
import { useT } from '../i18n'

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

// Por quanto tempo a etiqueta do mapa afastado mostra a última mensagem do agente
const TAG_ACTIVITY_MS = 30 * 60 * 1000

export const TerminalNode = memo(function TerminalNode({
  id,
  data,
  selected
}: NodeProps<TerminalFlowNode>): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
  const { t } = useT()
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const status = useWorkspace((s) => s.status[id])
  const attention = useWorkspace((s) => s.attention[id] === true)
  const stopReason = useWorkspace((s) => s.stopReason[id])
  // Pediu uma imagem e espera o gerador
  const onImage = useWorkspace((s) => waitingImage(s.generating, id))
  const hasDraft = useWorkspace((s) => Boolean(s.drafts[id]))
  // Última mensagem que passou por este agente (aparece na etiqueta do mapa afastado)
  const lastActivity = useWorkspace((s) => s.activity.find((a) => a.from === id || a.to === id))
  const fontSize = useWorkspace((s) => s.prefs.terminalFontSize)
  const fontFamily = useWorkspace((s) => s.prefs.terminalFont)
  // Aberto grande no modo foco ou na mesa: aqui fica só um aviso
  const away = useWorkspace((s) => openElsewhere(s, id))
  const isFocused = away !== null
  // OpenCode e Freebuff retomam "a última conversa da pasta": com outro agente do mesmo tipo
  // na mesma pasta, os dois pegariam a mesma. Aí cada um começa do zero.
  const sharesFolder = useWorkspace((s) =>
    s.nodes.some((n) => n.id !== id && n.type === 'terminal' && n.data.kind === data.kind && n.data.cwd === data.cwd)
  )
  const { renameNode, removeNodes, setTerminalRole, setTerminalModel, setNodeWidth, setFocused, clearAttention, openComposer } =
    useWorkspace.getState()
  const agent = AGENT_STYLE[data.kind]
  const isLocal = !data.host || data.host.type === 'local'

  // Cada reinício monta um TerminalView novo com o mesmo id de processo
  const [generation, setGeneration] = useState(0)
  const [exited, setExited] = useState(false)
  const epoch = useWorkspace((s) => s.terminalEpochs[id])
  useEffect(() => setExited(false), [epoch])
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

  const close = async (): Promise<void> => {
    if (await confirmRemove([id])) removeNodes([id])
  }

  // Alarga o nó o bastante para as colunas que o agente pede (proporção da largura atual)
  const widen = (): void => {
    const node = rf.getNode(id)
    if (!node || !cols) return
    const width = nodeSize(node).width
    setNodeWidth(id, Math.max(minWidthFor(data.kind, fontSize), Math.ceil((width * minCols) / cols) + 12))
  }

  const hasRoutine = useWorkspace((s) => s.routines.some((r) => r.targetId === id && !r.paused))
  const unloaded = data.unloaded === true
  const state = exited || unloaded ? 'off' : status === 'working' ? 'working' : onImage ? 'image' : attention ? 'attention' : 'idle'
  const stateLabel = {
    off: t(unloaded ? 'canvas.state.unloaded' : 'canvas.state.exited'),
    attention: t(stopReason === 'done' ? 'canvas.state.done' : 'canvas.state.waiting'),
    working: t('canvas.state.working'),
    image: t('canvas.state.image'),
    idle: t(stopReason === 'done' ? 'canvas.state.done' : 'canvas.state.idle')
  }[state]

  return (
    <>
      {/* Etiqueta em tamanho de tela acima do nó, para ler nome e estado com o mapa afastado
          (fora do .term-node, que corta o que passa da borda) */}
      <div className={`node-tag node-tag--${state}`} style={{ '--agent-color': agent.color } as React.CSSProperties} aria-hidden="true">
        <span className={`status-dot status-dot--${state}`} />
        <AgentGlyph kind={data.kind} className="node-tag__glyph" />
        <span className="node-tag__title">{data.title}</span>
        <span className="node-tag__state">{stateLabel}</span>
        {lastActivity && Date.now() - lastActivity.at < TAG_ACTIVITY_MS && (
          <span className="node-tag__last">
            {lastActivity.from === id ? `→ ${lastActivity.toTitle}` : lastActivity.fromTitle}: {lastActivity.summary}
          </span>
        )}
      </div>
      <div
        className={`term-node term-node--${state}${selected ? ' is-selected' : ''}${attention ? ' needs-attention' : ''}${status === 'working' && !exited ? ' is-working' : ''}`}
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
          <span className="node-glyph" title={AGENT_LABELS[data.kind]}>
            <AgentGlyph kind={data.kind} size={14} />
          </span>
          <EditableTitle className="node-title" value={data.title} onChange={(title) => renameNode(id, title)} />
          {/* Detalhes discretos depois do nome: modelo, papel, máquina e pasta (somem se faltar espaço) */}
          <span className="node-meta">
            {data.bypass && (
              <span className="host-chip host-chip--bypass" title={t('canvas.terminal.bypassHint')}>
                bypass
              </span>
            )}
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
            {data.cwd && (
              <span className="node-cwd" title={data.cwd}>
                {folderName(data.cwd)}
              </span>
            )}
          </span>
          {hasRoutine && (
            <button className="routine-chip nodrag" title={t('canvas.terminal.routineHint')} onClick={() => useWorkspace.getState().setRoutinesDialogOpen(true)}>
              <Icon name="clock" size={13} />
            </button>
          )}
          {narrow && (
            <button
              className="narrow-chip nodrag"
              title={t('canvas.terminal.narrowHint', { agent: AGENT_LABELS[data.kind], min: minCols, cols: cols ?? 0 })}
              onClick={widen}
            >
              <Icon name="expand" size={13} />
            </button>
          )}
          <span className="node-spacer" />
          {canChat && (
            <button
              className={`icon-button nodrag${chatting ? ' is-open' : ''}`}
              title={t(chatting ? 'canvas.backToTerminal' : 'canvas.terminal.viewChat')}
              onClick={() => setView(chatting ? 'terminal' : 'chat')}
            >
              <Icon name={chatting ? 'terminal' : 'chat'} size={15} />
            </button>
          )}
          <button
            className={`icon-button nodrag${hasDraft ? ' icon-button--marked' : ''}`}
            title={t(hasDraft ? 'canvas.terminal.composerDraft' : 'canvas.composerTitle')}
            onClick={() => openComposer(id)}
          >
            <Icon name="pencil" size={15} />
          </button>
          <button
            className={`icon-button nodrag${isFocused ? ' is-open' : ''}`}
            title={t(isFocused ? 'canvas.backToCanvas' : 'canvas.terminal.openFocus')}
            onClick={() => (away === 'mesa' ? closeMesa() : isFocused ? setFocused(null) : openFocus(id))}
          >
            <Icon name="focus" size={15} />
          </button>
          <NodeMenu
            items={[
              { label: t('canvas.terminal.menuOpenLarge'), icon: 'focus', hint: 'Ctrl+Shift+F', onClick: () => openFocus(id) },
              { label: t('canvas.terminal.menuZoom'), icon: 'target', hint: 'Ctrl+Shift+1', onClick: () => focusNode(rf, id) },
              { label: t('canvas.terminal.menuRestart'), icon: 'restart', onClick: restart },
              ...(BYPASS_FLAGS[data.kind] && isLocal
                ? [
                    {
                      label: t(data.bypass ? 'canvas.terminal.menuBypassOff' : 'canvas.terminal.menuBypassOn'),
                      icon: 'shield' as const,
                      onClick: async () => {
                        if (!data.bypass && !(await askConfirm({ title: t('canvas.terminal.bypassConfirmTitle', { name: data.title }), message: t('canvas.terminal.bypassConfirmMessage'), confirm: t('canvas.terminal.bypassConfirm'), danger: true, icon: 'shield' }))) return
                        useWorkspace.getState().setTerminalBypass(id, !data.bypass)
                        restart()
                      }
                    }
                  ]
                : []),
              unloaded
                ? { label: t('canvas.reload'), icon: 'power', onClick: () => useWorkspace.getState().setUnloaded([id], false) }
                : { label: t('canvas.terminal.menuUnload'), icon: 'power', onClick: () => useWorkspace.getState().setUnloaded([id], true) },
              null,
              ...(data.cwd && isLocal
                ? [
                    { label: t('canvas.openFolder'), icon: 'folder' as const, onClick: () => window.spacepart.openFolder(data.cwd) },
                    { label: t('canvas.copyPath'), icon: 'copy' as const, onClick: () => window.spacepart.clipboard.writeText(data.cwd) },
                    null
                  ]
                : []),
              { label: t('canvas.terminal.close'), icon: 'close', danger: true, onClick: close }
            ]}
          />
        </header>
        {isFocused ? (
          <div className="term-node__away">
            <Icon name={away === 'mesa' ? 'mesa' : 'focus'} size={28} />
            <span>{t(away === 'mesa' ? 'canvas.terminal.awayMesa' : 'canvas.terminal.awayFocus')}</span>
            <button className="button nodrag" onClick={() => (away === 'mesa' ? closeMesa() : setFocused(null))}>
              {t('canvas.terminal.bringBack')}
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
            resume={generation === 0 && !wasCreatedThisSession(id) && (data.kind === 'claude' || data.kind === 'opencode' || !sharesFolder)}
            sharesFolder={sharesFolder}
            bypass={data.bypass === true}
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
      </div>
    </>
  )
})
