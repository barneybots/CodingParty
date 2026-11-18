import { useEffect, useRef, useState } from 'react'
import { useWorkspace } from '../store/workspace'
import { createWorkspace, deleteWorkspace, renameWorkspace, switchWorkspace, unloadWorkspace } from '../store/persistence'
import { Icon } from './Icon'
import { askConfirm, showAlert } from '../dialogs/ConfirmDialog'

// Nome do workspace na barra de título; clicar abre a lista para trocar, criar, renomear ou apagar.
export function WorkspaceSwitcher(): React.JSX.Element {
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
    if (!(await askConfirm({ title: `Apagar o workspace "${wsName}"?`, message: 'Os terminais dele serão encerrados e o arquivo vai para a Lixeira.', confirm: 'Apagar workspace', danger: true }))) return
    // Num andar, pergunta também pelas worktrees (as branches ficam, podem ter trabalho para juntar)
    const removeWorktrees =
      isFloor &&
      (await askConfirm({ title: 'Remover também as pastas das worktrees?', message: 'As pastas das git worktrees deste andar serão apagadas. As branches continuam no repositório.', confirm: 'Remover pastas', cancel: 'Manter pastas', danger: true, icon: 'tree' }))
    const failures = await deleteWorkspace(id, removeWorktrees)
    if (failures.length) {
      await showAlert('Algumas worktrees não foram removidas', `Talvez tenham mudanças não commitadas.\n\n${failures.join('\n')}`)
    }
  }

  return (
    <div className="ws-switcher" ref={ref}>
      <button className="ws-switcher__button" title="Trocar de workspace · Ctrl+Shift+PageUp/PageDown" onClick={() => setOpen((o) => !o)}>
        {floor && (
          <span className="floor-badge" title={`Andar na branch ${floor.branch}`}>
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
                    title="Descarregar: encerra os processos e libera memória. Voltam ao abrir de novo."
                    onClick={() => {
                      void unloadWorkspace(w.id)
                      setOpen(false)
                    }}
                  >
                    <Icon name="power" size={14} />
                  </button>
                )}
                <button className="icon-button" title="Renomear" onClick={() => setEditing({ id: w.id, value: w.name })}>
                  <Icon name="pencil" size={14} />
                </button>
                {workspaces.length > 1 && (
                  <button className="icon-button icon-button--danger" title="Apagar" onClick={() => remove(w.id, w.name, Boolean(w.floor))}>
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
              + Novo workspace
            </button>
          )}
          <button
            className="menu__item"
            title="Cópia deste workspace em git worktrees, numa branch nova"
            onClick={() => {
              setOpen(false)
              useWorkspace.getState().setFloorDialogOpen(true)
            }}
          >
            ⎇ Novo andar deste workspace…
          </button>
          {floor && (
            <button
              className="menu__item"
              title="Trazer o trabalho do andar de volta ao projeto"
              onClick={() => {
                setOpen(false)
                useWorkspace.getState().setLandDialogOpen(true)
              }}
            >
              ⤓ Aterrissar este andar…
            </button>
          )}
          <button
            className="menu__item"
            title="Uma cópia por dia, as 7 últimas"
            onClick={() => {
              setOpen(false)
              useWorkspace.getState().setBackupsDialogOpen(true)
            }}
          >
            ↺ Voltar a uma cópia deste workspace…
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
  return (
    <input
      className="input menu__input"
      autoFocus
      placeholder="Nome do workspace"
      value={editing.value}
      onChange={(e) => setEditing({ ...editing, value: e.target.value })}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setEditing(null)
      }}
    />
  )
}
