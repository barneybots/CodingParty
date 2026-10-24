import { useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { AGENT_LABELS, CLAUDE_MODELS, type AgentKind, type ClaudeModel } from '@shared/ipc'
import { AGENT_STYLE, terminalSizeFor } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { useWorkspace, type AppNode } from '../store/workspace'
import { ensureRole } from '../store/persistence'
import { fitAll, viewportCenter } from './actions'
import { buildTeam, TEAMS, type MemberChoice, type TeamTemplate } from './teams'

const KINDS: AgentKind[] = ['claude', 'opencode', 'freebuff', 'codex']

// Escolha inicial de cada membro: o tipo fixado no modelo de equipe ou o tipo padrão
const initialChoices = (template: TeamTemplate, kind: AgentKind): MemberChoice[] =>
  template.members.map((m) => ({ kind: m.kind ?? kind, model: m.model }))

export function TeamsDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.teamsDialogOpen)
  return open ? <TeamsForm /> : null
}

function TeamsForm(): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
  const { lastCwd, lastKind, setTeamsDialogOpen, addTeam } = useWorkspace.getState()
  const roles = useWorkspace((s) => s.roles)
  const defaultKind: AgentKind = lastKind === 'shell' ? 'claude' : lastKind
  const [templateId, setTemplateId] = useState('codigo')
  const template = TEAMS.find((t) => t.id === templateId)!
  const [choices, setChoices] = useState(() => initialChoices(template, defaultKind))
  const [cwd, setCwd] = useState(lastCwd ?? '')
  const close = (): void => setTeamsDialogOpen(false)

  const pickTemplate = (t: TeamTemplate): void => {
    setTemplateId(t.id)
    setChoices(initialChoices(t, defaultKind))
  }
  const setChoice = (i: number, patch: Partial<MemberChoice>): void =>
    setChoices((all) => all.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  // "Todos" troca o tipo de todo mundo; o modelo do Claude fica onde já havia um
  const setAll = (kind: AgentKind): void => setChoices((all) => all.map((c) => ({ ...c, kind })))
  const allSame = choices.every((c) => c.kind === choices[0]?.kind) ? choices[0]?.kind : undefined

  const create = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    // Papéis padrão que a pessoa tenha apagado voltam para a equipe funcionar
    for (const m of template.members) await ensureRole(m.roleId)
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
        <p className="dialog__subtitle">Agentes com papéis, já ligados ao líder e dentro de um grupo.</p>

        <div className="team-grid">
          {TEAMS.map((t) => (
            <button
              type="button"
              key={t.id}
              className={`team-card${t.id === templateId ? ' is-active' : ''}`}
              onClick={() => pickTemplate(t)}
            >
              <span className="team-card__name">{t.name}</span>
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
              </span>
            </button>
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
                  {KINDS.map((k) => (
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
