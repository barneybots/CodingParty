import { useCallback, useEffect, useState } from 'react'
import type { LandPreview, LandResult } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { discardRace, finishLanding } from '../store/persistence'
import { useT } from '../i18n'
import { t as tGlobal } from '@shared/i18n'

export function LandDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.landDialogOpen)
  return open ? <LandForm /> : null
}

const errorText = (err: unknown): string => String(err).replace(/^.*Error: /, '')

// Aterrissar o andar: mostra o que entra em cada repositório e junta na branch aberta nele. Só
// entra o que tem commit; com conflito ou mudança sem commit no original, nada é forçado.
function LandForm(): React.JSX.Element {
  const { t, tn } = useT()
  // O andar de quando a janela abriu: aterrissar troca o workspace aberto antes de ela fechar
  const [{ workspaceId, name, floor }] = useState(() => useWorkspace.getState())
  const race = floor?.race
  const [dropOthers, setDropOthers] = useState(true)
  const { setLandDialogOpen } = useWorkspace.getState()
  const [preview, setPreview] = useState<LandPreview | null>(null)
  const [message, setMessage] = useState(() => tGlobal('execution.land.defaultMessage'))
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

  const [subtitleBefore, subtitleAfter] = t('execution.land.subtitle').split('{name}')

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog dialog--scroll" onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{t('execution.land.title')}</h2>
        <p className="dialog__subtitle">
          {subtitleBefore}<strong>{name}</strong>{subtitleAfter}
        </p>

        {!preview && !error && <span className="field__hint">{t('execution.land.checking')}</span>}

        {repos.map((r) => (
          <div key={r.repo} className="land-repo">
            <div className="land-repo__head">
              <span className="land-repo__name" title={r.repo}>
                {r.repo}
              </span>
              {r.target && <span className="land-repo__target">→ {r.target}</span>}
            </div>
            {r.error && <p className="dialog__error">{r.error}</p>}
            {r.targetDirty && <p className="dialog__error">{t('execution.land.targetDirty', { target: r.target ?? '' })}</p>}
            {r.conflicts.length > 0 && (
              <p className="dialog__error">{t('execution.land.conflicts', { files: r.conflicts.join(', ') })}</p>
            )}
            {r.dirty.length > 0 && <p className="dialog__notice">{tn('execution.land.dirtyFiles', r.dirty.length)}</p>}
            {!r.error && (
              <span className="field__hint">
                {t('execution.land.summary', { commits: r.commits.length, files: r.files.length })}
              </span>
            )}
            {r.files.length > 0 && (
              <ul className="land-repo__files">
                {r.files.slice(0, 40).map((f) => (
                  <li key={f}>{f}</li>
                ))}
                {r.files.length > 40 && <li>{t('execution.land.more', { n: r.files.length - 40 })}</li>}
              </ul>
            )}
          </div>
        ))}

        {dirty && (
          <div className="field">
            <span className="field__label">{t('execution.land.commitRest')}</span>
            <div className="input-row">
              <input className="input" value={message} onChange={(e) => setMessage(e.target.value)} />
              <button className="button" disabled={busy || !message.trim()} onClick={() => void commit()}>
                {t('execution.land.commit')}
              </button>
            </div>
          </div>
        )}

        <label className="toggle">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          <span className="toggle__switch" />
          <span className="toggle__text">
            <span className="toggle__label">{t('execution.land.keep')}</span>
            <span className="field__hint">{t('execution.land.keepHint')}</span>
          </span>
        </label>

        {race && (
          <label className="toggle">
            <input type="checkbox" checked={dropOthers} onChange={(e) => setDropOthers(e.target.checked)} />
            <span className="toggle__switch" />
            <span className="toggle__text">
              <span className="toggle__label">{t('execution.land.dropOthers')}</span>
              <span className="field__hint">{t('execution.land.dropOthersHint')}</span>
            </span>
          </label>
        )}
        {error && <p className="dialog__error">{error}</p>}
        {result && result.merged.length > 0 && <p className="dialog__notice">{t('execution.land.merged', { list: result.merged.join(', ') })}</p>}
        {result && result.failures.length > 0 && <p className="dialog__error">{result.failures.join('\n')}</p>}

        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            {result ? t('common.close') : t('common.cancel')}
          </button>
          {!result && (
            <button type="button" className="button button--primary" disabled={busy || !preview || blocked || nothing} onClick={() => void land()}>
              {busy ? t('execution.land.landing') : t('execution.land.land')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
