import { memo, useEffect, useRef, useState } from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { AGENT_LABELS, CLAUDE_MODELS } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon } from '../components/Icon'
import { TerminalView } from '../terminal/TerminalView'
import { takePendingPrompt, takeReloading, useWorkspace, wasCreatedThisSession, type AppNode, type BandFlowNode, type TerminalFlowNode } from '../store/workspace'
import { closeMesa } from './MesaView'
import { EditableTitle } from './EditableTitle'
import { ModelChip } from './ModelChip'
import { NodeHandles } from './NodeHandles'
import { NodeMenu } from './NodeMenu'
import { RoleChip } from './RoleChip'
import { openFocus } from './actions'
import { useT } from '../i18n'
import type { Key } from '@shared/i18n'

type MemberState = 'attention' | 'working' | 'idle'
const STATE_LABEL: Record<MemberState, Key> = { attention: 'execution.band.state.attention', working: 'execution.band.state.working', idle: 'execution.band.state.idle' }

// Continuar a conversa ao reabrir o app (mesma regra dos terminais soltos)
function shouldResume(t: TerminalFlowNode, nodes: AppNode[]): boolean {
  if (wasCreatedThisSession(t.id)) return false
  const sharesFolder = nodes.some((n) => n.id !== t.id && n.type === 'terminal' && n.data.kind === t.data.kind && n.data.cwd === t.data.cwd)
  return t.data.kind === 'claude' || t.data.kind === 'opencode' || !sharesFolder
}

const sharesFolderOf = (t: TerminalFlowNode, nodes: AppNode[]): boolean =>
  nodes.some((n) => n.id !== t.id && n.type === 'terminal' && n.data.kind === t.data.kind && n.data.cwd === t.data.cwd)

// Banda: vários terminais num nó só. A lista mostra quem está trabalhando e quem espera você
// (quem coordena fica no topo); clicar num nome troca o terminal mostrado. Os membros continuam
// sendo terminais de verdade, cada um com o seu processo, e uma ligação com a banda vale para todos.
export const BandNode = memo(function BandNode({ id, data, selected }: NodeProps<BandFlowNode>): React.JSX.Element {
  const { t, tn } = useT()
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const fontSize = useWorkspace((s) => s.prefs.terminalFontSize)
  const fontFamily = useWorkspace((s) => s.prefs.terminalFont)
  const focused = useWorkspace((s) => s.focused)
  // Membros abertos na mesa também já têm tela
  const inMesa = useWorkspace(useShallow((s) => s.mesa?.ids ?? []))
  const members = useWorkspace(
    useShallow((s) =>
      data.members
        .map((m) => s.nodes.find((n): n is TerminalFlowNode => n.id === m && n.type === 'terminal'))
        .filter((n): n is TerminalFlowNode => Boolean(n))
    )
  )
  const states = useWorkspace(
    useShallow((s) => data.members.map((m): MemberState => (s.attention[m] ? 'attention' : s.status[m] === 'working' ? 'working' : 'idle')))
  )
  // Terminais soltos que podem entrar na banda
  const outside = useWorkspace(
    useShallow((s) => s.nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal' && !n.hidden))
  )
  const roles = useWorkspace((s) => s.roles)
  const { renameNode, setBandActive, addToBand, removeFromBand, dissolveBand, setTerminalRole, setTerminalModel, openComposer, clearAttention } =
    useWorkspace.getState()
  const active = members.find((m) => m.id === data.active) ?? members[0]
  const [generation, setGeneration] = useState(0)
  const working = states.filter((s) => s === 'working').length
  const waiting = states.filter((s) => s === 'attention').length

  // Os outros membros também precisam do processo rodando (recebem mensagens e tarefas),
  // mesmo sem aparecer: abre cada um uma vez, sem tela. Quem está em modo foco já tem tela.
  const started = useRef(new Set<string>())
  useEffect(() => {
    const nodes = useWorkspace.getState().nodes
    for (const m of members) {
      if (m.data.unloaded) {
        started.current.delete(m.id)
        continue
      }
      if (m.id === active?.id || m.id === focused || inMesa.includes(m.id) || started.current.has(m.id)) continue
      started.current.add(m.id)
      window.spacepart.pty.spawn({
        id: m.id,
        workspaceId,
        kind: m.data.kind,
        cwd: m.data.cwd,
        roleId: m.data.roleId,
        host: m.data.host,
        model: m.data.model,
        resume: takeReloading(m.id) || shouldResume(m, nodes),
        sharesFolder: sharesFolderOf(m, nodes),
        prompt: takePendingPrompt(m.id),
        bypass: m.data.bypass === true,
        cols: 110,
        rows: 32
      })
    }
  }, [members, active?.id, focused, inMesa, workspaceId])

  const restartActive = (): void => {
    if (!active) return
    window.spacepart.pty.kill(active.id)
    setGeneration((g) => g + 1)
  }

  const anyLoaded = members.some((m) => !m.data.unloaded)
  const memberIds = members.map((m) => m.id)

  const modelLabel = (term: TerminalFlowNode): string | undefined =>
    term.data.kind === 'claude' ? CLAUDE_MODELS.find((m) => m.id === term.data.model && m.id)?.label : undefined

  return (
    <div className={`band-node${selected ? ' is-selected' : ''}`}>
      <NodeResizer minWidth={620} minHeight={300} isVisible={selected} lineClassName="node-resize-line" handleClassName="node-resize-handle" />
      <NodeHandles />
      <header className="node-header node-drag">
        <Icon name="team" size={15} className="band-node__icon" />
        <EditableTitle className="node-title" value={data.title} onChange={(title) => renameNode(id, title)} />
        <span className="band-node__summary">
          {tn('common.agentCount', members.length)}
          {working > 0 && <span className="band-node__working">{t('execution.band.working', { n: working })}</span>}
          {waiting > 0 && <span className="band-node__waiting">{t('execution.band.waiting', { n: waiting })}</span>}
        </span>
        <span className="node-spacer" />
        <NodeMenu
          items={[
            ...outside.map((term) => ({ label: t('execution.band.add', { name: term.data.title }), icon: 'plus' as const, onClick: () => addToBand(id, term.id) })),
            ...(outside.length ? [null] : []),
            ...(active
              ? [
                  { label: t('execution.band.remove', { name: active.data.title }), icon: 'arrowRight' as const, onClick: () => removeFromBand(id, active.id) },
                  null
                ]
              : []),
            {
              label: anyLoaded ? t('execution.band.unload') : t('execution.band.reload'),
              icon: 'power' as const,
              onClick: () => useWorkspace.getState().setUnloaded(memberIds, anyLoaded)
            },
            null,
            { label: t('execution.band.dissolve'), icon: 'close' as const, danger: true, onClick: () => dissolveBand(id) }
          ]}
        />
      </header>
      <div className="band-node__body">
        <nav className="band-list nodrag nowheel" aria-label={t('execution.band.members')}>
          {members.map((m, i) => (
            <button
              key={m.id}
              className={`band-member band-member--${states[i]}${m.id === active?.id ? ' is-active' : ''}`}
              style={{ '--agent-color': AGENT_STYLE[m.data.kind].color } as React.CSSProperties}
              title={`${m.data.title} · ${AGENT_LABELS[m.data.kind]} · ${t(STATE_LABEL[states[i]])}`}
              onClick={() => setBandActive(id, m.id)}
              onDoubleClick={() => openFocus(m.id)}
            >
              <span className={`status-dot status-dot--${states[i]}`} />
              <AgentGlyph kind={m.data.kind} size={13} className="band-member__glyph" />
              <span className="band-member__text">
                <span className="band-member__name">{m.data.title}</span>
                <span className="band-member__meta">
                  {[roles.find((r) => r.id === m.data.roleId)?.name, modelLabel(m)].filter(Boolean).join(' · ') || AGENT_LABELS[m.data.kind]}
                </span>
              </span>
            </button>
          ))}
        </nav>
        {active && (
          <section className="band-node__stage" style={{ '--agent-color': AGENT_STYLE[active.data.kind].color } as React.CSSProperties}>
            <div className="band-node__bar">
              <span className="kind-chip">
                <AgentGlyph kind={active.data.kind} size={12} />
                <span className="kind-chip__label">{AGENT_LABELS[active.data.kind]}</span>
              </span>
              {active.data.kind === 'claude' && (!active.data.host || active.data.host.type === 'local') && (
                <ModelChip model={active.data.model} onChange={(model) => setTerminalModel(active.id, model)} />
              )}
              {active.data.kind !== 'shell' && <RoleChip roleId={active.data.roleId} onChange={(roleId) => setTerminalRole(active.id, roleId)} />}
              <span className="node-spacer" />
              <button className="icon-button nodrag" title={t('execution.band.composer')} onClick={() => openComposer(active.id)}>
                <Icon name="pencil" size={15} />
              </button>
              <button className="icon-button nodrag" title={t('execution.band.focus')} onClick={() => openFocus(active.id)}>
                <Icon name="focus" size={15} />
              </button>
              <button className="icon-button nodrag" title={t('execution.band.restart')} onClick={restartActive}>
                <Icon name="restart" size={15} />
              </button>
            </div>
            {focused === active.id || inMesa.includes(active.id) ? (
              <div className="term-node__away">
                <Icon name={focused === active.id ? 'focus' : 'mesa'} size={28} />
                <span>{focused === active.id ? t('execution.band.inFocus') : t('execution.band.inMesa')}</span>
                {focused !== active.id && (
                  <button className="button nodrag" onClick={closeMesa}>
                    {t('execution.band.bringBack')}
                  </button>
                )}
              </div>
            ) : (
              <TerminalView
                key={`${active.id}-${generation}`}
                id={active.id}
                workspaceId={workspaceId}
                kind={active.data.kind}
                cwd={active.data.cwd}
                roleId={active.data.roleId}
                host={active.data.host}
                model={active.data.model}
                resume={generation === 0 && shouldResume(active, useWorkspace.getState().nodes)}
                fontSize={fontSize}
                fontFamily={fontFamily}
                autoFocus={generation > 0}
                onFocus={() => clearAttention(active.id)}
              />
            )}
          </section>
        )}
      </div>
    </div>
  )
})
