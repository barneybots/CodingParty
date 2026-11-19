import { useEffect, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { AGENT_LABELS, AI_AGENTS, CLAUDE_MODELS, type AgentKind, type ClaudeModel, type Role, type SavedTeam, cloudSyncFolder, cloudSyncWarning } from '@shared/ipc'
import { terminalSizeFor } from '../agents'
import { AgentPicker } from '../components/AgentPicker'
import { useWorkspace, type AppNode } from '../store/workspace'
import { ensureRole } from '../store/persistence'
import { fitAll, viewportCenter } from './actions'
import { buildTeam, savedTemplate, teamPresets, type MemberChoice, type TeamTemplate } from './teams'
import { gallery, partituraDescription, partituraName } from './partituras'
import { openPartituraFile } from './PartituraDialogs'
import { askConfirm } from '../dialogs/ConfirmDialog'
import { coordinatorNote } from './roleSupport'
import { useT } from '../i18n'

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
  const { t: tr, tn } = useT()
  const { lastCwd, lastKind, setTeamsDialogOpen, addTeam } = useWorkspace.getState()
  const roles = useWorkspace((s) => s.roles)
  const defaultKind: AgentKind = lastKind === 'shell' ? 'claude' : lastKind
  const [saved, setSaved] = useState<SavedTeam[]>([])
  useEffect(() => {
    window.spacepart.teams.list().then(setSaved)
  }, [])
  // Montadas a cada desenho, no idioma atual
  const presets = teamPresets()
  const templates: TeamTemplate[] = [
    ...gallery().map((p) => ({ ...savedTemplate(p.equipe), name: partituraName(p, tr), description: partituraDescription(p, tr), tag: 'partitura' })),
    ...presets,
    ...saved.map((t) => ({ ...savedTemplate(t), tag: 'sua' }))
  ]
  const [templateId, setTemplateId] = useState('codigo')
  const template = templates.find((t) => t.id === templateId) ?? presets[0]
  const [choices, setChoices] = useState(() => initialChoices(template, defaultKind, roles))
  const [cwd, setCwd] = useState(lastCwd ?? '')
  const cloud = cloudSyncFolder(cwd)
  const close = (): void => setTeamsDialogOpen(false)

  const pickTemplate = (t: TeamTemplate): void => {
    setTemplateId(t.id)
    setChoices(initialChoices(t, defaultKind, roles))
  }
  const removeSaved = async (t: TeamTemplate): Promise<void> => {
    if (!(await askConfirm({ title: tr('agents.teams.removeSavedTitle', { name: t.name }), confirm: tr('agents.teams.removeSavedConfirm'), danger: true, icon: 'team' }))) return
    setSaved(await window.spacepart.teams.remove(t.id))
    if (templateId === t.id) pickTemplate(presets[1])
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
            <h2 className="dialog__title">{tr('agents.teams.title')}</h2>
            <p className="teams2__lead">{tr('agents.teams.lead')}</p>
          </div>
          <button
            type="button"
            className="button"
            onClick={() => {
              close()
              void openPartituraFile()
            }}
          >
            {tr('agents.teams.openScore')}
          </button>
        </div>

        <section className="teams2__step">
          <h3 className="teams2__title">
            <span className="teams2__num">1</span>{tr('agents.teams.step1')}
          </h3>
          <div className="teams2__grid">
            {templates.map((t) => {
              const extras = [
                ...(t.note ? [tr('agents.teams.extraNote')] : []),
                ...(t.portal ? [tr('agents.teams.extraPortal')] : []),
                ...(t.saved?.extras.map((x) => (x.type === 'board' ? tr('agents.teams.extraBoard') : tr('agents.teams.extraNote'))) ?? [])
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
                      {t.tag && <span className={`teams2__tag teams2__tag--${t.tag}`}>{t.tag === 'sua' ? tr('agents.teams.tagSaved') : t.tag === 'partitura' ? tr('agents.teams.tagScore') : t.tag}</span>}
                    </span>
                    <span className="teams2__card-desc">{t.description}</span>
                    <span className="teams2__card-foot">
                      <span className="teams2__dots" aria-hidden="true">
                        {t.members.map((m) => (
                          <i key={m.title} style={{ background: roles.find((r) => r.id === m.roleId)?.color ?? 'var(--text-dim)' }} />
                        ))}
                      </span>
                      {tn('common.agentCount', t.members.length)}
                      {extras.length > 0 && <span className="teams2__extras">+ {[...new Set(extras)].join(', ')}</span>}
                    </span>
                  </button>
                  {t.tag === 'sua' && (
                    <button type="button" className="icon-button icon-button--danger team-card__remove" title={tr('agents.teams.removeSaved')} onClick={() => removeSaved(t)}>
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
              <span className="teams2__num">2</span>{tr('agents.teams.step2')}
            </h3>
            <span className="teams2__all">
              {tr('agents.teams.allAs')}
              <AgentPicker label={tr('agents.teams.sameAgent')} kinds={KINDS} value={allSame} placeholder={tr('agents.teams.mixed')} onChange={setAll} />
            </span>
          </div>
        <div className="teams2__members">
          {template.members.map((m, i) => {
            const role = roles.find((r) => r.id === m.roleId)
            const choice = choices[i]
            const lockNote = role?.coordinatorOnly ? coordinatorNote(choice.kind, tr) : undefined
            return (
              <div key={m.title} className="team-member teams2__member">
                <span className="team-member__name" style={{ '--role-color': role?.color } as React.CSSProperties}>
                  {m.title}
                </span>
                <AgentPicker
                  label={tr('agents.teams.memberKind', { name: m.title })}
                  kinds={[...KINDS, 'shell' as AgentKind]}
                  value={choice.kind}
                  onChange={(kind) => setChoice(i, { kind })}
                />
                {choice.kind === 'claude' ? (
                  <select
                    className="input team-member__select"
                    aria-label={tr('agents.teams.memberModel', { name: m.title })}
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
                {lockNote && <span className="team-member__warn">{lockNote}</span>}
              </div>
            )
          })}
        </div>
        </section>

        <label className="field teams2__step">
          <span className="teams2__title">
            <span className="teams2__num">3</span>{tr('agents.teams.step3')}
          </span>
          <div className="input-row">
            <input className="input" value={cwd} placeholder={tr('agents.homeFolder')} onChange={(e) => setCwd(e.target.value)} />
            <button type="button" className="button" onClick={pickFolder}>
              {tr('common.choose')}
            </button>
          </div>
          {cloud && <span className="field__hint field__hint--warn">{cloudSyncWarning(cloud)}</span>}
        </label>

        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            {tr('common.cancel')}
          </button>
          <button type="submit" className="button button--primary">
            {tr('agents.teams.create', { name: template.name.toLowerCase() })}
          </button>
        </div>
      </form>
    </div>
  )
}
