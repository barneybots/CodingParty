import { useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import {
  AGENT_LABELS,
  BYPASS_FLAGS,
  CLAUDE_MODELS,
  HOST_LABELS,
  type AgentKind,
  type ClaudeModel,
  type HostType,
  type TerminalHost,
  cloudSyncFolder,
  cloudSyncWarning
} from '@shared/ipc'
import { defaultAgentTitle, useWorkspace, type AppNode } from '../store/workspace'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { viewportCenter } from './actions'
import { coordinatorNote } from './roleSupport'
import { useT } from '../i18n'
import type { Key } from '@shared/i18n'

// Rótulo e exemplo do campo de cada destino (chaves, traduzidas na hora de desenhar)
const HOST_FIELDS: Record<HostType, { label: Key; placeholder: Key } | null> = {
  local: null,
  wsl: { label: 'agents.new.wslLabel', placeholder: 'agents.new.wslPlaceholder' },
  ssh: { label: 'agents.new.sshLabel', placeholder: 'agents.new.sshPlaceholder' },
  docker: { label: 'agents.new.dockerLabel', placeholder: 'agents.new.dockerPlaceholder' }
}

// Ordem dos tipos no diálogo; a descrição de cada um fica em 'agents.kind.<tipo>'
const KINDS: AgentKind[] = ['claude', 'codex', 'opencode', 'freebuff', 'zcode', 'kilo', 'qwen', 'kimi', 'pi', 'grok', 'agy', 'shell']

export function NewAgentDialog(): React.JSX.Element | null {
  const dialog = useWorkspace((s) => s.newAgentDialog)
  // Desmonta ao fechar, então o formulário sempre abre limpo
  return dialog.open ? <NewAgentForm /> : null
}

function NewAgentForm(): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
  const { t } = useT()
  const { newAgentDialog, lastCwd, lastKind, lastRoleId, nodes, roles, addTerminal, closeNewAgentDialog } =
    useWorkspace()
  const [title, setTitle] = useState(() => defaultAgentTitle(nodes))
  const [kind, setKind] = useState<AgentKind>(lastKind)
  const [model, setModel] = useState<ClaudeModel | undefined>(undefined)
  const [roleId, setRoleId] = useState<string | undefined>(() =>
    roles.some((r) => r.id === lastRoleId) ? lastRoleId : undefined
  )
  const [cwd, setCwd] = useState(lastCwd ?? '')
  const [hostType, setHostType] = useState<HostType>('local')
  // Distro do WSL, destino do SSH (usuario@servidor) ou nome do container
  const [hostValue, setHostValue] = useState('')
  const [bypass, setBypass] = useState(false)
  const remote = hostType !== 'local'
  const cloud = remote ? null : cloudSyncFolder(cwd)
  const hostMissing = (hostType === 'ssh' || hostType === 'docker') && !hostValue.trim()

  const pickFolder = async (): Promise<void> => {
    const folder = await window.spacepart.dialog.pickFolder(cwd || undefined)
    if (folder) setCwd(folder)
  }

  const buildHost = (): TerminalHost => {
    const value = hostValue.trim()
    switch (hostType) {
      case 'wsl':
        return value ? { type: 'wsl', distro: value } : { type: 'wsl' }
      case 'ssh':
        return { type: 'ssh', target: value }
      case 'docker':
        return { type: 'docker', container: value }
      default:
        return { type: 'local' }
    }
  }

  const create = (e: React.FormEvent): void => {
    e.preventDefault()
    if (hostMissing) return
    const center = newAgentDialog.position ?? viewportCenter(rf)
    addTerminal({
      title,
      kind,
      cwd: cwd.trim(),
      roleId: kind === 'shell' ? undefined : roleId,
      model: kind === 'claude' ? model : undefined,
      host: buildHost(),
      bypass: Boolean(BYPASS_FLAGS[kind]) && bypass,
      center
    })
    closeNewAgentDialog()
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && closeNewAgentDialog()}>
      <form
        className="dialog"
        onSubmit={create}
        onKeyDown={(e) => e.key === 'Escape' && closeNewAgentDialog()}
      >
        <h2 className="dialog__title">{t('agents.new.title')}</h2>

        <label className="field">
          <span className="field__label">{t('agents.name')}</span>
          <input className="input" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} />
          <span className="field__hint">{t('agents.new.nameHint')}</span>
        </label>

        <div className="field">
          <span className="field__label">{t('agents.new.type')}</span>
          <div className="kind-grid">
            {KINDS.map((k) => (
              <button
                type="button"
                key={k}
                className={`kind-option${kind === k ? ' is-active' : ''}`}
                style={{ '--agent-color': AGENT_STYLE[k].color } as React.CSSProperties}
                onClick={() => setKind(k)}
              >
                <span className="kind-option__name">
                  <AgentGlyph kind={k} size={14} className="kind-option__glyph" />
                  {AGENT_LABELS[k]}
                </span>
                <span className="kind-option__hint">{t(`agents.kind.${k}`)}</span>
              </button>
            ))}
          </div>
        </div>

        {kind === 'claude' && (
          <div className="field">
            <span className="field__label">{t('agents.new.model')}</span>
            <div className="segmented">
              {CLAUDE_MODELS.map((m) => (
                <button
                  type="button"
                  key={m.label}
                  title={m.hint}
                  className={`segmented__option${model === m.id ? ' is-active' : ''}`}
                  onClick={() => setModel(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <span className="field__hint">{CLAUDE_MODELS.find((m) => m.id === model)?.hint}</span>
          </div>
        )}

        {kind !== 'shell' && (
          <div className="field">
            <span className="field__label">{t('agents.new.role')}</span>
            <div className="role-pills">
              <button
                type="button"
                className={`role-pill${roleId === undefined ? ' is-active' : ''}`}
                onClick={() => setRoleId(undefined)}
              >
                {t('agents.noRole')}
              </button>
              {roles.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className={`role-pill${roleId === r.id ? ' is-active' : ''}`}
                  style={{ '--role-color': r.color } as React.CSSProperties}
                  title={r.instructions}
                  onClick={() => {
                    setRoleId(r.id)
                    // O papel pode sugerir o tipo e o modelo (ex.: Cérebro em Claude Code Sonnet)
                    if (r.defaultKind) setKind(r.defaultKind)
                    if (r.defaultModel) setModel(r.defaultModel)
                  }}
                >
                  {r.name}
                </button>
              ))}
            </div>
            {(() => {
              const note = roles.find((r) => r.id === roleId)?.coordinatorOnly ? coordinatorNote(kind, t) : undefined
              return note ? <span className="field__hint field__hint--warn">{note}</span> : null
            })()}
          </div>
        )}

        <div className="field">
          <span className="field__label">{t('agents.new.whereRuns')}</span>
          <div className="segmented">
            {(Object.keys(HOST_LABELS) as HostType[]).map((h) => (
              <button
                type="button"
                key={h}
                className={`segmented__option${hostType === h ? ' is-active' : ''}`}
                onClick={() => {
                  // A pasta do Windows não serve do outro lado (e vice-versa)
                  if ((h === 'local') !== (hostType === 'local')) setCwd(h === 'local' ? (lastCwd ?? '') : '')
                  setHostType(h)
                  setHostValue('')
                }}
              >
                {HOST_LABELS[h]}
              </button>
            ))}
          </div>
          {remote && (
            <span className="field__hint">
              {hostType === 'wsl'
                ? t('agents.new.wslHint')
                : t('agents.new.remoteHint')}
            </span>
          )}
        </div>

        {HOST_FIELDS[hostType] && (
          <label className="field">
            <span className="field__label">{t(HOST_FIELDS[hostType]!.label)}</span>
            <input
              className="input"
              value={hostValue}
              placeholder={t(HOST_FIELDS[hostType]!.placeholder)}
              onChange={(e) => setHostValue(e.target.value)}
            />
          </label>
        )}

        {!remote && BYPASS_FLAGS[kind] && (
          <label className="check">
            <input type="checkbox" checked={bypass} onChange={(e) => setBypass(e.target.checked)} />
            <span>
              <strong>{t('agents.new.bypassTitle')}</strong>
              <span className="field__hint">{t('agents.new.bypassHint', { flags: BYPASS_FLAGS[kind]!.join(' ') })}</span>
            </span>
          </label>
        )}

        <label className="field">
          <span className="field__label">{remote ? t('agents.new.remoteFolder') : t('agents.new.folder')}</span>
          <div className="input-row">
            <input
              className="input"
              value={cwd}
              placeholder={remote ? t('agents.new.remoteFolderPlaceholder') : t('agents.homeFolder')}
              onChange={(e) => setCwd(e.target.value)}
            />
            {!remote && (
              <button type="button" className="button" onClick={pickFolder}>
                {t('common.choose')}
              </button>
            )}
          </div>
          {cloud && <span className="field__hint field__hint--warn">{cloudSyncWarning(cloud)}</span>}
        </label>

        <div className="dialog__actions">
          <button type="button" className="button" onClick={closeNewAgentDialog}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button button--primary" disabled={hostMissing}>
            {t('agents.new.create')}
          </button>
        </div>
      </form>
    </div>
  )
}
