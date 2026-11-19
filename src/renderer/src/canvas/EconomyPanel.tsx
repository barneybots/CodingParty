import { useReactFlow } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { AGENT_LABELS, CLAUDE_MODELS, type AgentUsage } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon } from '../components/Icon'
import { useWorkspace, type AppNode, type TerminalFlowNode } from '../store/workspace'
import { focusTerminal } from './actions'
import { PanelTabs } from './PanelTabs'
import { useT } from '../i18n'
import { formatTokens } from './UsagePanel'

// Papéis que deveriam só coordenar (o trabalho braçal fica com os executores)
const COORDINATOR_ROLES = new Set(['cerebro', 'lider', 'regente'])
// A partir de quantas edições/comandos em 15 minutos o coordenador está "pondo a mão na massa"
const HANDS_ON_ALERT = 3
const NEAR_LIMIT = 80

// Quanto do contexto cada agente já usou e avisos para economizar: quem coordena e está
// fazendo trabalho braçal, quem está perto do limite e coordenador num modelo caro.
export function EconomyPanel(): React.JSX.Element | null {
  const tr = useT()
  const { t, tn } = tr
  const fmt = (tokens: number): string => formatTokens(tokens, tr)
  const open = useWorkspace((s) => s.sidePanel === 'economy')
  const rf = useReactFlow<AppNode>()
  // Shells não têm consumo; os demais aparecem (medidos ou não)
  const terminals = useWorkspace(
    useShallow((s) => s.nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal' && (n.data.kind !== 'shell' || Boolean(s.usage[n.id]))))
  )
  const usage = useWorkspace((s) => s.usage)
  const roles = useWorkspace((s) => s.roles)
  if (!open) return null

  const isCoordinator = (term: TerminalFlowNode): boolean =>
    COORDINATOR_ROLES.has(term.data.roleId ?? '') || Boolean(roles.find((r) => r.id === term.data.roleId)?.coordinatorOnly)
  const measured = terminals.filter((term) => usage[term.id])
  const unmeasured = terminals.filter((term) => !usage[term.id])
  const sorted = [...measured].sort((a, b) => usage[b.id].tokens - usage[a.id].tokens)
  const total = measured.reduce((sum, term) => sum + usage[term.id].tokens, 0)

  const alerts: { id: string; level: 'warn' | 'tip'; text: string }[] = []
  for (const term of terminals) {
    const u: AgentUsage | undefined = usage[term.id]
    const role = roles.find((r) => r.id === term.data.roleId)
    if (u && isCoordinator(term) && (u.handsOn ?? 0) >= HANDS_ON_ALERT) {
      alerts.push({
        id: term.id,
        level: 'warn',
        text: t('panels.alertHandsOn', { title: term.data.title, role: role?.name ?? t('panels.coordinator'), n: u.handsOn ?? 0 })
      })
    }
    if (u && u.percent >= NEAR_LIMIT) {
      alerts.push({
        id: term.id,
        level: 'warn',
        text: t('panels.alertNearLimit', { title: term.data.title, n: u.percent })
      })
    }
    if (term.data.kind === 'claude' && term.data.model === 'opus' && isCoordinator(term)) {
      alerts.push({ id: term.id, level: 'tip', text: t('panels.alertOpus', { title: term.data.title }) })
    }
  }

  return (
    <aside className="activity economy-panel">
      <PanelTabs />
      <header className="activity__header">
        <Icon name="gauge" />
        <span className="activity__title">{t('panels.economy')}</span>
        <span className="activity__count">{t('panels.tokensInUse', { n: fmt(total) })}</span>
      </header>
      <div className="activity__list">
        {alerts.length > 0 && (
          <section className="economy-panel__alerts">
            {alerts.map((a, i) => (
              <button key={i} className={`economy-alert economy-alert--${a.level}`} onClick={() => focusTerminal(rf, a.id)}>
                {a.text}
              </button>
            ))}
          </section>
        )}
        {sorted.length === 0 && (
          <p className="activity__empty">
            {t('panels.economyEmpty')}
          </p>
        )}
        {sorted.map((term) => {
          const u = usage[term.id]
          const level = u.percent >= NEAR_LIMIT ? 'high' : u.percent >= 50 ? 'mid' : 'low'
          const model = term.data.kind === 'claude' ? CLAUDE_MODELS.find((m) => m.id === term.data.model && m.id)?.label : undefined
          return (
            <button
              key={term.id}
              className="economy-row"
              style={{ '--agent-color': AGENT_STYLE[term.data.kind].color } as React.CSSProperties}
              onClick={() => focusTerminal(rf, term.id)}
              title={t('panels.clickToGo')}
            >
              <span className="economy-row__head">
                <AgentGlyph kind={term.data.kind} size={13} className="economy-row__glyph" />
                <span className="economy-row__name">{term.data.title}</span>
                <span className="economy-row__meta">{[AGENT_LABELS[term.data.kind], model].filter(Boolean).join(' · ')}</span>
                <span className="economy-row__tokens">
                  {fmt(u.tokens)} · {u.percent}%
                </span>
              </span>
              <span className="economy-bar">
                <span className={`economy-bar__fill economy-bar__fill--${level}`} style={{ width: `${Math.max(2, u.percent)}%` }} />
              </span>
              {(u.handsOn ?? 0) > 0 && (
                <span className="economy-row__hands">
                  {tn('panels.handsOn', u.handsOn ?? 0)}
                </span>
              )}
            </button>
          )
        })}
        {unmeasured.length > 0 && (
          <p className="economy-panel__unmeasured">
            {t('panels.unmeasured', { list: unmeasured.map((term) => term.data.title).join(', ') })}
          </p>
        )}
      </div>
    </aside>
  )
}
