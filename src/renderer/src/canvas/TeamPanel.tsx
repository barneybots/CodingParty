import { useReactFlow } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { AGENT_LABELS, CLAUDE_MODELS } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon } from '../components/Icon'
import { bandOrder, terminalsInside, useWorkspace, type AppNode, type TerminalFlowNode } from '../store/workspace'
import { focusTerminal, openFocus } from './actions'

// Gaveta à direita com todos os agentes do workspace, por banda e por grupo: estado, papel e
// modelo de cada um. Clicar leva até o agente; duplo clique abre grande.
export function TeamPanel(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.teamPanelOpen)
  const rf = useReactFlow<AppNode>()
  const nodes = useWorkspace(useShallow((s) => s.nodes.filter((n) => n.type === 'terminal' || n.type === 'band' || n.type === 'frame')))
  const status = useWorkspace((s) => s.status)
  const attention = useWorkspace((s) => s.attention)
  const roles = useWorkspace((s) => s.roles)
  if (!open) return null

  const terminals = nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal')
  const placed = new Set<string>()
  const sections: { title: string; kind: 'band' | 'group' | 'loose'; members: TerminalFlowNode[] }[] = []
  for (const n of nodes) {
    if (n.type !== 'band') continue
    const members = n.data.members.map((m) => terminals.find((t) => t.id === m)).filter((t): t is TerminalFlowNode => Boolean(t))
    members.forEach((m) => placed.add(m.id))
    sections.push({ title: n.data.title, kind: 'band', members: bandOrder(members, roles) })
  }
  for (const n of nodes) {
    if (n.type !== 'frame') continue
    const members = terminalsInside(n, terminals).filter((t) => !placed.has(t.id))
    if (!members.length) continue
    members.forEach((m) => placed.add(m.id))
    sections.push({ title: n.data.title, kind: 'group', members: bandOrder(members, roles) })
  }
  const loose = terminals.filter((t) => !placed.has(t.id))
  if (loose.length) sections.push({ title: 'Soltos no canvas', kind: 'loose', members: bandOrder(loose, roles) })

  const stateOf = (id: string): 'attention' | 'working' | 'idle' =>
    attention[id] ? 'attention' : status[id] === 'working' ? 'working' : 'idle'
  const working = terminals.filter((t) => stateOf(t.id) === 'working').length
  const waiting = terminals.filter((t) => stateOf(t.id) === 'attention').length

  return (
    <aside className="activity team-panel">
      <header className="activity__header">
        <Icon name="team" />
        <span className="activity__title">Equipe</span>
        <span className="activity__count">{terminals.length}</span>
        <span className="node-spacer" />
        <button className="icon-button" title="Fechar · Ctrl+Shift+E" onClick={() => useWorkspace.getState().setTeamPanelOpen(false)}>
          <Icon name="close" size={14} />
        </button>
      </header>
      <div className="team-panel__totals">
        <span className="team-panel__total team-panel__total--working">{working} trabalhando</span>
        <span className="team-panel__total team-panel__total--attention">{waiting} esperando você</span>
        <span className="team-panel__total">{terminals.length - working - waiting} parados</span>
      </div>
      <div className="activity__list">
        {terminals.length === 0 && <p className="activity__empty">Nenhum agente neste workspace ainda.</p>}
        {sections.map((sec) => (
          <section key={`${sec.kind}-${sec.title}`} className="team-panel__section">
            <h3 className="team-panel__heading">
              {sec.title}
              {sec.kind !== 'loose' && <span className="team-panel__tag">{sec.kind === 'band' ? 'banda' : 'grupo'}</span>}
            </h3>
            {sec.members.map((t) => {
              const state = stateOf(t.id)
              const role = roles.find((r) => r.id === t.data.roleId)?.name
              const model = t.data.kind === 'claude' ? CLAUDE_MODELS.find((m) => m.id === t.data.model && m.id)?.label : undefined
              return (
                <button
                  key={t.id}
                  className={`team-panel__agent team-panel__agent--${state}`}
                  style={{ '--agent-color': AGENT_STYLE[t.data.kind].color } as React.CSSProperties}
                  onClick={() => focusTerminal(rf, t.id)}
                  onDoubleClick={() => openFocus(t.id)}
                  title="Clique para ir até ele · duplo clique para abrir grande"
                >
                  <span className={`status-dot status-dot--${state}`} />
                  <AgentGlyph kind={t.data.kind} size={14} className="team-panel__glyph" />
                  <span className="team-panel__text">
                    <span className="team-panel__name">{t.data.title}</span>
                    <span className="team-panel__meta">{[AGENT_LABELS[t.data.kind], model, role].filter(Boolean).join(' · ')}</span>
                  </span>
                </button>
              )
            })}
          </section>
        ))}
      </div>
    </aside>
  )
}
