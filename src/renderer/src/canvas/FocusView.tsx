import { useReactFlow } from '@xyflow/react'
import { AGENT_LABELS, CLAUDE_MODELS } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon } from '../components/Icon'
import { useWorkspace, type AppNode, type TerminalFlowNode } from '../store/workspace'
import { useState } from 'react'
import { ChatView } from '../terminal/ChatView'
import { TerminalView } from '../terminal/TerminalView'
import { focusNode } from './actions'
import { useT } from '../i18n'

// Modo foco: o terminal aberto grande, fora do zoom do canvas, onde dá para ler e digitar
// confortavelmente. Enquanto isso, o nó no canvas mostra só um aviso (o mesmo processo não
// pode estar em dois lugares). Fecha pelo botão ou com Ctrl+Shift+F; o Esc continua indo
// para o agente, que usa a tecla para interromper.
export function FocusView(): React.JSX.Element | null {
  const rf = useReactFlow<AppNode>()
  const { t } = useT()
  const focused = useWorkspace((s) => s.focused)
  const layout = useWorkspace((s) => s.focusLayout)
  const node = useWorkspace((s) => s.nodes.find((n): n is TerminalFlowNode => n.id === s.focused && n.type === 'terminal'))
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const fontSize = useWorkspace((s) => s.prefs.terminalFontSize)
  const fontFamily = useWorkspace((s) => s.prefs.terminalFont)
  const status = useWorkspace((s) => (focused ? s.status[focused] : undefined))
  const roleName = useWorkspace((s) => s.roles.find((r) => r.id === node?.data.roleId)?.name)
  const { setFocused, setFocusLayout, openComposer, clearAttention } = useWorkspace.getState()
  const [chat, setChat] = useState(false)
  if (!focused || !node) return null

  const { data } = node
  const agent = AGENT_STYLE[data.kind]
  const model = data.kind === 'claude' ? CLAUDE_MODELS.find((m) => m.id === data.model && m.id) : undefined
  const close = (): void => setFocused(null)
  const showOnCanvas = (): void => {
    close()
    setTimeout(() => focusNode(rf, node.id), 50)
  }

  // No modo painel o canvas continua usável ao lado: dá para acompanhar e abrir outros agentes
  return (
    <section
        className={`focus-view focus-view--${layout}`}
        style={{ '--agent-color': agent.color } as React.CSSProperties}
        aria-label={t('canvas.focus.aria', { title: data.title })}
      >
        <header className="focus-view__header">
          <span className={`status-dot status-dot--${status === 'working' ? 'working' : 'idle'}`} />
          <span className="focus-view__title">{data.title}</span>
          <span className="kind-chip">
            <AgentGlyph kind={data.kind} size={13} />
            {AGENT_LABELS[data.kind]}
          </span>
          {model && <span className="model-chip">{model.label}</span>}
          {roleName && <span className="focus-view__role">{roleName}</span>}
          {data.cwd && (
            <span className="node-cwd" title={data.cwd}>
              {data.cwd}
            </span>
          )}
          <span className="node-spacer" />
          {node.data.kind === 'claude' && (!node.data.host || node.data.host.type === 'local') && (
            <button className={`icon-button${chat ? ' is-open' : ''}`} title={t(chat ? 'canvas.backToTerminal' : 'canvas.focus.viewChat')} onClick={() => setChat((c) => !c)}>
              <Icon name={chat ? 'terminal' : 'chat'} size={15} />
            </button>
          )}
          <button className="icon-button" title={t('canvas.composerTitle')} onClick={() => openComposer(node.id)}>
            <Icon name="pencil" size={15} />
          </button>
          <button className="icon-button" title={t('canvas.focus.showOnCanvas')} onClick={showOnCanvas}>
            <Icon name="target" size={15} />
          </button>
          <button
            className="icon-button"
            title={t(layout === 'panel' ? 'canvas.focus.full' : 'canvas.focus.panel')}
            onClick={() => setFocusLayout(layout === 'panel' ? 'full' : 'panel')}
          >
            <Icon name={layout === 'panel' ? 'expand' : 'shrink'} size={15} />
          </button>
          <button className="icon-button" title={t('canvas.backToCanvas')} onClick={close}>
            <Icon name="close" size={15} />
          </button>
        </header>
        <TerminalView
          // Novo TerminalView a cada terminal aberto: o processo continua o mesmo e redesenha o histórico
          key={node.id}
          id={node.id}
          workspaceId={workspaceId}
          kind={data.kind}
          cwd={data.cwd}
          roleId={data.roleId}
          host={data.host}
          model={data.model}
          fontSize={fontSize}
          fontFamily={fontFamily}
          autoFocus
          onFocus={() => clearAttention(node.id)}
          hidden={chat && node.data.kind === 'claude'}
        />
        {chat && node.data.kind === 'claude' && <ChatView id={node.id} cwd={node.data.cwd} working={status === 'working'} />}
    </section>
  )
}
