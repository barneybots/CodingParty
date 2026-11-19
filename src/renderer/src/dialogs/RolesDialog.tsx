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
import { useT } from '../i18n'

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
  const { t } = useT()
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
    const { nameKey, summaryKey: _, ...fromPreset }: Partial<RolePreset> = preset ?? {}
    const role: Role = {
      id,
      name: t(nameKey ?? 'agents.roles.newRoleName'),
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
    if (!selected || !(await askConfirm({ title: t('agents.roles.deleteTitle', { name: selected.name }), message: t('agents.roles.deleteMessage'), confirm: t('agents.roles.deleteConfirm'), danger: true }))) return
    const rest = roles.filter((r) => r.id !== selectedId)
    setDraft(rest)
    setSelectedId(rest[0]?.id)
  }

  const restoreDefaults = async (): Promise<void> => {
    if (!(await askConfirm({ title: t('agents.roles.restoreTitle'), message: t('agents.roles.restoreMessage'), confirm: t('agents.roles.restoreConfirm'), icon: 'restart' }))) return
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
      return { ...r, id, name: r.name.trim() || t('agents.roles.untitled') }
    })
    await window.spacepart.roles.save(finalRoles)
    setRoles(finalRoles)
    setSaving(false)
    close()
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog dialog--wide dialog--scroll" onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{t('agents.roles.title')}</h2>
        <p className="dialog__subtitle">{t('agents.roles.subtitle')}</p>

        <div className="roles">
          <div className="roles__list">
            {roles.map((r) => (
              <button
                key={r.id}
                className={`roles__item${r.id === selectedId ? ' is-active' : ''}`}
                onClick={() => setSelectedId(r.id)}
              >
                <span className="menu__dot" style={{ background: r.color }} />
                {r.name || t('agents.roles.untitled')}
              </button>
            ))}
            <NewRoleButton onPick={add} />
          </div>

          {selected ? (
            <div className="roles__editor">
              <label className="field">
                <span className="field__label">{t('agents.name')}</span>
                <input className="input" value={selected.name} onChange={(e) => update({ name: e.target.value })} />
              </label>
              <div className="field">
                <span className="field__label">{t('agents.roles.color')}</span>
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
                <span className="field__label">{t('agents.roles.instructions')}</span>
                <textarea
                  className="input textarea"
                  value={selected.instructions}
                  placeholder={t('agents.roles.instructionsPlaceholder')}
                  onChange={(e) => update({ instructions: e.target.value })}
                />
              </label>
              <div className="field">
                <span className="field__label">{t('agents.roles.suggested')}</span>
                <div className="role-defaults">
                  <select
                    className="input"
                    aria-label={t('agents.roles.suggestedKind')}
                    value={selected.defaultKind ?? ''}
                    onChange={(e) => update({ defaultKind: (e.target.value || undefined) as AgentKind | undefined })}
                  >
                    <option value="">{t('agents.roles.anyKind')}</option>
                    {KINDS.map((k) => (
                      <option key={k} value={k}>
                        {AGENT_LABELS[k]}
                      </option>
                    ))}
                  </select>
                  <select
                    className="input"
                    aria-label={t('agents.roles.suggestedModel')}
                    value={selected.defaultModel ?? ''}
                    disabled={selected.defaultKind !== 'claude'}
                    onChange={(e) => update({ defaultModel: (e.target.value || undefined) as ClaudeModel | undefined })}
                  >
                    {CLAUDE_MODELS.map((m) => (
                      <option key={m.label} value={m.id ?? ''}>
                        {m.id ? m.label : t('agents.roles.defaultModel')}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="field__hint">{t('agents.roles.suggestedHint')}</span>
              </div>
              <div className="field">
                <span className="field__label">{t('agents.roles.canDo')}</span>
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
                <span className="field__hint">{t('agents.roles.permHint')}</span>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={Boolean(selected.coordinatorOnly)}
                  onChange={(e) => update({ coordinatorOnly: e.target.checked })}
                />
                <span>
                  <strong>{t('agents.roles.coordOnly')}</strong>
                  <span className="field__hint">{t('agents.roles.coordOnlyHint')}</span>
                </span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={Boolean(selected.usesSecondBrain)}
                  onChange={(e) => update({ usesSecondBrain: e.target.checked })}
                />
                <span>
                  <strong>{t('agents.roles.secondBrain')}</strong>
                  <span className="field__hint">{t('agents.roles.secondBrainHint')}</span>
                </span>
              </label>
              <button className="button button--danger-text" onClick={remove}>
                {t('agents.roles.deleteConfirm')}
              </button>
            </div>
          ) : (
            <div className="roles__editor roles__empty">{t('agents.roles.empty')}</div>
          )}
        </div>

        <div className="dialog__actions">
          <button className="button button--left" onClick={restoreDefaults}>
            {t('agents.roles.restoreDefaults')}
          </button>
          <button className="button" onClick={close}>
            {t('common.cancel')}
          </button>
          <button className="button button--primary" disabled={saving} onClick={save}>
            {t('agents.roles.save')}
          </button>
        </div>
      </div>
    </div>
  )
}

// "+ Novo papel": em branco ou a partir de um modelo pronto
function NewRoleButton({ onPick }: { onPick(preset?: RolePreset): void }): React.JSX.Element {
  const { t } = useT()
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
        {t('agents.roles.newRole')}
      </button>
      {open && (
        <div className="menu roles__presets">
          <button className="menu__item" onClick={() => pick()}>
            <span>{t('agents.roles.blank')}</span>
          </button>
          <div className="menu__label">{t('agents.roles.fromPreset')}</div>
          {ROLE_PRESETS.map((p) => (
            <button key={p.nameKey} className="menu__item" onClick={() => pick(p)}>
              <span className="menu__dot" style={{ background: p.color }} />
              <span>{t(p.nameKey)}</span>
              <span className="menu__hint">{t(p.summaryKey)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
