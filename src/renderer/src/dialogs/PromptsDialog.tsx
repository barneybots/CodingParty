import { useState } from 'react'
import type { SavedPrompt } from '@shared/ipc'
import { Icon } from '../components/Icon'
import { useWorkspace } from '../store/workspace'

export function PromptsDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.promptsDialogOpen)
  return open ? <PromptsManager /> : null
}

// Prompts que valem aqui: os de todos os workspaces e os deste
export function promptsFor(prompts: SavedPrompt[], workspaceId: string): SavedPrompt[] {
  return prompts.filter((p) => !p.workspaceId || p.workspaceId === workspaceId)
}

export function savePrompt(prompt: Omit<SavedPrompt, 'id'> & { id?: string }): void {
  const ws = useWorkspace.getState()
  const id = prompt.id ?? `pr-${crypto.randomUUID().slice(0, 8)}`
  const others = ws.prefs.savedPrompts.filter((p) => p.id !== id)
  ws.setPrefs({ savedPrompts: [...others, { ...prompt, id }] })
}

type Draft = { id?: string; name: string; text: string; onlyHere: boolean }

// Mensagens prontas, inseridas no Composer digitando $
function PromptsManager(): React.JSX.Element {
  const prompts = useWorkspace((s) => s.prefs.savedPrompts)
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const workspaces = useWorkspace((s) => s.workspaces)
  const { setPromptsDialogOpen, setPrefs } = useWorkspace.getState()
  const [draft, setDraft] = useState<Draft | null>(null)
  const close = (): void => setPromptsDialogOpen(false)

  const submit = (e: React.FormEvent): void => {
    e.preventDefault()
    if (!draft || !draft.name.trim() || !draft.text.trim()) return
    savePrompt({ id: draft.id, name: draft.name.trim(), text: draft.text, workspaceId: draft.onlyHere ? workspaceId : undefined })
    setDraft(null)
  }

  const scope = (p: SavedPrompt): string =>
    p.workspaceId ? `só em ${workspaces.find((w) => w.id === p.workspaceId)?.name ?? 'um workspace apagado'}` : 'todos os workspaces'

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog dialog--scroll" onKeyDown={(e) => e.key === 'Escape' && (draft ? setDraft(null) : close())}>
        <h2 className="dialog__title">Prompts salvos</h2>
        <p className="dialog__subtitle">
          Mensagens que você usa sempre. No Prompt Composer, digite <kbd>$</kbd> para escolher uma.
        </p>

        {draft ? (
          <form onSubmit={submit}>
            <label className="field">
              <span className="field__label">Nome</span>
              <input className="input" autoFocus value={draft.name} placeholder="ex.: revisar antes do commit" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            <label className="field">
              <span className="field__label">Mensagem</span>
              <textarea className="input routine-form__text" value={draft.text} spellCheck={false} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
            </label>
            <label className="toggle">
              <input type="checkbox" checked={draft.onlyHere} onChange={(e) => setDraft({ ...draft, onlyHere: e.target.checked })} />
              <span className="toggle__switch" />
              <span className="toggle__text">
                <span className="toggle__label">Só neste workspace</span>
                <span className="field__hint">Desligado, aparece em todos.</span>
              </span>
            </label>
            <div className="dialog__actions">
              <button type="button" className="button" onClick={() => setDraft(null)}>
                Cancelar
              </button>
              <button type="submit" className="button button--primary" disabled={!draft.name.trim() || !draft.text.trim()}>
                Salvar
              </button>
            </div>
          </form>
        ) : (
          <>
            {prompts.length === 0 ? (
              <p className="dialog__notice">Nenhum prompt salvo ainda.</p>
            ) : (
              <ul className="routine-list">
                {prompts.map((p) => (
                  <li key={p.id} className="routine-list__row">
                    <span className="routine-list__text">
                      <span className="routine-list__name">{p.name}</span>
                      <span className="routine-list__meta">{scope(p)}</span>
                    </span>
                    <button className="icon-button" title="Editar" onClick={() => setDraft({ id: p.id, name: p.name, text: p.text, onlyHere: Boolean(p.workspaceId) })}>
                      <Icon name="pencil" size={14} />
                    </button>
                    <button
                      className="icon-button icon-button--danger"
                      title="Apagar"
                      onClick={() => setPrefs({ savedPrompts: prompts.filter((other) => other.id !== p.id) })}
                    >
                      <Icon name="close" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="dialog__actions">
              <button type="button" className="button button--left" onClick={() => setDraft({ name: '', text: '', onlyHere: false })}>
                + Novo prompt
              </button>
              <button type="button" className="button button--primary" autoFocus onClick={close}>
                Fechar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
