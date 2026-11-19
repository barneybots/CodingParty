import { Canvas } from './canvas/Canvas'
import { Dashboard } from './canvas/Dashboard'
import { AttentionCenter } from './components/AttentionCenter'
import { Icon } from './components/Icon'
import { Logo } from './components/Logo'
import { SaveWarning } from './components/SaveWarning'
import { TipLayer } from './components/TipLayer'
import { Sidebar } from './components/Sidebar'
import { WindowControls } from './components/WindowControls'
import { WorkspaceSwitcher } from './components/WorkspaceSwitcher'
import { BackupsDialog } from './dialogs/BackupsDialog'
import { FloorDialog } from './dialogs/FloorDialog'
import { ImageSetupDialog } from './dialogs/ImageSetupDialog'
import { NewExecutionDialog } from './dialogs/NewExecutionDialog'
import { LandDialog } from './dialogs/LandDialog'
import { OnboardingDialog } from './dialogs/OnboardingDialog'
import { SetupRunDialog } from './dialogs/SetupRunDialog'
import { PromptsDialog } from './dialogs/PromptsDialog'
import { RolesDialog } from './dialogs/RolesDialog'
import { RoutinesDialog } from './dialogs/RoutinesDialog'
import { SettingsDialog } from './dialogs/SettingsDialog'
import { WindowAskDialog } from './dialogs/WindowAskDialog'
import { ConfirmDialog } from './dialogs/ConfirmDialog'
import { ShortcutsDialog } from './dialogs/ShortcutsDialog'
import { useWorkspace } from './store/workspace'
import { useT } from './i18n'
// Som de aviso quando um agente espera você (registra o ouvinte ao carregar)
import './chime'

export function App(): React.JSX.Element {
  const { t, tn } = useT()
  const loaded = useWorkspace((s) => s.loaded)
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const sidebarOpen = useWorkspace((s) => s.prefs.sidebarOpen !== false)
  const agentCount = useWorkspace((s) => s.nodes.filter((n) => n.type === 'terminal').length)
  const working = useWorkspace((s) => s.nodes.filter((n) => s.status[n.id] === 'working').length)
  const activityOpen = useWorkspace((s) => s.activityOpen)
  const teamOpen = useWorkspace((s) => s.teamPanelOpen)
  const unread = useWorkspace((s) => s.activityUnread)

  return (
    <div className={`app${sidebarOpen ? ' has-sidebar' : ''}`}>
      <Sidebar />
      <div className="app__main">
        {/* O canvas só monta depois de carregar o workspace, e remonta ao trocar de workspace,
            para abrir na posição salva */}
        {/* Sem workspace carregado (o app abre na tela inicial sem ligar nada), só ela aparece */}
        {loaded ? (
          <Canvas key={workspaceId} />
        ) : (
          <main className="space">
            <Dashboard />
          </main>
        )}
        {/* Sem barra de título: o canvas ocupa a janela toda e os controles flutuam por cima.
            As pílulas de cima também servem para arrastar a janela. Com a barra lateral aberta,
            o workspace aparece nela; recolhida, volta para a pílula da esquerda. */}
        <header className="hud hud--left">
          {!sidebarOpen && (
            <>
              <button
                className="hud__button hud__expand"
                data-tip={`${t('shell.hud.showSidebar')} · Ctrl+Shift+S`}
                aria-label={t('shell.hud.showSidebar')}
                onClick={() => useWorkspace.getState().setPrefs({ sidebarOpen: true })}
              >
                <Icon name="sidebar" size={16} />
              </button>
              <button
                className="hud__button"
                data-tip={`${t('shell.home')} · Ctrl+Shift+H`}
                aria-label={t('shell.home')}
                onClick={() => useWorkspace.getState().setDashboardOpen(true)}
              >
                <Icon name="home" size={16} />
              </button>
              <Logo className="hud__logo" />
              <WorkspaceSwitcher />
            </>
          )}
          <span className="hud__count">
            {tn('common.agentCount', agentCount)}
            {working > 0 && <span className="hud__working"> · {t('shell.hud.working', { n: working })}</span>}
          </span>
          <AttentionCenter />
        </header>
        <div className="hud hud--right">
          <button
            className={`hud__button${teamOpen ? ' is-active' : ''}`}
            data-tip={`${t('shell.hud.team')} · Ctrl+Shift+E`}
            data-tip-pos="left"
            onClick={() => useWorkspace.getState().setTeamPanelOpen(!teamOpen)}
          >
            <Icon name="team" size={16} />
          </button>
          <button
            className={`hud__button${activityOpen ? ' is-active' : ''}`}
            data-tip={`${t('shell.hud.activity')} · Ctrl+Shift+L`}
            data-tip-pos="left"
            onClick={() => useWorkspace.getState().setActivityOpen(!activityOpen)}
          >
            <Icon name="activity" size={16} />
            {unread > 0 && <span className="hud__badge">{unread > 99 ? '99+' : unread}</span>}
          </button>
          <button
            className="hud__button hud__settings"
            data-tip={t('shell.settings')}
            data-tip-pos="left"
            onClick={() => useWorkspace.getState().setSettingsOpen(true)}
          >
            <Icon name="settings" size={16} />
          </button>
          <span className="hud__divider" />
          <WindowControls />
        </div>
      </div>
      <TipLayer />
      <NewExecutionDialog />
      <SaveWarning />
      <RolesDialog />
      <FloorDialog />
      <BackupsDialog />
      <PromptsDialog />
      <RoutinesDialog />
      <LandDialog />
      <SettingsDialog />
      <ImageSetupDialog />
      <OnboardingDialog />
      <SetupRunDialog />
      <WindowAskDialog />
      <ShortcutsDialog />
      <ConfirmDialog />
    </div>
  )
}
