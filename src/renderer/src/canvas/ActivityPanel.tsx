import { useReactFlow } from '@xyflow/react'
import { Icon } from '../components/Icon'
import { PanelTabs } from './PanelTabs'
import { useWorkspace, type ActivityEntry, type AppNode } from '../store/workspace'
import { focusNode, focusTerminal } from './actions'
import { useImage } from './useImage'
import { useT } from '../i18n'
import type { Key } from '@shared/i18n'

const KIND_LABEL: Record<ActivityEntry['kind'], Key> = {
  message: 'panels.kindMessage',
  note: 'panels.kindNote',
  portal: 'panels.kindPortal',
  task: 'panels.kindTask',
  image: 'panels.kindImage',
  composer: 'panels.kindComposer'
}

// Imagem pronta de um gerador, em miniatura (clicar no item leva até quem recebeu)
function ActivityImage({ path }: { path: string }): React.JSX.Element | null {
  const src = useImage(path, 320)
  return src ? <img className="activity__image" src={src} alt="" title={path} draggable={false} /> : null
}

const time = (at: number, locale: string): string =>
  new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit' })

// Gaveta à direita com o que passou entre os agentes: mensagens, notas escritas, ações em
// portals e o que você mandou pelo Composer. Clicar leva até quem recebeu.
export function ActivityPanel(): React.JSX.Element | null {
  const { t, locale } = useT()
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
        <span className="activity__title">{t('panels.activity')}</span>
        <span className="activity__count">{activity.length}</span>
        <span className="node-spacer" />
      </header>
      <div className="activity__list">
        {activity.length === 0 && (
          <p className="activity__empty">
            {t('panels.activityEmpty')}
          </p>
        )}
        {activity.map((e) => (
          <button key={e.id} className={`activity__item activity__item--${e.kind}`} onClick={() => go(e)}>
            <span className="activity__meta">
              <span className="activity__kind">{t(KIND_LABEL[e.kind])}</span>
              <span className="activity__time">{time(e.at, locale)}</span>
            </span>
            <span className="activity__route">
              {e.from === 'voce' ? t('panels.you') : e.fromTitle} <span className="activity__arrow">→</span> {e.to === 'voce' ? t('panels.you') : e.toTitle}
            </span>
            <span className="activity__summary">{e.summary}</span>
            {e.image && <ActivityImage path={e.image} />}
          </button>
        ))}
      </div>
    </aside>
  )
}
