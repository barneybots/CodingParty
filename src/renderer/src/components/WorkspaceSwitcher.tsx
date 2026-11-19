import { useEffect, useRef, useState } from 'react'
import { useWorkspace } from '../store/workspace'
import { createWorkspace, deleteWorkspace, renameWorkspace, switchWorkspace, unloadWorkspace } from '../store/persistence'
import { Icon } from './Icon'
import { askConfirm, showAlert } from '../dialogs/ConfirmDialog'
import { useT } from '../i18n'

// Nome do workspace na barra de título; clicar abre a lista para trocar, criar, renomear ou apagar.
export function WorkspaceSwitcher(): React.JSX.Element {
  const { t } = useT()
  const name = useWorkspace((s) => s.name)
  const workspaces = useWorkspace((s) => s.workspaces)
  const currentId = useWorkspace((s) => s.workspaceId)
  const floor = useWorkspace((s) => s.floor)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<{ id: string | null; value: string } | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) {
        setOpen(false)
        setEditing(null)
      }
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const commit = async (): Promise<void> => {
    if (!editing) return
    if (editing.id) await renameWorkspace(editing.id, editing.value)
    else await createWorkspace(editing.value)
    setEditing(null)
    setOpen(false)
  }

  const remove = async (id: string, wsName: string, isFloor: boolean): Promise<void> => {
    if (!(await askConfirm({ title: t('shell.ws.deleteTitle', { name: wsName }), message: t('shell.ws.deleteMessage'), confirm: t('shell.ws.deleteConfirm'), danger: true }))) return
    // Num andar, pergunta também pelas worktrees (as branches ficam, podem ter trabalho para juntar)
    const removeWorktrees =
      isFloor &&
      (await askConfirm({ title: t('shell.ws.worktreesTitle'), message: t('shell.ws.worktreesMessage'), confirm: t('shell.ws.worktreesConfirm'), cancel: t('shell.ws.worktreesKeep'), danger: true, icon: 'tree' }))
    const failures = await deleteWorkspace(id, removeWorktrees)
    if (failures.length) {
      await showAlert(t('shell.ws.worktreesFailed'), `${t('shell.ws.worktreesFailedDetail')}\n\n${failures.join('\n')}`)
    }
  }

  return (
    <div className="ws-switcher" ref={ref}>
      <button className="ws-switcher__button" title={t('shell.switcher.tip')} onClick={() => setOpen((o) => !o)}>
        {floor && (
          <span className="floor-badge" title={t('shell.floorBranch', { branch: floor.branch })}>
            ⎇ {floor.branch.replace(/^spacepart\//, '')}
          </span>
        )}
        {name}
        <span className="ws-switcher__caret">▾</span>
      </button>
      {open && (
        <div className="menu ws-switcher__menu">
          {workspaces.map((w, i) =>
            editing?.id === w.id ? (
              <WorkspaceNameInput key={w.id} editing={editing} setEditing={setEditing} commit={commit} />
            ) : (
              <div key={w.id} className={`menu__row${w.id === currentId ? ' is-active' : ''}`}>
                <button
                  className="menu__item"
                  onClick={() => {
                    switchWorkspace(w.id)
                    setOpen(false)
                  }}
                >
                  <span className="menu__index">{w.floor ? '⎇' : i + 1}</span>
                  {w.name}
                </button>
                {workspaces.length > 1 && (
                  <button
                    className="icon-button"
                    title={t('shell.switcher.unloadTip')}
                    onClick={() => {
                      void unloadWorkspace(w.id)
                      setOpen(false)
                    }}
                  >
                    <Icon name="power" size={14} />
                  </button>
                )}
                <button className="icon-button" title={t('common.rename')} onClick={() => setEditing({ id: w.id, value: w.name })}>
                  <Icon name="pencil" size={14} />
                </button>
                {workspaces.length > 1 && (
                  <button className="icon-button icon-button--danger" title={t('shell.delete')} onClick={() => remove(w.id, w.name, Boolean(w.floor))}>
                    <Icon name="close" size={14} />
                  </button>
                )}
              </div>
            )
          )}
          <div className="menu__divider" />
          {editing?.id === null ? (
            <WorkspaceNameInput editing={editing} setEditing={setEditing} commit={commit} />
          ) : (
            <button className="menu__item" onClick={() => setEditing({ id: null, value: '' })}>
              + {t('shell.newWorkspace')}
            </button>
          )}
          <button
            className="menu__item"
            title={t('shell.switcher.floorTip')}
            onClick={() => {
              setOpen(false)
              useWorkspace.getState().setFloorDialogOpen(true)
            }}
          >
            ⎇ {t('shell.switcher.newFloor')}
          </button>
          {floor && (
            <button
              className="menu__item"
              title={t('shell.landTip')}
              onClick={() => {
                setOpen(false)
                useWorkspace.getState().setLandDialogOpen(true)
              }}
            >
              ⤓ {t('shell.switcher.land')}
            </button>
          )}
          <button
            className="menu__item"
            title={t('shell.switcher.backupsTip')}
            onClick={() => {
              setOpen(false)
              useWorkspace.getState().setBackupsDialogOpen(true)
            }}
          >
            ↺ {t('shell.palette.backups')}
          </button>
        </div>
      )}
    </div>
  )
}

function WorkspaceNameInput({
  editing,
  setEditing,
  commit
}: {
  editing: { id: string | null; value: string }
  setEditing(e: { id: string | null; value: string } | null): void
  commit(): void
}): React.JSX.Element {
  const { t } = useT()
  return (
    <input
      className="input menu__input"
      autoFocus
      placeholder={t('shell.workspaceName')}
      value={editing.value}
      onChange={(e) => setEditing({ ...editing, value: e.target.value })}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setEditing(null)
      }}
    />
  )
}
