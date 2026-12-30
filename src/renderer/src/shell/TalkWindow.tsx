import { useEffect } from 'react'
import { REFUSED_OPTIONS } from '@shared/ipc'
import { applyTheme } from '../components/theme'
import { WindowControls } from '../components/WindowControls'
import { syncMotionClass } from '../motion'
import { useWorkspace } from '../store/workspace'
import { stoppedByUs, refreshTerminal } from './agents'
import { useBackground } from './background'
import { Face } from './Face'
import { usePanes } from './panes'
import { PaneView } from './Pane'
import { useShell } from './state'
import { refreshTalks } from './talks'
import { useT } from '../i18n'

// Uma conversa numa janela só dela. Aqui nenhum projeto fica aberto: quem guarda é o motor

export async function initTalkWindow(): Promise<void> {
  const { prefs, roles } = window.spacepart
  const saved = await prefs.get()
  applyTheme(saved.theme, saved.accent)
  useWorkspace.setState({ prefs: saved, roles: await roles.load() })
  syncMotionClass()
  await refreshTalks()
}

export function TalkWindow(): React.JSX.Element {
  const { t } = useT()
  const [pane] = usePanes((s) => s.panes)
  const { prefs } = useWorkspace()
  useBackground()
  useEffect(() => {
    const { pty } = window.spacepart
    const offs = [
      pty.onStatus(({ id, state, notify, reason }) => useWorkspace.getState().setStatus(id, state, notify, reason)),
      pty.onUsage((report) => useWorkspace.getState().setUsage(report)),
      pty.onRelaunched(refreshTerminal),
      pty.onAnyExit(({ id, exitCode }) => exitCode !== REFUSED_OPTIONS && !stoppedByUs(id) && useShell.setState((s) => ({ exited: { ...s.exited, [id]: exitCode } })))
    ]
    return () => offs.forEach((off) => off())
  }, [])
  return (
    <div className="cp-app cp-app--talk" data-reading={prefs.comfortableText || undefined}>
      <header className="cp-top"><Face /><span className="cp-top__space" /><WindowControls /></header>
      <div className="cp-body"><div className="cp-panes">{pane ? <PaneView pane={pane} active /> : <p className="cp-boot">{t('con.pane.gone')}</p>}</div></div>
    </div>
  )
}
