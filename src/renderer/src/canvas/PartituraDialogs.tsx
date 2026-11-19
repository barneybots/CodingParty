import { useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { AGENT_LABELS, PERMISSION_LABELS, type AgentKind, type Partitura, cloudSyncFolder, cloudSyncWarning } from '@shared/ipc'
import { terminalSizeFor } from '../agents'
import { Icon } from '../components/Icon'
import { ensureRole } from '../store/persistence'
import { useWorkspace, type AppNode } from '../store/workspace'
import { fitAll, nodesInsideGroup, viewportCenter } from './actions'
import { applyRolePlan, parsePartitura, planRoles, toPartitura } from './partituras'
import { teamFromNodes } from './teamFromNodes'
import { buildTeam, savedTemplate } from './teams'
import { showAlert } from '../dialogs/ConfirmDialog'
import { t as tGlobal } from '@shared/i18n'
import { useT } from '../i18n'

// ---------- Exportar ----------

export function PartituraExportDialog(): React.JSX.Element | null {
  const request = useWorkspace((s) => s.partituraExport)
  if (!request) return null
  return <ExportForm key={request.groupId ?? 'workspace'} groupId={request.groupId} />
}

// Exporta um grupo (ou o workspace inteiro) como partitura: agentes, notas, quadros, portals, geradores,
// ligações e os papéis usados, num arquivo .spacepart para guardar ou mandar para alguém.
function ExportForm({ groupId }: { groupId?: string }): React.JSX.Element {
  const { t, tn } = useT()
  const { nodes, edges, roles, name: workspaceName, setPartituraExport } = useWorkspace.getState()
  const group = nodes.find((n) => n.id === groupId && n.type === 'frame')
  const included = group
    ? nodesInsideGroup(group, nodes)
    : nodes.filter((n) => n.type === 'terminal' || n.type === 'note' || n.type === 'board' || n.type === 'portal' || n.type === 'generator')
  const agents = included.filter((n) => n.type === 'terminal')
  const [name, setName] = useState(group?.data.title ?? workspaceName)
  const [description, setDescription] = useState('')
  const [savedTo, setSavedTo] = useState<string | null>(null)
  const close = (): void => setPartituraExport(null)

  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const origin = group
      ? group.position
      : { x: Math.min(...included.map((n) => n.position.x)), y: Math.min(...included.map((n) => n.position.y)) }
    const team = teamFromNodes(included, edges, origin, name.trim() || t('execution.score.defaultName'), description.trim() || tn('common.agentCount', agents.length))
    const partitura = toPartitura(team, roles)
    const path = await window.spacepart.partituras.save(JSON.stringify(partitura, null, 2), partitura.nome)
    if (path) setSavedTo(path)
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{t('execution.score.exportTitle')}</h2>
        <p className="dialog__subtitle">
          {group ? t('execution.score.exportSubtitleGroup', { name: group.data.title }) : t('execution.score.exportSubtitleWorkspace')}
        </p>
        {agents.length === 0 ? (
          <p className="field__hint field__hint--error">{group ? t('execution.score.noAgentsGroup') : t('execution.score.noAgentsWorkspace')}</p>
        ) : (
          <>
            <label className="field">
              <span className="field__label">{t('execution.score.name')}</span>
              <input className="input" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="field">
              <span className="field__label">{t('execution.score.description')}</span>
              <input className="input" value={description} placeholder={t('execution.score.descriptionPlaceholder')} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <div className="save-team__summary">
              {agents.map((n) => (
                <span key={n.id} className="team-card__member">
                  {n.data.title} · {n.type === 'terminal' ? AGENT_LABELS[n.data.kind] : ''}
                </span>
              ))}
              {included
                .filter((n) => n.type !== 'terminal')
                .map((n) => (
                  <span key={n.id} className="team-card__extra">
                    {t(n.type === 'board' ? 'execution.score.itemBoard' : n.type === 'portal' ? 'execution.score.itemPortal' : 'execution.score.itemNote', { title: n.data.title })}
                  </span>
                ))}
            </div>
          </>
        )}
        {savedTo && (
          <p className="partitura__saved">
            {t('execution.score.savedTo')} <code>{savedTo}</code>{' '}
            <button type="button" className="button" onClick={() => window.spacepart.files.reveal(savedTo)}>
              {t('execution.score.showInFolder')}
            </button>
          </p>
        )}
        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            {savedTo ? t('common.close') : t('common.cancel')}
          </button>
          <button type="submit" className="button button--primary" disabled={agents.length === 0 || !name.trim()}>
            {t('execution.score.saveFile')}
          </button>
        </div>
      </form>
    </div>
  )
}

// ---------- Importar ----------

export function PartituraImportDialog(): React.JSX.Element | null {
  const request = useWorkspace((s) => s.partituraImport)
  if (!request) return null
  return <ImportForm key={request.partitura.equipe.id} partitura={request.partitura} path={request.path} />
}

// Abre uma partitura: mostra o que vem (agentes, itens e os papéis com as instruções, que vão
// para os seus agentes), pede a pasta do projeto e cria a equipe no canvas.
function ImportForm({ partitura, path }: { partitura: Partitura; path?: string }): React.JSX.Element {
  const { t } = useT()
  const rf = useReactFlow<AppNode>()
  const { roles, lastCwd, setPartituraImport, setRoles, addTeam } = useWorkspace.getState()
  const [plan] = useState(() => planRoles(partitura, roles))
  const [cwd, setCwd] = useState(lastCwd ?? '')
  const cloud = cloudSyncFolder(cwd)
  const [keep, setKeep] = useState(false)
  const [openRole, setOpenRole] = useState<string | null>(null)
  const close = (): void => setPartituraImport(null)
  const team = applyRolePlan(partitura.equipe, plan)
  const roleName = (id?: string): string | undefined => plan.find((p) => p.role.id === id)?.role.name ?? roles.find((r) => r.id === id)?.name

  const create = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    // Papéis novos (ou diferentes dos daqui, com outro nome) entram na sua lista
    const toAdd = plan.filter((p) => p.status !== 'igual').map((p) => p.role)
    if (toAdd.length) {
      const next = [...roles, ...toAdd]
      await window.spacepart.roles.save(next)
      setRoles(next)
    }
    // Papéis padrão citados pela partitura que você tenha apagado voltam
    for (const m of team.members) if (m.roleId) await ensureRole(m.roleId)
    const { terminalSize, terminalFontSize } = useWorkspace.getState().prefs
    const sizeOf = (k: AgentKind): { width: number; height: number } => terminalSizeFor(k, terminalSize, terminalFontSize)
    addTeam(buildTeam(savedTemplate(team), team.members.map((m) => ({ kind: m.kind, model: m.model })), cwd.trim(), sizeOf), viewportCenter(rf))
    if (keep) await window.spacepart.teams.save({ ...team, id: `eq-${crypto.randomUUID().slice(0, 8)}` })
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
        <h2 className="dialog__title">{t('execution.score.importTitle', { name: partitura.nome })}</h2>
        <p className="dialog__subtitle">
          {partitura.descricao}
          {path && (
            <>
              {' '}
              <span className="partitura__path">({path})</span>
            </>
          )}
        </p>

        <div className="field">
          <span className="field__label">{t('common.agents')}</span>
          <div className="save-team__summary">
            {team.members.map((m) => (
              <span key={m.key} className="team-card__member">
                {m.title} · {AGENT_LABELS[m.kind]}
                {roleName(m.roleId) ? ` · ${roleName(m.roleId)}` : ''}
              </span>
            ))}
            {team.extras.map((x) => (
              <span key={x.key} className="team-card__extra">
                {t(x.type === 'board' ? 'execution.score.itemBoard' : x.type === 'portal' ? 'execution.score.itemPortal' : 'execution.score.itemNote', { title: x.data.title })}
              </span>
            ))}
          </div>
        </div>

        {plan.length > 0 && (
          <div className="field">
            <span className="field__label">{t('execution.score.rolesIncluded')}</span>
            <p className="field__hint field__hint--warn">
              {t('execution.score.rolesWarning')}
            </p>
            <div className="partitura__roles">
              {plan.map((p) => (
                <div key={p.role.id} className="partitura__role">
                  <button type="button" className="partitura__role-head" onClick={() => setOpenRole((o) => (o === p.role.id ? null : p.role.id))}>
                    <span className="menu__dot" style={{ background: p.role.color }} />
                    <span className="partitura__role-name">{p.role.name}</span>
                    <span className={`partitura__status partitura__status--${p.status}`}>
                      {t(p.status === 'novo' ? 'execution.score.roleNew' : p.status === 'igual' ? 'execution.score.roleSame' : 'execution.score.roleRenamed')}
                    </span>
                    <Icon name={openRole === p.role.id ? 'arrowUp' : 'arrowDown'} size={12} />
                  </button>
                  {openRole === p.role.id && (
                    <div className="partitura__role-body">
                      <pre>{p.role.instructions || t('execution.score.noInstructions')}</pre>
                      {p.role.permissions && (
                        <span className="field__hint">
                          {t('execution.score.cannot')}{' '}
                          {PERMISSION_LABELS.filter((l) => p.role.permissions?.[l.key] === false)
                            .map((l) => l.label.toLowerCase())
                            .join(', ')}
                        </span>
                      )}
                      {p.role.coordinatorOnly && <span className="field__hint">{t('execution.score.coordinatorOnly')}</span>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <label className="field">
          <span className="field__label">{t('execution.score.projectFolder')}</span>
          <div className="input-row">
            <input className="input" value={cwd} placeholder={t('execution.score.homeFolder')} onChange={(e) => setCwd(e.target.value)} />
            <button type="button" className="button" onClick={pickFolder}>
              {t('common.choose')}
            </button>
          </div>
          {cloud && <span className="field__hint field__hint--warn">{cloudSyncWarning(cloud)}</span>}
        </label>
        <label className="check">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          <span>
            <strong>{t('execution.score.keepTeam')}</strong>
            <span className="field__hint">{t('execution.score.keepTeamHint')}</span>
          </span>
        </label>

        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button button--primary">
            {t('execution.score.createOnCanvas')}
          </button>
        </div>
      </form>
    </div>
  )
}

// Abre o diálogo de importação a partir do texto de um arquivo (ou avisa o problema)
export function startImport(text: string, path?: string): void {
  const r = parsePartitura(text)
  if ('error' in r) void showAlert(tGlobal('execution.score.openFailed'), `${r.error}.`)
  else useWorkspace.getState().setPartituraImport({ partitura: r.partitura, path })
}

export async function openPartituraFile(): Promise<void> {
  const file = await window.spacepart.partituras.open()
  if (file) startImport(file.content, file.path)
}
