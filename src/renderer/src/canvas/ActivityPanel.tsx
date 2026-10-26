import { useReactFlow } from '@xyflow/react'
import { Icon } from '../components/Icon'
import { PanelTabs } from './PanelTabs'
import { useWorkspace, type ActivityEntry, type AppNode } from '../store/workspace'
import { focusNode, focusTerminal } from './actions'
import { useImage } from './useImage'

const KIND_LABEL: Record<ActivityEntry['kind'], string> = {
  message: 'mensagem',
  note: 'nota',
  portal: 'portal',
  task: 'tarefa',
  image: 'imagem',
  composer: 'você'
}

// Imagem pronta de um gerador, em miniatura (clicar no item leva até quem recebeu)
function ActivityImage({ path }: { path: string }): React.JSX.Element | null {
  const src = useImage(path, 320)
  return src ? <img className="activity__image" src={src} alt="" title={path} draggable={false} /> : null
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
      <PanelTabs />
      <header className="activity__header">
        <Icon name="activity" />
        <span className="activity__title">Atividade</span>
        <span className="activity__count">{activity.length}</span>
        <span className="node-spacer" />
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
            {e.image && <ActivityImage path={e.image} />}
          </button>
        ))}
      </div>
    </aside>
  )
}
