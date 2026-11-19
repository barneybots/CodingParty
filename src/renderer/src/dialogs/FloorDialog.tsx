import { useEffect, useState } from 'react'
import { AGENT_LABELS, AI_AGENTS, type AgentKind } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { createFloor, startRace } from '../store/persistence'
import { useT } from '../i18n'

const RACE_KINDS: AgentKind[] = AI_AGENTS

export function FloorDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.floorDialogOpen)
  return open ? <FloorForm /> : null
}

// Cria um andar: cópia do workspace em que cada repositório git dos terminais ganha uma
// worktree numa branch nova. Bom para testar algo arriscado sem mexer no trabalho atual.
function FloorForm(): React.JSX.Element {
  const { t } = useT()
  const { name, nodes, setFloorDialogOpen } = useWorkspace.getState()
  const [floorName, setFloorName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [mode, setMode] = useState<'floor' | 'race'>('floor')
  const close = (): void => setFloorDialogOpen(false)
  const folders = [
    ...new Set(nodes.flatMap((n) => (n.type === 'terminal' && n.data.cwd && !n.data.host ? [n.data.cwd] : [])))
  ]

  const create = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!floorName.trim()) return
    setBusy(true)
    setError(null)
    try {
      const result = await createFloor(floorName)
      const copied = result.copied?.length ? t('execution.floor.copied', { list: result.copied.join(', ') }) : ''
      if (result.unchanged.length) {
        setNotice(t('execution.floor.createdUnchanged', { list: result.unchanged.join(', ') }) + copied)
      } else if (copied) {
        setNotice(t('execution.floor.created') + copied)
      } else {
        close()
      }
    } catch (err) {
      // O main devolve a mensagem dentro de "Error invoking remote method ...: Error: <mensagem>"
      setError(String(err).replace(/^.*Error: /, ''))
    } finally {
      setBusy(false)
    }
  }

  const [subtitleBefore, subtitleAfter] = t('execution.floor.subtitle').split('{name}')

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog" onSubmit={create} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{mode === 'race' ? t('execution.floor.race') : t('execution.floor.newFloor')}</h2>
        <div className="segmented" role="tablist">
          <button type="button" className={`segmented__option${mode === 'floor' ? ' is-active' : ''}`} onClick={() => setMode('floor')}>
            {t('execution.floor.floor')}
          </button>
          <button type="button" className={`segmented__option${mode === 'race' ? ' is-active' : ''}`} onClick={() => setMode('race')}>
            {t('execution.floor.race')}
          </button>
        </div>
        {mode === 'race' ? (
          <RaceForm folders={folders} close={close} />
        ) : (
          <>
        <p className="dialog__subtitle">
          {subtitleBefore}<strong>{name}</strong>{subtitleAfter}
        </p>

        <label className="field">
          <span className="field__label">{t('execution.floor.name')}</span>
          <input
            className="input"
            value={floorName}
            autoFocus
            placeholder={t('execution.floor.namePlaceholder')}
            onChange={(e) => setFloorName(e.target.value)}
          />
          <span className="field__hint">{t('execution.floor.nameHint')}</span>
        </label>

        <div className="field">
          <span className="field__label">{t('execution.floor.folders')}</span>
          {folders.length ? (
            <ul className="floor-folders">
              {folders.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : (
            <span className="field__hint">{t('execution.floor.noFolders')}</span>
          )}
          <span className="field__hint">{t('execution.floor.foldersHint')}</span>
        </div>

        {error && <p className="dialog__error">{error}</p>}
        {notice && <p className="dialog__notice">{notice}</p>}

        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            {notice ? t('common.close') : t('common.cancel')}
          </button>
          {!notice && (
            <button type="submit" className="button button--primary" disabled={busy || !floorName.trim() || !folders.length}>
              {busy ? t('execution.floor.creating') : t('execution.floor.create')}
            </button>
          )}
        </div>
          </>
        )}
      </form>
    </div>
  )
}

// Corrida: a mesma tarefa para 2 a 4 agentes, cada um num andar só dele, já trabalhando. Depois,
// compare os andares na barra lateral (o que mudou e o teste) e aterrisse o melhor: os outros saem.
function RaceForm({ folders, close }: { folders: string[]; close(): void }): React.JSX.Element {
  const { t } = useT()
  const [task, setTask] = useState('')
  const [cwd, setCwd] = useState(folders[0] ?? '')
  const [kinds, setKinds] = useState<AgentKind[]>([])
  const [installed, setInstalled] = useState<AgentKind[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void window.spacepart.app.setupCheck().then((check) => {
      const list = RACE_KINDS.filter((k) => check.installed[k as keyof typeof check.installed])
      setInstalled(list)
      setKinds(list.slice(0, 2))
    })
  }, [])
  const toggle = (k: AgentKind): void =>
    setKinds((list) => (list.includes(k) ? list.filter((x) => x !== k) : list.length >= 4 ? list : [...list, k]))
  const start = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await startRace({ task: task.trim(), kinds, cwd })
      close()
    } catch (err) {
      setError(String(err).replace(/^.*Error: /, ''))
      setBusy(false)
    }
  }
  return (
    <>
      <p className="dialog__subtitle">
        {t('execution.floor.raceSubtitle')}
      </p>
      <label className="field">
        <span className="field__label">{t('execution.floor.task')}</span>
        <textarea className="input" rows={4} value={task} autoFocus placeholder={t('execution.floor.taskPlaceholder')} onChange={(e) => setTask(e.target.value)} />
      </label>
      <div className="field">
        <span className="field__label">{t('common.agents')}</span>
        <div className="input-row">
          {installed.map((k) => (
            <label key={k} className="check">
              <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggle(k)} />
              <span>{AGENT_LABELS[k]}</span>
            </label>
          ))}
        </div>
        {installed.length < 2 && <span className="field__hint">{t('execution.floor.needTwoAgents')}</span>}
      </div>
      <label className="field">
        <span className="field__label">{t('execution.floor.repository')}</span>
        <select className="input" value={cwd} onChange={(e) => setCwd(e.target.value)}>
          {folders.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <span className="field__hint">{t('execution.floor.repositoryHint')}</span>
      </label>
      {error && <p className="dialog__error">{error}</p>}
      <div className="dialog__actions">
        <button type="button" className="button" onClick={close}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="button button--primary"
          disabled={busy || !task.trim() || kinds.length < 2 || !cwd}
          onClick={() => void start()}
        >
          {busy ? t('execution.floor.creatingFloors') : t('execution.floor.startRace', { n: kinds.length })}
        </button>
      </div>
    </>
  )
}
