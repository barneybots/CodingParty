import { useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { AGENT_LABELS, CLAUDE_MODELS } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon } from '../components/Icon'
import { bandOrder, terminalsInside, useWorkspace, type AppNode, type TerminalFlowNode } from '../store/workspace'
import { focusTerminal, openFocus } from './actions'
import { openMesaForGroup } from './MesaView'
import { fold } from '../composer/mentions'
import { PanelTabs } from './PanelTabs'
import { useT } from '../i18n'

type Filter = 'all' | 'working' | 'attention' | 'idle'

// Gaveta à direita com todos os agentes do workspace, por banda e por grupo: estado, papel e
// modelo de cada um. Clicar leva até o agente; duplo clique abre grande. A busca e os totais
// (que também filtram) ajudam com muitos agentes; cada grupo abre inteiro na Mesa.
export function TeamPanel(): React.JSX.Element | null {
  const { t } = useT()
  const open = useWorkspace((s) => s.teamPanelOpen)
  const rf = useReactFlow<AppNode>()
  const nodes = useWorkspace(useShallow((s) => s.nodes.filter((n) => n.type === 'terminal' || n.type === 'band' || n.type === 'frame')))
  const status = useWorkspace((s) => s.status)
  const attention = useWorkspace((s) => s.attention)
  const roles = useWorkspace((s) => s.roles)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  if (!open) return null

  const terminals = nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal')
  const placed = new Set<string>()
  const sections: { id?: string; title: string; kind: 'band' | 'group' | 'loose'; members: TerminalFlowNode[] }[] = []
  for (const n of nodes) {
    if (n.type !== 'band') continue
    const members = n.data.members.map((m) => terminals.find((t) => t.id === m)).filter((t): t is TerminalFlowNode => Boolean(t))
    members.forEach((m) => placed.add(m.id))
    sections.push({ id: n.id, title: n.data.title, kind: 'band', members: bandOrder(members, roles) })
  }
  for (const n of nodes) {
    if (n.type !== 'frame') continue
    const members = terminalsInside(n, terminals).filter((t) => !placed.has(t.id))
    if (!members.length) continue
    members.forEach((m) => placed.add(m.id))
    sections.push({ id: n.id, title: n.data.title, kind: 'group', members: bandOrder(members, roles) })
  }
  const loose = terminals.filter((t) => !placed.has(t.id))
  if (loose.length) sections.push({ title: t('panels.looseOnCanvas'), kind: 'loose', members: bandOrder(loose, roles) })

  const stateOf = (id: string): 'attention' | 'working' | 'idle' =>
    attention[id] ? 'attention' : status[id] === 'working' ? 'working' : 'idle'
  const working = terminals.filter((t) => stateOf(t.id) === 'working').length
  const waiting = terminals.filter((t) => stateOf(t.id) === 'attention').length

  // Busca pelo nome, tipo, modelo ou papel (sem acento e sem maiúsculas)
  const needle = fold(query.trim())
  const matches = (t: TerminalFlowNode): boolean => {
    if (filter !== 'all' && stateOf(t.id) !== filter) return false
    if (!needle) return true
    const role = roles.find((r) => r.id === t.data.roleId)?.name ?? ''
    return fold(`${t.data.title} ${AGENT_LABELS[t.data.kind]} ${t.data.model ?? ''} ${role}`).includes(needle)
  }
  const shown = sections.map((sec) => ({ ...sec, members: sec.members.filter(matches) })).filter((sec) => sec.members.length)
  const toggle = (f: Filter): void => setFilter((current) => (current === f ? 'all' : f))
  const openSection = (sec: (typeof sections)[number]): void => {
    if (sec.kind === 'group' && sec.id) openMesaForGroup(sec.id)
    else useWorkspace.getState().openMesa(sec.members.map((m) => m.id), { title: sec.title })
  }

  return (
    <aside className="activity team-panel">
      <PanelTabs />
      <header className="activity__header">
        <Icon name="team" />
        <span className="activity__title">{t('panels.team')}</span>
        <span className="activity__count">{terminals.length}</span>
        <span className="node-spacer" />
      </header>
      <div className="team-panel__search">
        <Icon name="search" size={14} />
        <input
          className="team-panel__input"
          placeholder={t('panels.teamSearch')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
        />
      </div>
      <div className="team-panel__totals">
        <button
          className={`team-panel__total team-panel__total--working${filter === 'working' ? ' is-active' : ''}`}
          onClick={() => toggle('working')}
        >
          {t('panels.working', { n: working })}
        </button>
        <button
          className={`team-panel__total team-panel__total--attention${filter === 'attention' ? ' is-active' : ''}`}
          onClick={() => toggle('attention')}
        >
          {t('panels.waitingYou', { n: waiting })}
        </button>
        <button className={`team-panel__total${filter === 'idle' ? ' is-active' : ''}`} onClick={() => toggle('idle')}>
          {t('panels.idle', { n: terminals.length - working - waiting })}
        </button>
      </div>
      <div className="activity__list">
        {terminals.length === 0 && <p className="activity__empty">{t('panels.teamEmpty')}</p>}
        {terminals.length > 0 && shown.length === 0 && <p className="activity__empty">{t('panels.teamNoMatch')}</p>}
        {shown.map((sec) => (
          <section key={`${sec.kind}-${sec.id ?? sec.title}`} className="team-panel__section">
            <h3 className="team-panel__heading">
              {sec.title}
              {sec.kind !== 'loose' && <span className="team-panel__tag">{sec.kind === 'band' ? t('panels.tagBand') : t('panels.tagGroup')}</span>}
              <span className="node-spacer" />
              {sec.members.length > 1 && (
                <button className="team-panel__mesa" title={t('panels.openOnMesa')} onClick={() => openSection(sec)}>
                  <Icon name="mesa" size={13} /> {t('panels.mesa')}
                </button>
              )}
            </h3>
            {sec.members.map((term) => {
              const state = stateOf(term.id)
              const role = roles.find((r) => r.id === term.data.roleId)?.name
              const model = term.data.kind === 'claude' ? CLAUDE_MODELS.find((m) => m.id === term.data.model && m.id)?.label : undefined
              return (
                <button
                  key={term.id}
                  className={`team-panel__agent team-panel__agent--${state}`}
                  style={{ '--agent-color': AGENT_STYLE[term.data.kind].color } as React.CSSProperties}
                  onClick={() => focusTerminal(rf, term.id)}
                  onDoubleClick={() => openFocus(term.id)}
                  title={t('panels.agentHint')}
                >
                  <span className={`status-dot status-dot--${state}`} />
                  <AgentGlyph kind={term.data.kind} size={14} className="team-panel__glyph" />
                  <span className="team-panel__text">
                    <span className="team-panel__name">{term.data.title}</span>
                    <span className="team-panel__meta">{[AGENT_LABELS[term.data.kind], model, role].filter(Boolean).join(' · ')}</span>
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
