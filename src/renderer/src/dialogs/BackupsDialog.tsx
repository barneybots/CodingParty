import { useEffect, useState } from 'react'
import type { WorkspaceBackup } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { restoreBackup } from '../store/persistence'
import { askConfirm } from '../dialogs/ConfirmDialog'

export function BackupsDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.backupsDialogOpen)
  return open ? <BackupsList /> : null
}

const when = (b: WorkspaceBackup): string =>
  new Date(b.savedAt).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

// Cópias de segurança do workspace aberto: uma por dia (as 7 últimas) e a de antes da última volta.
// Voltar troca o canvas pela cópia; o estado atual vira "antes de voltar", então dá para desfazer.
function BackupsList(): React.JSX.Element {
  const { workspaceId, name, setBackupsDialogOpen } = useWorkspace.getState()
  const [backups, setBackups] = useState<WorkspaceBackup[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = (): void => setBackupsDialogOpen(false)

  useEffect(() => {
    void window.spacepart.workspace.backups(workspaceId).then(setBackups)
  }, [workspaceId])

  const restore = async (b: WorkspaceBackup): Promise<void> => {
    const label = b.name === 'antes-de-voltar' ? 'o estado de antes da última volta' : `a cópia de ${when(b)}`
    if (!(await askConfirm({ title: `Voltar "${name}" para ${label}?`, message: 'Terminais que não estão na cópia serão encerrados.', confirm: 'Voltar para a cópia', icon: 'history' }))) return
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
        <h2 className="dialog__title">Cópias de segurança</h2>
        <p className="dialog__subtitle">
          O CodingParty guarda uma cópia de <strong>{name}</strong> por dia, na primeira mudança do dia, e mantém as 7 últimas.
        </p>

        {backups === null ? (
          <span className="field__hint">Carregando…</span>
        ) : backups.length === 0 ? (
          <p className="dialog__notice">Ainda não há cópias deste workspace. A primeira é feita na primeira mudança de amanhã.</p>
        ) : (
          <ul className="backup-list">
            {backups.map((b) => (
              <li key={b.name} className="backup-list__row">
                <span className="backup-list__name">{b.name === 'antes-de-voltar' ? 'Antes da última volta' : when(b)}</span>
                <span className="backup-list__meta">
                  {b.nodes} {b.nodes === 1 ? 'item' : 'itens'}
                </span>
                <button className="button" disabled={busy} onClick={() => void restore(b)}>
                  Voltar para esta
                </button>
              </li>
            ))}
          </ul>
        )}

        {error && <p className="dialog__error">{error}</p>}

        <div className="dialog__actions">
          <button type="button" className="button" onClick={() => window.spacepart.workspace.openBackups(workspaceId)}>
            Abrir a pasta
          </button>
          <button type="button" className="button button--primary" autoFocus onClick={close}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}
