import { useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { AGENT_LABELS, type AgentKind } from '@shared/ipc'
import { defaultAgentTitle, useWorkspace, type AppNode } from '../store/workspace'
import { viewportCenter } from './actions'

const KINDS: { kind: AgentKind; hint: string }[] = [
  { kind: 'claude', hint: 'Agente da Anthropic (comando claude)' },
  { kind: 'codex', hint: 'Agente da OpenAI (comando codex)' },
  { kind: 'opencode', hint: 'Agente open source (comando opencode)' },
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
  const [roleId, setRoleId] = useState<string | undefined>(() =>
    roles.some((r) => r.id === lastRoleId) ? lastRoleId : undefined
  )
  const [cwd, setCwd] = useState(lastCwd ?? '')

  const pickFolder = async (): Promise<void> => {
    const folder = await window.spacepart.dialog.pickFolder(cwd || undefined)
    if (folder) setCwd(folder)
  }

  const create = (e: React.FormEvent): void => {
    e.preventDefault()
    const center = newAgentDialog.position ?? viewportCenter(rf)
    addTerminal({ title, kind, cwd: cwd.trim(), roleId: kind === 'shell' ? undefined : roleId, center })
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
                onClick={() => setKind(k.kind)}
              >
                <span className="kind-option__name">{AGENT_LABELS[k.kind]}</span>
                <span className="kind-option__hint">{k.hint}</span>
              </button>
            ))}
          </div>
        </div>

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
                  onClick={() => setRoleId(r.id)}
                >
                  {r.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="field">
          <span className="field__label">Pasta</span>
          <div className="input-row">
            <input
              className="input"
              value={cwd}
              placeholder="Pasta pessoal do usuário"
              onChange={(e) => setCwd(e.target.value)}
            />
            <button type="button" className="button" onClick={pickFolder}>
              Escolher…
            </button>
          </div>
        </label>

        <div className="dialog__actions">
          <button type="button" className="button" onClick={closeNewAgentDialog}>
            Cancelar
          </button>
          <button type="submit" className="button button--primary">
            Criar agente
          </button>
        </div>
      </form>
    </div>
  )
}
