import { Icon, type IconName } from '../components/Icon'
import { useWorkspace, type SidePanel } from '../store/workspace'

const TABS: { id: SidePanel; label: string; icon: IconName; hint?: string }[] = [
  { id: 'activity', label: 'Atividade', icon: 'activity', hint: 'Ctrl+Shift+L' },
  { id: 'team', label: 'Equipe', icon: 'team', hint: 'Ctrl+Shift+E' },
  { id: 'economy', label: 'Economia', icon: 'gauge' },
  { id: 'brain', label: 'Notas', icon: 'brain' }
]

// Abas do painel lateral: os quatro painéis ocupam o mesmo lugar, um de cada vez
export function PanelTabs(): React.JSX.Element {
  const current = useWorkspace((s) => s.sidePanel)
  const setSidePanel = useWorkspace((s) => s.setSidePanel)
  return (
    <nav className="panel-tabs" aria-label="Painéis">
      {TABS.map((t) => (
        <button
          key={t.id}
          className={`panel-tabs__tab${current === t.id ? ' is-active' : ''}`}
          title={t.hint ? `${t.label} · ${t.hint}` : t.label}
          onClick={() => setSidePanel(t.id)}
        >
          <Icon name={t.icon} size={14} />
          {t.label}
        </button>
      ))}
      <span className="node-spacer" />
      <button className="icon-button" title="Fechar" onClick={() => setSidePanel(null)}>
        <Icon name="close" size={14} />
      </button>
    </nav>
  )
}
