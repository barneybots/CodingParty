import { Canvas } from './canvas/Canvas'
import { Icon } from './components/Icon'
import { Logo } from './components/Logo'
import { SaveWarning } from './components/SaveWarning'
import { WindowControls } from './components/WindowControls'
import { WorkspaceSwitcher } from './components/WorkspaceSwitcher'
import { BackupsDialog } from './dialogs/BackupsDialog'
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
      {/* O canvas só monta depois de carregar o workspace, e remonta ao trocar de workspace,
          para abrir na posição salva */}
      {loaded ? <Canvas key={workspaceId} /> : <main className="space" />}
      {/* Sem barra de título: o canvas ocupa a janela toda e os controles flutuam por cima.
          As pílulas de cima também servem para arrastar a janela. */}
      <header className="hud hud--left">
        <Logo className="hud__logo" />
        <WorkspaceSwitcher />
        <span className="hud__count">
          {agentCount} {agentCount === 1 ? 'agente' : 'agentes'}
          {working > 0 && <span className="hud__working"> · {working} trabalhando</span>}
        </span>
        {waiting > 0 && (
          <span className="hud__attention" title="Ctrl+Shift+A vai até o próximo">
            {waiting} esperando você
          </span>
        )}
      </header>
      <div className="hud hud--right">
        <button
          className={`hud__button${teamOpen ? ' is-active' : ''}`}
          title="Equipe: todos os agentes · Ctrl+Shift+E"
          onClick={() => useWorkspace.getState().setTeamPanelOpen(!teamOpen)}
        >
          <Icon name="team" size={16} />
        </button>
        <button
          className={`hud__button${activityOpen ? ' is-active' : ''}`}
          title="Atividade entre os agentes · Ctrl+Shift+L"
          onClick={() => useWorkspace.getState().setActivityOpen(!activityOpen)}
        >
          <Icon name="activity" size={16} />
          {unread > 0 && <span className="hud__badge">{unread > 99 ? '99+' : unread}</span>}
        </button>
        <button
          className="hud__button hud__settings"
          title="Configurações"
          onClick={() => useWorkspace.getState().setSettingsOpen(true)}
        >
          <Icon name="settings" size={16} />
        </button>
        <span className="hud__divider" />
        <WindowControls />
      </div>
      <SaveWarning />
      <RolesDialog />
      <FloorDialog />
      <BackupsDialog />
      <SettingsDialog />
      <ImageSetupDialog />
      <OnboardingDialog />
    </div>
  )
}
