import { useState } from 'react'
import { NEON_COLORS, type Role } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'

const slug = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'papel'

export function RolesDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.rolesDialogOpen)
  // Desmonta ao fechar: a edição sempre começa da versão salva
  return open ? <RolesEditor /> : null
}

function RolesEditor(): React.JSX.Element {
  const { roles: saved, setRoles, setRolesDialogOpen } = useWorkspace.getState()
  const [roles, setDraft] = useState<Role[]>(saved)
  const [selectedId, setSelectedId] = useState(saved[0]?.id)
  const [saving, setSaving] = useState(false)
  const selected = roles.find((r) => r.id === selectedId)
  const close = (): void => setRolesDialogOpen(false)

  const update = (patch: Partial<Role>): void =>
    setDraft(roles.map((r) => (r.id === selectedId ? { ...r, ...patch } : r)))

  const add = (): void => {
    const taken = new Set(roles.map((r) => r.id))
    let id = 'novo-papel'
    for (let i = 2; taken.has(id); i++) id = `novo-papel-${i}`
    const role: Role = {
      id,
      name: 'Novo papel',
      color: NEON_COLORS[roles.length % NEON_COLORS.length],
      instructions: ''
    }
    setDraft([...roles, role])
    setSelectedId(id)
  }

  const remove = (): void => {
    if (!selected || !window.confirm(`Apagar o papel "${selected.name}"? Terminais com esse papel ficam sem papel.`)) return
    const rest = roles.filter((r) => r.id !== selectedId)
    setDraft(rest)
    setSelectedId(rest[0]?.id)
  }

  const restoreDefaults = async (): Promise<void> => {
    if (!window.confirm('Restaurar os papéis padrão? Papéis criados por você continuam na lista.')) return
    const defaults = await window.spacepart.roles.defaults()
    const custom = roles.filter((r) => !defaults.some((d) => d.id === r.id))
    setDraft([...defaults, ...custom])
    setSelectedId(defaults[0]?.id)
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    // Papéis novos ganham um id a partir do nome (os terminais guardam o id)
    const taken = new Set<string>()
    const finalRoles = roles.map((r) => {
      let id = r.id.startsWith('novo-papel') ? slug(r.name) : r.id
      for (let i = 2; taken.has(id); i++) id = `${slug(r.name)}-${i}`
      taken.add(id)
      return { ...r, id, name: r.name.trim() || 'Sem nome' }
    })
    await window.spacepart.roles.save(finalRoles)
    setRoles(finalRoles)
    setSaving(false)
    close()
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog dialog--wide" onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">Papéis</h2>
        <p className="dialog__subtitle">
          Instruções reutilizáveis para os agentes. O papel entra nas instruções do agente quando ele inicia.
        </p>

        <div className="roles">
          <div className="roles__list">
            {roles.map((r) => (
              <button
                key={r.id}
                className={`roles__item${r.id === selectedId ? ' is-active' : ''}`}
                onClick={() => setSelectedId(r.id)}
              >
                <span className="menu__dot" style={{ background: r.color, boxShadow: `0 0 6px ${r.color}` }} />
                {r.name || 'Sem nome'}
              </button>
            ))}
            <button className="roles__add" onClick={add}>
              + Novo papel
            </button>
          </div>

          {selected ? (
            <div className="roles__editor">
              <label className="field">
                <span className="field__label">Nome</span>
                <input className="input" value={selected.name} onChange={(e) => update({ name: e.target.value })} />
              </label>
              <div className="field">
                <span className="field__label">Cor</span>
                <div className="swatches">
                  {NEON_COLORS.map((c) => (
                    <button
                      key={c}
                      className={`swatch${c === selected.color ? ' is-active' : ''}`}
                      style={{ background: c }}
                      onClick={() => update({ color: c })}
                    />
                  ))}
                </div>
              </div>
              <label className="field field--grow">
                <span className="field__label">Instruções</span>
                <textarea
                  className="input textarea"
                  value={selected.instructions}
                  placeholder="O que esse agente faz, como deve trabalhar e como deve responder."
                  onChange={(e) => update({ instructions: e.target.value })}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={Boolean(selected.coordinatorOnly)}
                  onChange={(e) => update({ coordinatorOnly: e.target.checked })}
                />
                <span>
                  <strong>Só coordena</strong>
                  <span className="field__hint">
                    No Claude Code, bloqueia comandos e edição de arquivos: o agente só planeja e delega. Com o segundo
                    cérebro ligado, ele ainda pode escrever nele.
                  </span>
                </span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={Boolean(selected.usesSecondBrain)}
                  onChange={(e) => update({ usesSecondBrain: e.target.checked })}
                />
                <span>
                  <strong>Usa o segundo cérebro</strong>
                  <span className="field__hint">
                    Lê as suas notas (pasta nas Configurações) antes de planejar e registra nelas o que foi feito.
                  </span>
                </span>
              </label>
              <button className="button button--danger-text" onClick={remove}>
                Apagar papel
              </button>
            </div>
          ) : (
            <div className="roles__editor roles__empty">Crie um papel para começar.</div>
          )}
        </div>

        <div className="dialog__actions">
          <button className="button button--left" onClick={restoreDefaults}>
            Restaurar padrões
          </button>
          <button className="button" onClick={close}>
            Cancelar
          </button>
          <button className="button button--primary" disabled={saving} onClick={save}>
            Salvar papéis
          </button>
        </div>
      </div>
    </div>
  )
}
