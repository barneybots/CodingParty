import { useReactFlow } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { AGENT_LABELS, CLAUDE_MODELS, type AgentUsage } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon } from '../components/Icon'
import { useWorkspace, type AppNode, type TerminalFlowNode } from '../store/workspace'
import { focusTerminal } from './actions'
import { PanelTabs } from './PanelTabs'

// Papéis que deveriam só coordenar (o trabalho braçal fica com os executores)
const COORDINATOR_ROLES = new Set(['cerebro', 'lider', 'regente'])
// A partir de quantas edições/comandos em 15 minutos o coordenador está "pondo a mão na massa"
const HANDS_ON_ALERT = 3
const NEAR_LIMIT = 80

const fmt = (tokens: number): string =>
  tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1).replace('.', ',')} mi` : tokens >= 1000 ? `${Math.round(tokens / 1000)} mil` : String(tokens)

// Quanto do contexto cada agente já usou e avisos para economizar: quem coordena e está
// fazendo trabalho braçal, quem está perto do limite e coordenador num modelo caro.
export function EconomyPanel(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.sidePanel === 'economy')
  const rf = useReactFlow<AppNode>()
  // Shells não têm consumo; os demais aparecem (medidos ou não)
  const terminals = useWorkspace(
    useShallow((s) => s.nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal' && (n.data.kind !== 'shell' || Boolean(s.usage[n.id]))))
  )
  const usage = useWorkspace((s) => s.usage)
  const roles = useWorkspace((s) => s.roles)
  if (!open) return null

  const isCoordinator = (t: TerminalFlowNode): boolean =>
    COORDINATOR_ROLES.has(t.data.roleId ?? '') || Boolean(roles.find((r) => r.id === t.data.roleId)?.coordinatorOnly)
  const measured = terminals.filter((t) => usage[t.id])
  const unmeasured = terminals.filter((t) => !usage[t.id])
  const sorted = [...measured].sort((a, b) => usage[b.id].tokens - usage[a.id].tokens)
  const total = measured.reduce((sum, t) => sum + usage[t.id].tokens, 0)

  const alerts: { id: string; level: 'warn' | 'tip'; text: string }[] = []
  for (const t of terminals) {
    const u: AgentUsage | undefined = usage[t.id]
    const role = roles.find((r) => r.id === t.data.roleId)
    if (u && isCoordinator(t) && (u.handsOn ?? 0) >= HANDS_ON_ALERT) {
      alerts.push({
        id: t.id,
        level: 'warn',
        text: `${t.data.title} (${role?.name ?? 'coordenador'}) editou arquivos ou rodou comandos ${u.handsOn} vezes nos últimos 15 minutos. Para economizar, passe esse trabalho a um executor, ou use o papel Cérebro, que trava isso.`
      })
    }
    if (u && u.percent >= NEAR_LIMIT) {
      alerts.push({
        id: t.id,
        level: 'warn',
        text: `${t.data.title} já usa ${u.percent}% do contexto. Perto do limite, o agente resume a conversa e esquece detalhes: vale registrar o andamento numa nota e reiniciar (↻).`
      })
    }
    if (t.data.kind === 'claude' && t.data.model === 'opus' && isCoordinator(t)) {
      alerts.push({ id: t.id, level: 'tip', text: `${t.data.title} coordena com o Opus, o modelo que mais gasta. Para coordenar, o Sonnet costuma bastar.` })
    }
  }

  return (
    <aside className="activity economy-panel">
      <PanelTabs />
      <header className="activity__header">
        <Icon name="gauge" />
        <span className="activity__title">Economia</span>
        <span className="activity__count">{fmt(total)} tokens em uso</span>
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
            O consumo aparece quando um Claude Code ou um OpenCode responde. Freebuff e Codex não mostram quanto usam.
          </p>
        )}
        {sorted.map((t) => {
          const u = usage[t.id]
          const level = u.percent >= NEAR_LIMIT ? 'high' : u.percent >= 50 ? 'mid' : 'low'
          const model = t.data.kind === 'claude' ? CLAUDE_MODELS.find((m) => m.id === t.data.model && m.id)?.label : undefined
          return (
            <button
              key={t.id}
              className="economy-row"
              style={{ '--agent-color': AGENT_STYLE[t.data.kind].color } as React.CSSProperties}
              onClick={() => focusTerminal(rf, t.id)}
              title="Clique para ir até ele"
            >
              <span className="economy-row__head">
                <AgentGlyph kind={t.data.kind} size={13} className="economy-row__glyph" />
                <span className="economy-row__name">{t.data.title}</span>
                <span className="economy-row__meta">{[AGENT_LABELS[t.data.kind], model].filter(Boolean).join(' · ')}</span>
                <span className="economy-row__tokens">
                  {fmt(u.tokens)} · {u.percent}%
                </span>
              </span>
              <span className="economy-bar">
                <span className={`economy-bar__fill economy-bar__fill--${level}`} style={{ width: `${Math.max(2, u.percent)}%` }} />
              </span>
              {(u.handsOn ?? 0) > 0 && (
                <span className="economy-row__hands">
                  {u.handsOn} {u.handsOn === 1 ? 'edição ou comando' : 'edições ou comandos'} nos últimos 15 min
                </span>
              )}
            </button>
          )
        })}
        {unmeasured.length > 0 && (
          <p className="economy-panel__unmeasured">
            Sem medição ainda: {unmeasured.map((t) => t.data.title).join(', ')}
          </p>
        )}
      </div>
    </aside>
  )
}
