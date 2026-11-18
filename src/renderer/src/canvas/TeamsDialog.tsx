import { useEffect, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { AGENT_LABELS, AI_AGENTS, CLAUDE_MODELS, type AgentKind, type ClaudeModel, type Role, type SavedTeam, cloudSyncFolder, cloudSyncWarning } from '@shared/ipc'
import { AGENT_STYLE, terminalSizeFor } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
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
      <form className="dialog dialog--wide dialog--scroll" onSubmit={create} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">Equipe pronta</h2>
        <div className="teams__top">
          <p className="dialog__subtitle">Agentes com papéis, já ligados e dentro de um grupo. As partituras vêm com quadro de tarefas e fluxo.</p>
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

        <div className="team-grid">
          {templates.map((t) => (
            <div key={t.id} className="team-card-wrap">
            <button
              type="button"
              className={`team-card${t.id === templateId ? ' is-active' : ''}`}
              onClick={() => pickTemplate(t)}
            >
              <span className="team-card__name">
                {t.name}
                {t.tag && <span className={`team-card__mine team-card__mine--${t.tag}`}>{t.tag}</span>}
              </span>
              <span className="team-card__desc">{t.description}</span>
              <span className="team-card__members">
                {t.members.map((m) => {
                  const role = roles.find((r) => r.id === m.roleId)
                  return (
                    <span key={m.title} className="team-card__member" style={{ '--role-color': role?.color } as React.CSSProperties}>
                      {m.title}
                    </span>
                  )
                })}
                {t.note && <span className="team-card__extra">+ nota</span>}
                {t.portal && <span className="team-card__extra">+ portal</span>}
                {t.saved?.extras.map((x) => (
                  <span key={x.key} className="team-card__extra">
                    + {x.type === 'board' ? 'quadro' : 'nota'}
                  </span>
                ))}
              </span>
            </button>
            {t.tag === 'sua' && (
              <button type="button" className="icon-button icon-button--danger team-card__remove" title="Apagar esta equipe salva" onClick={() => removeSaved(t)}>
                ×
              </button>
            )}
            </div>
          ))}
        </div>

        <div className="field">
          <span className="field__label">Agentes</span>
          <div className="segmented">
            {KINDS.map((k) => (
              <button
                type="button"
                key={k}
                className={`segmented__option${allSame === k ? ' is-active' : ''}`}
                title={`Todos como ${AGENT_LABELS[k]}`}
                onClick={() => setAll(k)}
              >
                <AgentGlyph kind={k} size={13} /> {AGENT_LABELS[k]}
              </button>
            ))}
          </div>
          <span className="field__hint">Escolha um tipo para todos, ou ajuste cada agente abaixo.</span>
        </div>

        <div className="team-members">
          {template.members.map((m, i) => {
            const role = roles.find((r) => r.id === m.roleId)
            const choice = choices[i]
            const lockLost = role?.coordinatorOnly && choice.kind !== 'claude'
            return (
              <div key={m.title} className="team-member">
                <span className="team-member__name" style={{ '--role-color': role?.color } as React.CSSProperties}>
                  {m.title}
                </span>
                <select
                  className="input team-member__select"
                  aria-label={`Tipo de ${m.title}`}
                  value={choice.kind}
                  onChange={(e) => setChoice(i, { kind: e.target.value as AgentKind })}
                >
                  {[...KINDS, 'shell' as AgentKind].map((k) => (
                    <option key={k} value={k}>
                      {AGENT_STYLE[k].glyph} {AGENT_LABELS[k]}
                    </option>
                  ))}
                </select>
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

        <label className="field">
          <span className="field__label">Pasta do projeto</span>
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
