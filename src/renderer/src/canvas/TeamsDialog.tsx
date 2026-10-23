import { useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { AGENT_LABELS, type AgentKind } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { useWorkspace, type AppNode } from '../store/workspace'
import { ensureRole } from '../store/persistence'
import { fitAll, viewportCenter } from './actions'
import { buildTeam, TEAMS } from './teams'

const KINDS: AgentKind[] = ['claude', 'opencode', 'freebuff', 'codex']

export function TeamsDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.teamsDialogOpen)
  return open ? <TeamsForm /> : null
}

function TeamsForm(): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
  const { lastCwd, lastKind, setTeamsDialogOpen, addTeam } = useWorkspace.getState()
  const roles = useWorkspace((s) => s.roles)
  const [templateId, setTemplateId] = useState(TEAMS[1].id)
  const [kind, setKind] = useState<AgentKind>(lastKind === 'shell' ? 'claude' : lastKind)
  const [cwd, setCwd] = useState(lastCwd ?? '')
  const close = (): void => setTeamsDialogOpen(false)
  const template = TEAMS.find((t) => t.id === templateId)!

  const create = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    // Papéis padrão que a pessoa tenha apagado voltam para a equipe funcionar
    for (const m of template.members) await ensureRole(m.roleId)
    addTeam(buildTeam(template, kind, cwd.trim()), viewportCenter(rf))
    close()
    setTimeout(() => fitAll(rf), 50)
  }

  const pickFolder = async (): Promise<void> => {
    const folder = await window.spacepart.dialog.pickFolder(cwd || undefined)
    if (folder) setCwd(folder)
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog dialog--wide" onSubmit={create} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">Equipe pronta</h2>
        <p className="dialog__subtitle">Agentes com papéis, já ligados ao líder e dentro de um grupo.</p>

        <div className="team-grid">
          {TEAMS.map((t) => (
            <button
              type="button"
              key={t.id}
              className={`team-card${t.id === templateId ? ' is-active' : ''}`}
              onClick={() => setTemplateId(t.id)}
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
                className={`segmented__option${kind === k ? ' is-active' : ''}`}
                onClick={() => setKind(k)}
              >
                {AGENT_STYLE[k].glyph} {AGENT_LABELS[k]}
              </button>
            ))}
          </div>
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
