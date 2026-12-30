import { useEffect, useState } from 'react'
import { AGENT_LABELS, AI_AGENTS, type AgentKind } from '@shared/ipc'
import { useT } from '../i18n'
import { openTab, say } from '../shell/state'
import { projectFolder } from '../shell/projects'
import { startRace } from '../store/persistence'
import { useWorkspace } from '../store/workspace'

export function RaceDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.floorDialogOpen)
  return open ? <RaceForm /> : null
}

// Corrida: a mesma tarefa para 2 a 4 agentes, cada um numa cópia só dele, já trabalhando. Depois a
// pessoa compara as cópias e junta a melhor.
function RaceForm(): React.JSX.Element {
  const { t } = useT()
  const folders = [...new Set([projectFolder(), ...useWorkspace.getState().nodes.flatMap((n) => (n.type === 'terminal' && n.data.cwd && !n.data.host ? [n.data.cwd] : []))])]
  const [task, setTask] = useState('')
  const [cwd, setCwd] = useState(folders[0])
  const [kinds, setKinds] = useState<AgentKind[]>([])
  const [installed, setInstalled] = useState<AgentKind[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = (): void => useWorkspace.getState().setFloorDialogOpen(false)
  useEffect(() => {
    void window.spacepart.app.setupCheck().then((check) => {
      const list = AI_AGENTS.filter((kind) => check.installed[kind as keyof typeof check.installed])
      setInstalled(list)
      setKinds(list.slice(0, 2))
    })
  }, [])
  const toggle = (kind: AgentKind): void =>
    setKinds((list) => (list.includes(kind) ? list.filter((one) => one !== kind) : list.length >= 4 ? list : [...list, kind]))
  const start = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await startRace({ task: task.trim(), kinds, cwd })
      close()
      openTab('copies')
      say(t('con.copy.raceStarted'))
    } catch (failure) {
      setError(String(failure).replace(/^.*Error: /, ''))
      setBusy(false)
    }
  }
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog" onSubmit={(e) => void start(e)} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{t('con.copy.raceTitle')}</h2>
        <p className="dialog__subtitle">{t('con.copy.raceHint')}</p>
        <label className="field">
          <span className="field__label">{t('execution.floor.task')}</span>
          <textarea className="input" rows={4} value={task} autoFocus placeholder={t('execution.floor.taskPlaceholder')} onChange={(e) => setTask(e.target.value)} />
        </label>
        <div className="field">
          <span className="field__label">{t('common.agents')}</span>
          <div className="input-row input-row--wrap">
            {installed?.map((kind) => (
              <label key={kind} className="check">
                <input type="checkbox" checked={kinds.includes(kind)} onChange={() => toggle(kind)} />
                <span>{AGENT_LABELS[kind]}</span>
              </label>
            ))}
          </div>
          {installed && installed.length < 2 && <span className="field__hint">{t('execution.floor.needTwoAgents')}</span>}
        </div>
        <label className="field">
          <span className="field__label">{t('execution.floor.repository')}</span>
          <select className="input" value={cwd} onChange={(e) => setCwd(e.target.value)}>{folders.map((folder) => <option key={folder}>{folder}</option>)}</select>
          <span className="field__hint">{t('con.copy.raceRepo')}</span>
        </label>
        {error && <p className="dialog__error" role="alert">{error}</p>}
        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>{t('common.cancel')}</button>
          <button type="submit" className="button button--primary" disabled={busy || !task.trim() || kinds.length < 2 || !cwd}>{t(busy ? 'con.copy.raceCreating' : 'con.copy.raceStart')}</button>
        </div>
      </form>
    </div>
  )
}
