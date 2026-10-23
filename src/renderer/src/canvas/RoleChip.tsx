import { useEffect, useRef, useState } from 'react'
import { useWorkspace } from '../store/workspace'

interface Props {
  roleId?: string
  onChange(roleId: string | undefined): void
  // Papel mudou mas o agente ainda roda com o antigo
  pendingRestart?: boolean
}

// Etiqueta do papel no cabeçalho do terminal. Clicar abre a lista de papéis.
export function RoleChip({ roleId, onChange, pendingRestart }: Props): React.JSX.Element {
  const roles = useWorkspace((s) => s.roles)
  const openRolesDialog = useWorkspace((s) => s.setRolesDialogOpen)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const role = roles.find((r) => r.id === roleId)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const pick = (id: string | undefined): void => {
    onChange(id)
    setOpen(false)
  }

  return (
    <div className="role-chip-wrap nodrag" ref={ref}>
      <button
        className={`role-chip${role ? '' : ' role-chip--empty'}`}
        style={role ? ({ '--role-color': role.color } as React.CSSProperties) : undefined}
        title={pendingRestart ? 'Reinicie o agente para aplicar o novo papel' : 'Trocar papel'}
        onClick={() => setOpen((o) => !o)}
      >
        {role ? role.name : '+ papel'}
        {pendingRestart && <span className="role-chip__pending">↻</span>}
      </button>
      {open && (
        <div className="menu role-menu">
          <button className="menu__item" onClick={() => pick(undefined)}>
            <span className="menu__dot" /> Sem papel
          </button>
          {roles.map((r) => (
            <button
              key={r.id}
              className={`menu__item${r.id === roleId ? ' is-active' : ''}`}
              onClick={() => pick(r.id)}
            >
              <span className="menu__dot" style={{ background: r.color, boxShadow: `0 0 6px ${r.color}` }} />
              {r.name}
            </button>
          ))}
          <div className="menu__divider" />
          <button
            className="menu__item"
            onClick={() => {
              setOpen(false)
              openRolesDialog(true)
            }}
          >
            Gerenciar papéis…
          </button>
        </div>
      )}
    </div>
  )
}
