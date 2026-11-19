import { useEffect, useRef, useState } from 'react'
import { COMFY_DOWNLOAD_GB, COMFY_INSTALLED_GB, IMAGE_MODELS, type ImageSetupChoice } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { useT } from '../i18n'

export function ImageSetupDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.imageSetup.open)
  return open ? <ImageSetup /> : null
}

const gb = (n: number, locale: string): string => `${n.toLocaleString(locale, { maximumFractionDigits: 1 })} GB`

// Instala a geração de imagens: o ComfyUI (se ainda não houver) e os modelos escolhidos.
// Abre sozinha no primeiro início quando a escolha foi feita no instalador do CodingParty.
function ImageSetup(): React.JSX.Element {
  const { t, locale } = useT()
  const { choice: initial, autoStart, progress } = useWorkspace((s) => s.imageSetup)
  const comfy = useWorkspace((s) => s.comfy)
  const { closeImageSetup, refreshComfy } = useWorkspace.getState()
  const [choice, setChoice] = useState<ImageSetupChoice>(initial ?? { anime: true, realista: true })
  const started = useRef(false)
  const running = progress?.state === 'running'
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void refreshComfy(true, false)
    dialogRef.current?.focus()
  }, [refreshComfy])

  const has = (file: string): boolean => Boolean(comfy?.checkpoints.some((c) => c === file || c.endsWith(`\\${file}`)))
  const needsComfy = !comfy?.install
  const picked = IMAGE_MODELS.filter((m) => choice[m.id] && !has(m.file))
  const download = (needsComfy && picked.length ? COMFY_DOWNLOAD_GB : 0) + picked.reduce((s, m) => s + m.sizeGB, 0)
  const disk = download + (needsComfy && picked.length ? COMFY_INSTALLED_GB - COMFY_DOWNLOAD_GB : 0)

  const start = (): void => {
    started.current = true
    window.spacepart.generator.setupStart(choice)
  }

  // Escolha vinda do instalador: começa sozinho
  useEffect(() => {
    if (autoStart && !started.current) start()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const close = (): void => {
    if (!running) closeImageSetup()
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog image-setup" ref={dialogRef} tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{t('panels.imageSetupTitle')}</h2>
        <p className="image-setup__text">
          {t('panels.imageSetupIntro')}
        </p>

        <div className="image-setup__models">
          {IMAGE_MODELS.map((m) => {
            const installed = has(m.file)
            return (
              <label key={m.id} className={`image-setup__model${installed ? ' is-installed' : ''}`}>
                <input
                  type="checkbox"
                  checked={installed || choice[m.id]}
                  disabled={installed || running}
                  onChange={(e) => setChoice({ ...choice, [m.id]: e.target.checked })}
                />
                <span className="image-setup__model-name">{m.label}</span>
                <span className="image-setup__model-size">{installed ? t('panels.installed') : gb(m.sizeGB, locale)}</span>
              </label>
            )
          })}
        </div>

        <p className="field__hint">
          {needsComfy
            ? t('panels.includesComfy', { size: gb(COMFY_DOWNLOAD_GB, locale) })
            : t('panels.comfyInstalledAt', { path: comfy?.install ?? '' })}
          {picked.length
            ? t('panels.downloadTotal', { download: gb(download, locale), disk: gb(disk, locale) })
            : t('panels.nothingToDownload')}
        </p>

        {progress && (
          <div className={`image-setup__progress image-setup__progress--${progress.state}`} role="status">
            <div className="image-setup__label">
              {progress.state === 'running' && progress.steps > 1 ? t('panels.stepOf', { step: progress.step, steps: progress.steps }) : ''}
              {progress.label}
              {progress.state === 'running' && progress.percent !== undefined ? ` ${progress.percent}%` : ''}
            </div>
            {progress.state === 'running' && (
              <div className="image-setup__bar">
                <span style={{ width: `${progress.percent ?? 0}%` }} />
              </div>
            )}
            {progress.error && <div className="image-setup__error">{progress.error}</div>}
          </div>
        )}

        <div className="dialog__actions">
          {running ? (
            <button className="button" onClick={() => window.spacepart.generator.setupCancel()}>
              {t('common.cancel')}
            </button>
          ) : (
            <>
              <button className="button" onClick={close}>
                {progress?.state === 'done' ? t('common.close') : t('panels.notNow')}
              </button>
              {progress?.state !== 'done' && (
                <button className="button button--primary" disabled={picked.length === 0} onClick={start}>
                  {progress?.state === 'error' || progress?.state === 'canceled' ? t('panels.tryAgain') : t('panels.install')}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
