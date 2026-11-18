import { useEffect, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { AGENT_LABELS, AI_AGENTS, CLAUDE_MODELS, type AgentKind, type ClaudeModel, type Role, type SavedTeam, cloudSyncFolder, cloudSyncWarning } from '@shared/ipc'
import { terminalSizeFor } from '../agents'
import { AgentPicker } from '../components/AgentPicker'
import { useWorkspace, type AppNode } from '../store/workspace'
import { ensureRole } from '../store/persistence'
import { fitAll, viewportCenter } from './actions'
import { buildTeam, savedTemplate, TEAMS, type MemberChoice, type TeamTemplate } from './teams'
import { GALLERY } from './partituras'
import { openPartituraFile } from './PartituraDialogs'
import { askConfirm } from '../dialogs/ConfirmDialog'

const KINDS: AgentKind[] = AI_AGENTS

// Escolha inicial de cada membro: o tipo fixado no modelo de equipe, o sugerido pelo papel ou o padrão
const initialChoices = (template: TeamTemplate, kind: AgentKind, roles: Role[]): MemberChoice[] =>
  template.members.map((m) => {
    const role = roles.find((r) => r.id === m.roleId)
    return { kind: m.kind ?? role?.defaultKind ?? kind, model: m.model ?? role?.defaultModel }
  })

export function TeamsDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.teamsDialogOpen)
  return open ? <TeamsForm /> : null
}

function TeamsForm(): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
  const { lastCwd, lastKind, setTeamsDialogOpen, addTeam } = useWorkspace.getState()
  const roles = useWorkspace((s) => s.roles)
  const defaultKind: AgentKind = lastKind === 'shell' ? 'claude' : lastKind
  const [saved, setSaved] = useState<SavedTeam[]>([])
  useEffect(() => {
    window.spacepart.teams.list().then(setSaved)
  }, [])
  const templates: TeamTemplate[] = [
    ...GALLERY.map((p) => ({ ...savedTemplate(p.equipe), tag: 'partitura' })),
    ...TEAMS,
    ...saved.map((t) => ({ ...savedTemplate(t), tag: 'sua' }))
  ]
  const [templateId, setTemplateId] = useState('codigo')
  const template = templates.find((t) => t.id === templateId) ?? TEAMS[0]
  const [choices, setChoices] = useState(() => initialChoices(template, defaultKind, roles))
  const [cwd, setCwd] = useState(lastCwd ?? '')
  const cloud = cloudSyncFolder(cwd)
  const close = (): void => setTeamsDialogOpen(false)

  const pickTemplate = (t: TeamTemplate): void => {
    setTemplateId(t.id)
    setChoices(initialChoices(t, defaultKind, roles))
  }
  const removeSaved = async (t: TeamTemplate): Promise<void> => {
    if (!(await askConfirm({ title: `Apagar a equipe salva "${t.name}"?`, confirm: 'Apagar equipe', danger: true, icon: 'team' }))) return
    setSaved(await window.spacepart.teams.remove(t.id))
    if (templateId === t.id) pickTemplate(TEAMS[1])
  }
  const setChoice = (i: number, patch: Partial<MemberChoice>): void =>
    setChoices((all) => all.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  // "Todos" troca o tipo de todo mundo; o modelo do Claude fica onde já havia um
  const setAll = (kind: AgentKind): void => setChoices((all) => all.map((c) => ({ ...c, kind })))
  const allSame = choices.every((c) => c.kind === choices[0]?.kind) ? choices[0]?.kind : undefined

  const create = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    // Papéis padrão que a pessoa tenha apagado voltam para a equipe funcionar
    for (const m of template.members) if (m.roleId) await ensureRole(m.roleId)
    const { terminalSize, terminalFontSize } = useWorkspace.getState().prefs
    const sizeOf = (k: AgentKind): { width: number; height: number } => terminalSizeFor(k, terminalSize, terminalFontSize)
    addTeam(buildTeam(template, choices, cwd.trim(), sizeOf), viewportCenter(rf))
    close()
    setTimeout(() => fitAll(rf), 50)
  }

  const pickFolder = async (): Promise<void> => {
    const folder = await window.spacepart.dialog.pickFolder(cwd || undefined)
    if (folder) setCwd(folder)
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog dialog--wide dialog--scroll teams2" onSubmit={create} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div className="teams2__head">
          <div>
            <h2 className="dialog__title">Equipe pronta</h2>
            <p className="teams2__lead">Agentes com papéis, já ligados e dentro de um grupo.</p>
          </div>
          <button
            type="button"
            className="button"
            onClick={() => {
              close()
              void openPartituraFile()
            }}
          >
            Abrir partitura…
          </button>
        </div>

        <section className="teams2__step">
          <h3 className="teams2__title">
            <span className="teams2__num">1</span>Escolha a equipe
          </h3>
          <div className="teams2__grid">
            {templates.map((t) => {
              const extras = [
                ...(t.note ? ['nota'] : []),
                ...(t.portal ? ['portal'] : []),
                ...(t.saved?.extras.map((x) => (x.type === 'board' ? 'quadro' : 'nota')) ?? [])
              ]
              return (
                <div key={t.id} className="team-card-wrap">
                  <button
                    type="button"
                    className={`teams2__card${t.id === templateId ? ' is-active' : ''}`}
                    aria-pressed={t.id === templateId}
                    onClick={() => pickTemplate(t)}
                  >
                    <span className="teams2__card-top">
                      <span className="teams2__card-name">{t.name}</span>
                      {t.tag && <span className={`teams2__tag teams2__tag--${t.tag}`}>{t.tag === 'sua' ? 'salva' : t.tag}</span>}
                    </span>
                    <span className="teams2__card-desc">{t.description}</span>
                    <span className="teams2__card-foot">
                      <span className="teams2__dots" aria-hidden="true">
                        {t.members.map((m) => (
                          <i key={m.title} style={{ background: roles.find((r) => r.id === m.roleId)?.color ?? 'var(--text-dim)' }} />
                        ))}
                      </span>
                      {t.members.length} {t.members.length === 1 ? 'agente' : 'agentes'}
                      {extras.length > 0 && <span className="teams2__extras">+ {[...new Set(extras)].join(', ')}</span>}
                    </span>
                  </button>
                  {t.tag === 'sua' && (
                    <button type="button" className="icon-button icon-button--danger team-card__remove" title="Apagar esta equipe salva" onClick={() => removeSaved(t)}>
                      ×
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </section>

        <section className="teams2__step">
          <div className="teams2__title-row">
            <h3 className="teams2__title">
              <span className="teams2__num">2</span>Quem faz cada papel
            </h3>
            <span className="teams2__all">
              Todos como
              <AgentPicker label="Mesmo agente para todos" kinds={KINDS} value={allSame} placeholder="Misturado" onChange={setAll} />
            </span>
          </div>
        <div className="teams2__members">
          {template.members.map((m, i) => {
            const role = roles.find((r) => r.id === m.roleId)
            const choice = choices[i]
            const lockLost = role?.coordinatorOnly && choice.kind !== 'claude'
            return (
              <div key={m.title} className="team-member teams2__member">
                <span className="team-member__name" style={{ '--role-color': role?.color } as React.CSSProperties}>
                  {m.title}
                </span>
                <AgentPicker
                  label={`Tipo de ${m.title}`}
                  kinds={[...KINDS, 'shell' as AgentKind]}
                  value={choice.kind}
                  onChange={(kind) => setChoice(i, { kind })}
                />
                {choice.kind === 'claude' ? (
                  <select
                    className="input team-member__select"
                    aria-label={`Modelo de ${m.title}`}
                    value={choice.model ?? ''}
                    onChange={(e) => setChoice(i, { model: (e.target.value || undefined) as ClaudeModel | undefined })}
                  >
                    {CLAUDE_MODELS.map((cm) => (
                      <option key={cm.label} value={cm.id ?? ''}>
                        {cm.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span />
                )}
                {lockLost && (
                  <span className="team-member__warn">
                    A trava de “só coordena” só funciona no Claude Code; em outro tipo, o papel vale só como instrução.
                  </span>
                )}
              </div>
            )
          })}
        </div>
        </section>

        <label className="field teams2__step">
          <span className="teams2__title">
            <span className="teams2__num">3</span>Pasta do projeto
          </span>
          <div className="input-row">
            <input className="input" value={cwd} placeholder="Pasta pessoal do usuário" onChange={(e) => setCwd(e.target.value)} />
            <button type="button" className="button" onClick={pickFolder}>
              Escolher…
            </button>
          </div>
          {cloud && <span className="field__hint field__hint--warn">{cloudSyncWarning(cloud)}</span>}
        </label>

        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            Cancelar
          </button>
          <button type="submit" className="button button--primary">
            Criar {template.name.toLowerCase()}
          </button>
        </div>
      </form>
    </div>
  )
}
