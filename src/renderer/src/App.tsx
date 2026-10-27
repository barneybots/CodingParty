import { Canvas } from './canvas/Canvas'
import { Icon } from './components/Icon'
import { Logo } from './components/Logo'
import { WindowControls } from './components/WindowControls'
import { WorkspaceSwitcher } from './components/WorkspaceSwitcher'
import { FloorDialog } from './dialogs/FloorDialog'
import { ImageSetupDialog } from './dialogs/ImageSetupDialog'
import { OnboardingDialog } from './dialogs/OnboardingDialog'
import { RolesDialog } from './dialogs/RolesDialog'
import { SettingsDialog } from './dialogs/SettingsDialog'
import { useWorkspace } from './store/workspace'

export function App(): React.JSX.Element {
  const loaded = useWorkspace((s) => s.loaded)
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const agentCount = useWorkspace((s) => s.nodes.filter((n) => n.type === 'terminal').length)
  const waiting = useWorkspace((s) => s.nodes.filter((n) => s.attention[n.id]).length)
  const working = useWorkspace((s) => s.nodes.filter((n) => s.status[n.id] === 'working').length)
  const activityOpen = useWorkspace((s) => s.activityOpen)
  const teamOpen = useWorkspace((s) => s.teamPanelOpen)
  const unread = useWorkspace((s) => s.activityUnread)

  return (
    <div className="app">
      <header className="titlebar">
        <div className="titlebar__brand">
          <Logo className="titlebar__logo" />
          <span className="titlebar__name">SpacePart</span>
        </div>
        <span className="titlebar__sep" />
        <WorkspaceSwitcher />
        <span className="titlebar__count">
          {agentCount} {agentCount === 1 ? 'agente' : 'agentes'}
          {working > 0 && <span className="titlebar__working"> · {working} trabalhando</span>}
        </span>
        {waiting > 0 && (
          <span className="titlebar__attention" title="Ctrl+Shift+A vai até o próximo">
            {waiting} esperando você
          </span>
        )}
        <span className="titlebar__spacer" />
        <div className="titlebar__actions">
          <button
            className={`titlebar__button${teamOpen ? ' is-active' : ''}`}
            title="Equipe: todos os agentes · Ctrl+Shift+E"
            onClick={() => useWorkspace.getState().setTeamPanelOpen(!teamOpen)}
          >
            <Icon name="team" size={16} />
          </button>
          <button
            className={`titlebar__button${activityOpen ? ' is-active' : ''}`}
            title="Atividade entre os agentes · Ctrl+Shift+L"
            onClick={() => useWorkspace.getState().setActivityOpen(!activityOpen)}
          >
            <Icon name="activity" size={16} />
            {unread > 0 && <span className="titlebar__badge">{unread > 99 ? '99+' : unread}</span>}
          </button>
          <button
            className="titlebar__button titlebar__settings"
            title="Configurações"
            onClick={() => useWorkspace.getState().setSettingsOpen(true)}
          >
            <Icon name="settings" size={16} />
          </button>
        </div>
        <WindowControls />
      </header>
      {/* O canvas só monta depois de carregar o workspace, e remonta ao trocar de workspace,
          para abrir na posição salva */}
      {loaded ? <Canvas key={workspaceId} /> : <main className="space" />}
      <RolesDialog />
      <FloorDialog />
      <SettingsDialog />
      <ImageSetupDialog />
      <OnboardingDialog />
    </div>
  )
}
