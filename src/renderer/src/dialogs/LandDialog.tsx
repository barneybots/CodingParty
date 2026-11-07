import { useCallback, useEffect, useState } from 'react'
import type { LandPreview, LandResult } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { discardRace, finishLanding } from '../store/persistence'

export function LandDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.landDialogOpen)
  return open ? <LandForm /> : null
}

const errorText = (err: unknown): string => String(err).replace(/^.*Error: /, '')

// Aterrissar o andar: mostra o que entra em cada repositório e junta na branch aberta nele. Só
// entra o que tem commit; com conflito ou mudança sem commit no original, nada é forçado.
function LandForm(): React.JSX.Element {
  // O andar de quando a janela abriu: aterrissar troca o workspace aberto antes de ela fechar
  const [{ workspaceId, name, floor }] = useState(() => useWorkspace.getState())
  const race = floor?.race
  const [dropOthers, setDropOthers] = useState(true)
  const { setLandDialogOpen } = useWorkspace.getState()
  const [preview, setPreview] = useState<LandPreview | null>(null)
  const [message, setMessage] = useState('Trabalho do andar')
  const [keep, setKeep] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<LandResult | null>(null)
  const close = (): void => setLandDialogOpen(false)

  const load = useCallback(async () => {
    setError(null)
    try {
      setPreview(await window.spacepart.floor.preview(workspaceId))
    } catch (err) {
      setError(errorText(err))
    }
  }, [workspaceId])

  useEffect(() => {
    void load()
  }, [load])

  const repos = preview?.repos ?? []
  const dirty = repos.some((r) => r.dirty.length > 0)
  const blocked = repos.some((r) => r.error || r.targetDirty || r.conflicts.length > 0)
  const nothing = repos.every((r) => r.commits.length === 0)

  const commit = async (): Promise<void> => {
    if (!message.trim()) return
    setBusy(true)
    setError(null)
    const failures = await window.spacepart.floor.commit(workspaceId, message.trim()).catch((err: unknown) => [errorText(err)])
    if (failures.length) setError(failures.join('\n'))
    await load()
    setBusy(false)
  }

  const land = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const landed = await window.spacepart.floor.land(workspaceId)
      setResult(landed)
      // Vencedor da corrida: os outros andares dela saem (worktrees e branches)
      if (!landed.failures.length && race && dropOthers) {
        const failures = await discardRace(race.id, workspaceId)
        if (failures.length) landed.failures.push(...failures)
      }
      if (!landed.failures.length && !keep && preview) {
        const failures = await finishLanding(workspaceId, preview.baseWorkspaceId)
        if (failures.length) setResult({ ...landed, failures })
        else return close()
      }
    } catch (err) {
      setError(errorText(err))
    }
    setBusy(false)
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog dialog--scroll" onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">Aterrissar o andar</h2>
        <p className="dialog__subtitle">
          Traz o trabalho de <strong>{name}</strong> para a branch aberta em cada repositório original, com um merge. Só entra o que tem commit.
        </p>

        {!preview && !error && <span className="field__hint">Conferindo os repositórios…</span>}

        {repos.map((r) => (
          <div key={r.repo} className="land-repo">
            <div className="land-repo__head">
              <span className="land-repo__name" title={r.repo}>
                {r.repo}
              </span>
              {r.target && <span className="land-repo__target">→ {r.target}</span>}
            </div>
            {r.error && <p className="dialog__error">{r.error}</p>}
            {r.targetDirty && <p className="dialog__error">Há mudanças sem commit em {r.target}. Faça o commit delas no original antes de aterrissar.</p>}
            {r.conflicts.length > 0 && (
              <p className="dialog__error">Daria conflito em: {r.conflicts.join(', ')}. Resolva no andar e aterrisse de novo.</p>
            )}
            {r.dirty.length > 0 && <p className="dialog__notice">{r.dirty.length} arquivo(s) sem commit neste andar não entrariam.</p>}
            {!r.error && (
              <span className="field__hint">
                {r.commits.length} commit(s) · {r.files.length} arquivo(s) alterado(s)
              </span>
            )}
            {r.files.length > 0 && (
              <ul className="land-repo__files">
                {r.files.slice(0, 40).map((f) => (
                  <li key={f}>{f}</li>
                ))}
                {r.files.length > 40 && <li>… e mais {r.files.length - 40}</li>}
              </ul>
            )}
          </div>
        ))}

        {dirty && (
          <div className="field">
            <span className="field__label">Commitar o que falta no andar</span>
            <div className="input-row">
              <input className="input" value={message} onChange={(e) => setMessage(e.target.value)} />
              <button className="button" disabled={busy || !message.trim()} onClick={() => void commit()}>
                Commitar
              </button>
            </div>
          </div>
        )}

        <label className="toggle">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          <span className="toggle__switch" />
          <span className="toggle__text">
            <span className="toggle__label">Manter este andar depois de aterrissar</span>
            <span className="field__hint">Desligado, o andar sai: terminais, worktrees e a branch já juntada. O arquivo do workspace vai para a Lixeira.</span>
          </span>
        </label>

        {race && (
          <label className="toggle">
            <input type="checkbox" checked={dropOthers} onChange={(e) => setDropOthers(e.target.checked)} />
            <span className="toggle__switch" />
            <span className="toggle__text">
              <span className="toggle__label">Apagar os outros andares desta corrida</span>
              <span className="field__hint">Este é o vencedor: os outros saem com as worktrees e as branches (o trabalho deles é descartado).</span>
            </span>
          </label>
        )}
        {error && <p className="dialog__error">{error}</p>}
        {result && result.merged.length > 0 && <p className="dialog__notice">Juntado: {result.merged.join(', ')}.</p>}
        {result && result.failures.length > 0 && <p className="dialog__error">{result.failures.join('\n')}</p>}

        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            {result ? 'Fechar' : 'Cancelar'}
          </button>
          {!result && (
            <button type="button" className="button button--primary" disabled={busy || !preview || blocked || nothing} onClick={() => void land()}>
              {busy ? 'Aterrissando…' : 'Aterrissar'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
