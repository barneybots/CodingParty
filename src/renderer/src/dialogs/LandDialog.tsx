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

// Juntar a cópia ao original: mostra o que entra em cada repositório, salva (commit) o que ainda
// não estava salvo e junta na branch aberta nele. Com conflito ou mudança sem commit no original,
// nada é forçado.
function LandForm(): React.JSX.Element {
  const { t, tn } = useT()
  // A cópia de quando a janela abriu: juntar troca o projeto aberto antes de ela fechar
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
      const next = await window.spacepart.floor.preview(workspaceId)
      setPreview(next)
      return next
    } catch (err) {
      setError(errorText(err))
      return null
    }
  }, [workspaceId])

  useEffect(() => {
    void load()
  }, [load])

  const repos = preview?.repos ?? []
  const dirty = repos.some((r) => r.dirty.length > 0)
  const stuck = (found: LandPreview['repos']): boolean => found.some((r) => r.error || r.targetDirty || r.conflicts.length > 0)
  const nothing = repos.every((r) => r.commits.length === 0 && r.dirty.length === 0)

  const land = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      if (dirty) {
        const failures = await window.spacepart.floor.commit(workspaceId, message.trim())
        // O que acabou de ser salvo pode bater com o original: confere de novo antes de juntar
        const now = await load()
        if (failures.length) setError(failures.join('\n'))
        if (failures.length || !now || stuck(now.repos)) return setBusy(false)
      }
      const landed = await window.spacepart.floor.land(workspaceId)
      setResult(landed)
      // Vencedora da corrida: as outras cópias saem (pastas e branches)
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
          <label className="field">
            <span className="field__label">{t('execution.land.commitRest')}</span>
            <input className="input" value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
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
            <button type="button" className="button button--primary" disabled={busy || !preview || stuck(repos) || nothing || (dirty && !message.trim())} onClick={() => void land()}>
              {busy ? t('execution.land.landing') : t('execution.land.land')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
