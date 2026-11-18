import { useEffect, useRef, useState } from 'react'
import {
  AGENT_LABELS,
  AI_AGENTS,
  CLAUDE_MODELS,
  NODE_COLORS,
  PERMISSION_LABELS,
  type AgentKind,
  type ClaudeModel,
  type Role,
  type RolePermissions
} from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { ROLE_PRESETS, type RolePreset } from './rolePresets'
import { askConfirm } from '../dialogs/ConfirmDialog'

const KINDS: AgentKind[] = AI_AGENTS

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

  // Papel novo em branco ou a partir de um modelo pronto
  const add = (preset?: RolePreset): void => {
    const taken = new Set(roles.map((r) => r.id))
    let id = 'novo-papel'
    for (let i = 2; taken.has(id); i++) id = `novo-papel-${i}`
    const { summary: _, ...fromPreset } = preset ?? { summary: '' }
    const role: Role = {
      id,
      name: 'Novo papel',
      color: NODE_COLORS[roles.length % NODE_COLORS.length],
      instructions: '',
      ...fromPreset
    }
    setDraft([...roles, role])
    setSelectedId(id)
  }

  const setPermission = (key: keyof RolePermissions, allowed: boolean): void => {
    const next = { ...(selected?.permissions ?? {}) }
    if (allowed) delete next[key]
    else next[key] = false
    update({ permissions: Object.keys(next).length ? next : undefined })
  }

  const remove = async (): Promise<void> => {
    if (!selected || !(await askConfirm({ title: `Apagar o papel "${selected.name}"?`, message: 'Terminais com esse papel ficam sem papel.', confirm: 'Apagar papel', danger: true }))) return
    const rest = roles.filter((r) => r.id !== selectedId)
    setDraft(rest)
    setSelectedId(rest[0]?.id)
  }

  const restoreDefaults = async (): Promise<void> => {
    if (!(await askConfirm({ title: 'Restaurar os papéis padrão?', message: 'Papéis criados por você continuam na lista.', confirm: 'Restaurar', icon: 'restart' }))) return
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
      <div className="dialog dialog--wide dialog--scroll" onKeyDown={(e) => e.key === 'Escape' && close()}>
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
                <span className="menu__dot" style={{ background: r.color }} />
                {r.name || 'Sem nome'}
              </button>
            ))}
            <NewRoleButton onPick={add} />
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
                  {NODE_COLORS.map((c) => (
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
              <div className="field">
                <span className="field__label">Tipo e modelo sugeridos</span>
                <div className="role-defaults">
                  <select
                    className="input"
                    aria-label="Tipo sugerido"
                    value={selected.defaultKind ?? ''}
                    onChange={(e) => update({ defaultKind: (e.target.value || undefined) as AgentKind | undefined })}
                  >
                    <option value="">Qualquer tipo</option>
                    {KINDS.map((k) => (
                      <option key={k} value={k}>
                        {AGENT_LABELS[k]}
                      </option>
                    ))}
                  </select>
                  <select
                    className="input"
                    aria-label="Modelo sugerido"
                    value={selected.defaultModel ?? ''}
                    disabled={selected.defaultKind !== 'claude'}
                    onChange={(e) => update({ defaultModel: (e.target.value || undefined) as ClaudeModel | undefined })}
                  >
                    {CLAUDE_MODELS.map((m) => (
                      <option key={m.label} value={m.id ?? ''}>
                        {m.id ? m.label : 'Modelo padrão'}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="field__hint">Ao escolher este papel para um agente novo ou numa equipe pronta, o tipo e o modelo já vêm assim.</span>
              </div>
              <div className="field">
                <span className="field__label">O que pode fazer</span>
                <div className="perm-grid">
                  {PERMISSION_LABELS.map((p) => {
                    // Quem só coordena não roda comandos (nem como administrador)
                    const forced = selected.coordinatorOnly && (p.key === 'commands' || p.key === 'admin')
                    const allowed = !forced && selected.permissions?.[p.key] !== false
                    return (
                      <label key={p.key} className={`perm${allowed ? ' is-on' : ''}${forced ? ' is-forced' : ''}`} title={p.hint}>
                        <input
                          type="checkbox"
                          checked={allowed}
                          disabled={forced}
                          onChange={(e) => setPermission(p.key, e.target.checked)}
                        />
                        <span>{p.label}</span>
                      </label>
                    )
                  })}
                </div>
                <span className="field__hint">
                  No Claude Code e no OpenCode vira bloqueio de verdade; no Freebuff e no Codex, vai como instrução. Vale para
                  agentes iniciados depois da mudança.
                </span>
              </div>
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

// "+ Novo papel": em branco ou a partir de um modelo pronto
function NewRoleButton({ onPick }: { onPick(preset?: RolePreset): void }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])
  const pick = (preset?: RolePreset): void => {
    setOpen(false)
    onPick(preset)
  }
  return (
    <div className="roles__new" ref={ref}>
      <button className="roles__add" onClick={() => setOpen((o) => !o)}>
        + Novo papel
      </button>
      {open && (
        <div className="menu roles__presets">
          <button className="menu__item" onClick={() => pick()}>
            <span>Em branco</span>
          </button>
          <div className="menu__label">A partir de um modelo</div>
          {ROLE_PRESETS.map((p) => (
            <button key={p.name} className="menu__item" onClick={() => pick(p)}>
              <span className="menu__dot" style={{ background: p.color }} />
              <span>{p.name}</span>
              <span className="menu__hint">{p.summary}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
