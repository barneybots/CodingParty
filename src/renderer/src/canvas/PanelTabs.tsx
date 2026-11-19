import { Icon, type IconName } from '../components/Icon'
import type { Key } from '@shared/i18n'
import { useWorkspace, type SidePanel } from '../store/workspace'
import { useT } from '../i18n'

const TABS: { id: SidePanel; labelKey: Key; icon: IconName; hint?: string }[] = [
  { id: 'activity', labelKey: 'shell.activity', icon: 'activity', hint: 'Ctrl+Shift+L' },
  { id: 'team', labelKey: 'shell.team', icon: 'team', hint: 'Ctrl+Shift+E' },
  { id: 'economy', labelKey: 'shell.economy', icon: 'gauge' },
  { id: 'brain', labelKey: 'shell.notes', icon: 'brain' }
]

// Abas do painel lateral: os quatro painéis ocupam o mesmo lugar, um de cada vez
export function PanelTabs(): React.JSX.Element {
  const { t } = useT()
  const current = useWorkspace((s) => s.sidePanel)
  const setSidePanel = useWorkspace((s) => s.setSidePanel)
  return (
    <nav className="panel-tabs" aria-label={t('shell.panel.label')}>
      {TABS.map((tab) => (
        <button
          key={tab.id}
          className={`panel-tabs__tab${current === tab.id ? ' is-active' : ''}`}
          title={tab.hint ? `${t(tab.labelKey)} · ${tab.hint}` : t(tab.labelKey)}
          onClick={() => setSidePanel(tab.id)}
        >
          <Icon name={tab.icon} size={14} />
          {t(tab.labelKey)}
        </button>
      ))}
      <span className="node-spacer" />
      <button className="icon-button" title={t('common.close')} onClick={() => setSidePanel(null)}>
        <Icon name="close" size={14} />
      </button>
    </nav>
  )
}
