import { useReactFlow } from '@xyflow/react'
import { Icon } from '../components/Icon'
import { useWorkspace, type ActivityEntry, type AppNode } from '../store/workspace'
import { focusNode, focusTerminal } from './actions'

const KIND_LABEL: Record<ActivityEntry['kind'], string> = {
  message: 'mensagem',
  note: 'nota',
  portal: 'portal',
  task: 'tarefa',
  composer: 'você'
}

const time = (at: number): string =>
  new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

// Gaveta à direita com o que passou entre os agentes: mensagens, notas escritas, ações em
// portals e o que você mandou pelo Composer. Clicar leva até quem recebeu.
export function ActivityPanel(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.activityOpen)
  const activity = useWorkspace((s) => s.activity)
  const nodes = useWorkspace((s) => s.nodes)
  const rf = useReactFlow<AppNode>()
  if (!open) return null

  const go = (e: ActivityEntry): void => {
    const target = nodes.find((n) => n.id === e.to)
    if (!target) return
    if (target.type === 'terminal') focusTerminal(rf, target.id)
    else focusNode(rf, target.id)
  }

  return (
    <aside className="activity">
      <header className="activity__header">
        <Icon name="activity" />
        <span className="activity__title">Atividade</span>
        <span className="activity__count">{activity.length}</span>
        <span className="node-spacer" />
        <button className="icon-button" title="Fechar · Ctrl+Shift+L" onClick={() => useWorkspace.getState().setActivityOpen(false)}>
          <Icon name="close" size={14} />
        </button>
      </header>
      <div className="activity__list">
        {activity.length === 0 && (
          <p className="activity__empty">
            Quando os agentes trocarem mensagens, escreverem em notas ou usarem portals, aparece aqui.
          </p>
        )}
        {activity.map((e) => (
          <button key={e.id} className={`activity__item activity__item--${e.kind}`} onClick={() => go(e)}>
            <span className="activity__meta">
              <span className="activity__kind">{KIND_LABEL[e.kind]}</span>
              <span className="activity__time">{time(e.at)}</span>
            </span>
            <span className="activity__route">
              {e.fromTitle} <span className="activity__arrow">→</span> {e.toTitle}
            </span>
            <span className="activity__summary">{e.summary}</span>
          </button>
        ))}
      </div>
    </aside>
  )
}
