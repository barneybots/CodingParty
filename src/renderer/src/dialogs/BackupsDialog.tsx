import { useEffect, useState } from 'react'
import type { WorkspaceBackup } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { restoreBackup } from '../store/persistence'
import { askConfirm } from '../dialogs/ConfirmDialog'
import { useT } from '../i18n'

export function BackupsDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.backupsDialogOpen)
  return open ? <BackupsList /> : null
}

const when = (b: WorkspaceBackup, locale: string): string =>
  new Date(b.savedAt).toLocaleString(locale, { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

// Cópias de segurança do workspace aberto: uma por dia (as 7 últimas) e a de antes da última volta.
// Voltar troca o projeto pela cópia; o estado atual vira "antes de voltar", então dá para desfazer.
function BackupsList(): React.JSX.Element {
  const { t, tn, locale } = useT()
  const { workspaceId, name, setBackupsDialogOpen } = useWorkspace.getState()
  const [backups, setBackups] = useState<WorkspaceBackup[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = (): void => setBackupsDialogOpen(false)
  // O nome vai em negrito no meio da frase
  const [subtitleBefore, subtitleAfter = ''] = t('panels.backupsSubtitle').split('{name}')

  useEffect(() => {
    void window.spacepart.workspace.backups(workspaceId).then(setBackups)
  }, [workspaceId])

  const restore = async (b: WorkspaceBackup): Promise<void> => {
    const label = b.name === 'antes-de-voltar' ? t('panels.beforeRestoreLabel') : t('panels.copyFrom', { when: when(b, locale) })
    if (!(await askConfirm({ title: t('panels.restoreConfirmTitle', { name, label }), message: t('panels.restoreConfirmMessage'), confirm: t('panels.restoreConfirm'), icon: 'history' }))) return
    setBusy(true)
    setError(null)
    try {
      await restoreBackup(b.name)
      close()
    } catch (err) {
      setError(String(err).replace(/^.*Error: /, ''))
      setBusy(false)
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog" onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{t('panels.backupsTitle')}</h2>
        <p className="dialog__subtitle">
          {subtitleBefore}
          <strong>{name}</strong>
          {subtitleAfter}
        </p>

        {backups === null ? (
          <span className="field__hint">{t('common.loading')}</span>
        ) : backups.length === 0 ? (
          <p className="dialog__notice">{t('panels.backupsEmpty')}</p>
        ) : (
          <ul className="backup-list">
            {backups.map((b) => (
              <li key={b.name} className="backup-list__row">
                <span className="backup-list__name">{b.name === 'antes-de-voltar' ? t('panels.beforeRestore') : when(b, locale)}</span>
                <span className="backup-list__meta">
                  {tn('panels.items', b.nodes)}
                </span>
                <button className="button" disabled={busy} onClick={() => void restore(b)}>
                  {t('panels.restoreThis')}
                </button>
              </li>
            ))}
          </ul>
        )}

        {error && <p className="dialog__error">{error}</p>}

        <div className="dialog__actions">
          <button type="button" className="button" onClick={() => window.spacepart.workspace.openBackups(workspaceId)}>
            {t('panels.openFolder')}
          </button>
          <button type="button" className="button button--primary" autoFocus onClick={close}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  )
}
