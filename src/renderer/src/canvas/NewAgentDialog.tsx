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

const HOST_FIELDS: Record<HostType, { label: string; placeholder: string } | null> = {
  local: null,
  wsl: { label: 'Distribuição (opcional)', placeholder: 'a padrão do WSL, ou ex.: Ubuntu' },
  ssh: { label: 'Destino SSH', placeholder: 'usuario@servidor' },
  docker: { label: 'Container', placeholder: 'nome ou id do container rodando' }
}

const KINDS: { kind: AgentKind; hint: string }[] = [
  { kind: 'claude', hint: 'Agente da Anthropic (comando claude)' },
  { kind: 'codex', hint: 'Agente da OpenAI (comando codex)' },
  { kind: 'opencode', hint: 'Agente open source (comando opencode)' },
  { kind: 'freebuff', hint: 'Agente gratuito do Codebuff (comando freebuff)' },
  { kind: 'zcode', hint: 'Agente da Z.ai, modelos GLM (comando zcode)' },
  { kind: 'kilo', hint: 'Kilo CLI, aberto e com vários provedores (comando kilo)' },
  { kind: 'qwen', hint: 'Agente da Alibaba, modelos Qwen (comando qwen)' },
  { kind: 'kimi', hint: 'Agente da Moonshot, modelos Kimi (comando kimi)' },
  { kind: 'pi', hint: 'Agente de terminal enxuto e extensível (comando pi)' },
  { kind: 'grok', hint: 'Agente da xAI, modelos Grok (comando grok)' },
  { kind: 'agy', hint: 'Antigravity CLI do Google, sucessor do Gemini CLI (comando agy)' },
  { kind: 'shell', hint: 'PowerShell comum, sem agente' }
]

export function NewAgentDialog(): React.JSX.Element | null {
  const dialog = useWorkspace((s) => s.newAgentDialog)
  // Desmonta ao fechar, então o formulário sempre abre limpo
  return dialog.open ? <NewAgentForm /> : null
}

function NewAgentForm(): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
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
        <h2 className="dialog__title">Novo agente</h2>

        <label className="field">
          <span className="field__label">Nome</span>
          <input className="input" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} />
          <span className="field__hint">É assim que os outros agentes vão chamá-lo na CLI.</span>
        </label>

        <div className="field">
          <span className="field__label">Tipo</span>
          <div className="kind-grid">
            {KINDS.map((k) => (
              <button
                type="button"
                key={k.kind}
                className={`kind-option${kind === k.kind ? ' is-active' : ''}`}
                style={{ '--agent-color': AGENT_STYLE[k.kind].color } as React.CSSProperties}
                onClick={() => setKind(k.kind)}
              >
                <span className="kind-option__name">
                  <AgentGlyph kind={k.kind} size={14} className="kind-option__glyph" />
                  {AGENT_LABELS[k.kind]}
                </span>
                <span className="kind-option__hint">{k.hint}</span>
              </button>
            ))}
          </div>
        </div>

        {kind === 'claude' && (
          <div className="field">
            <span className="field__label">Modelo</span>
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
            <span className="field__label">Papel</span>
            <div className="role-pills">
              <button
                type="button"
                className={`role-pill${roleId === undefined ? ' is-active' : ''}`}
                onClick={() => setRoleId(undefined)}
              >
                Sem papel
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
              const note = roles.find((r) => r.id === roleId)?.coordinatorOnly ? coordinatorNote(kind) : undefined
              return note ? <span className="field__hint field__hint--warn">{note}</span> : null
            })()}
          </div>
        )}

        <div className="field">
          <span className="field__label">Onde roda</span>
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
                ? 'O comando spacepart funciona dentro do WSL.'
                : 'O agente recebe mensagens, mas daqui não consegue usar o comando spacepart (ele roda em outra máquina).'}
            </span>
          )}
        </div>

        {HOST_FIELDS[hostType] && (
          <label className="field">
            <span className="field__label">{HOST_FIELDS[hostType]!.label}</span>
            <input
              className="input"
              value={hostValue}
              placeholder={HOST_FIELDS[hostType]!.placeholder}
              onChange={(e) => setHostValue(e.target.value)}
            />
          </label>
        )}

        {!remote && BYPASS_FLAGS[kind] && (
          <label className="check">
            <input type="checkbox" checked={bypass} onChange={(e) => setBypass(e.target.checked)} />
            <span>
              <strong>Sem pedir permissão (bypass)</strong>
              <span className="field__hint">
                O agente roda comandos e edita arquivos sem perguntar ({BYPASS_FLAGS[kind]!.join(' ')}). Use só em pastas em que você
                confia nisso. A trava de segurança do CodingParty continua valendo no Claude Code.
              </span>
            </span>
          </label>
        )}

        <label className="field">
          <span className="field__label">{remote ? 'Pasta do outro lado (opcional)' : 'Pasta'}</span>
          <div className="input-row">
            <input
              className="input"
              value={cwd}
              placeholder={remote ? 'ex.: /home/usuario/projeto' : 'Pasta pessoal do usuário'}
              onChange={(e) => setCwd(e.target.value)}
            />
            {!remote && (
              <button type="button" className="button" onClick={pickFolder}>
                Escolher…
              </button>
            )}
          </div>
          {cloud && <span className="field__hint field__hint--warn">{cloudSyncWarning(cloud)}</span>}
        </label>

        <div className="dialog__actions">
          <button type="button" className="button" onClick={closeNewAgentDialog}>
            Cancelar
          </button>
          <button type="submit" className="button button--primary" disabled={hostMissing}>
            Criar agente
          </button>
        </div>
      </form>
    </div>
  )
}
