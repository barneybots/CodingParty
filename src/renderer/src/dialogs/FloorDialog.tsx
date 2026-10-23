import { useState } from 'react'
import { useWorkspace } from '../store/workspace'
import { createFloor } from '../store/persistence'

export function FloorDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.floorDialogOpen)
  return open ? <FloorForm /> : null
}

// Cria um andar: cópia do workspace em que cada repositório git dos terminais ganha uma
// worktree numa branch nova. Bom para testar algo arriscado sem mexer no trabalho atual.
function FloorForm(): React.JSX.Element {
  const { name, nodes, setFloorDialogOpen } = useWorkspace.getState()
  const [floorName, setFloorName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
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
      if (result.unchanged.length) {
        setNotice(`Andar criado. Estas pastas não são repositórios git e foram usadas como estão: ${result.unchanged.join(', ')}`)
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

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog" onSubmit={create} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">Novo andar</h2>
        <p className="dialog__subtitle">
          Uma cópia de <strong>{name}</strong> onde cada repositório git dos terminais ganha uma git worktree numa
          branch nova. Os agentes do andar trabalham nela sem mexer no código do workspace original.
        </p>

        <label className="field">
          <span className="field__label">Nome do andar</span>
          <input
            className="input"
            value={floorName}
            autoFocus
            placeholder="ex.: nova autenticação"
            onChange={(e) => setFloorName(e.target.value)}
          />
          <span className="field__hint">Vira o nome da branch (spacepart/…) e da pasta da worktree.</span>
        </label>

        <div className="field">
          <span className="field__label">Pastas dos terminais</span>
          {folders.length ? (
            <ul className="floor-folders">
              {folders.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : (
            <span className="field__hint">Nenhum terminal local com pasta definida.</span>
          )}
          <span className="field__hint">A worktree parte do último commit: mudanças não commitadas não vão para o andar.</span>
        </div>

        {error && <p className="dialog__error">{error}</p>}
        {notice && <p className="dialog__notice">{notice}</p>}

        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            {notice ? 'Fechar' : 'Cancelar'}
          </button>
          {!notice && (
            <button type="submit" className="button button--primary" disabled={busy || !floorName.trim() || !folders.length}>
              {busy ? 'Criando…' : 'Criar andar'}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
