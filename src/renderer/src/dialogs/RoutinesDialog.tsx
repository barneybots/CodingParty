import { useState } from 'react'
import { ROUTINE_MAX_INTERVAL, ROUTINE_MIN_INTERVAL, routineSteps, type Routine } from '@shared/ipc'
import { Icon } from '../components/Icon'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'

export function RoutinesDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.routinesDialogOpen)
  return open ? <RoutinesManager /> : null
}

const every = (minutes: number): string =>
  minutes % 1440 === 0 ? `a cada ${minutes / 1440} d` : minutes % 60 === 0 ? `a cada ${minutes / 60} h` : `a cada ${minutes} min`

const when = (at: number): string =>
  new Date(at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

type Draft = { id?: string; name: string; text: string; targetId: string; minutes: number }

// Rotinas: prompts mandados a um agente de tempos em tempos. Cada envio gasta o limite do agente,
// por isso o intervalo é escolhido à mão e dá para pausar.
function RoutinesManager(): React.JSX.Element {
  const routines = useWorkspace((s) => s.routines)
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const nodes = useWorkspace((s) => s.nodes)
  const { setRoutinesDialogOpen, setRoutines } = useWorkspace.getState()
  const terminals = nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal')
  const here = routines.filter((r) => r.workspaceId === workspaceId)
  const [draft, setDraft] = useState<Draft | null>(null)
  const close = (): void => setRoutinesDialogOpen(false)

  const put = async (routine: Routine): Promise<void> => setRoutines(await window.spacepart.routines.save(routine))

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const target = terminals.find((t) => t.id === draft?.targetId)
    if (!draft || !target || !draft.name.trim() || !routineSteps(draft.text).length) return
    const current = routines.find((r) => r.id === draft.id)
    await put({
      ...current,
      id: draft.id ?? `ro-${crypto.randomUUID().slice(0, 8)}`,
      name: draft.name.trim(),
      workspaceId,
      targetId: target.id,
      targetTitle: target.data.title,
      text: draft.text,
      intervalMin: draft.minutes,
      paused: current?.paused ?? false,
      nextRunAt: Date.now() + draft.minutes * 60_000
    })
    setDraft(null)
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog dialog--scroll" onKeyDown={(e) => e.key === 'Escape' && (draft ? setDraft(null) : close())}>
        <h2 className="dialog__title">Rotinas</h2>
        <p className="dialog__subtitle">
          Prompts mandados a um agente de tempos em tempos, com o app aberto. Cada envio gasta o limite desse agente; um agente ocupado não é interrompido.
        </p>

        {draft ? (
          <form onSubmit={(e) => void submit(e)}>
            <label className="field">
              <span className="field__label">Nome</span>
              <input className="input" autoFocus value={draft.name} placeholder="ex.: conferir os testes" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            <label className="field">
              <span className="field__label">Agente</span>
              <select className="input" value={draft.targetId} onChange={(e) => setDraft({ ...draft, targetId: e.target.value })}>
                {terminals.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.data.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">Intervalo em minutos</span>
              <input
                className="input"
                type="number"
                min={ROUTINE_MIN_INTERVAL}
                max={ROUTINE_MAX_INTERVAL}
                value={draft.minutes}
                onChange={(e) => setDraft({ ...draft, minutes: Number(e.target.value) })}
              />
            </label>
            <label className="field">
              <span className="field__label">Prompt</span>
              <textarea className="input routine-form__text" value={draft.text} spellCheck={false} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
              <span className="field__hint">Para mandar em passos, ponha && sozinho numa linha: cada passo só vai depois de o agente terminar o anterior.</span>
            </label>
            <div className="dialog__actions">
              <button type="button" className="button" onClick={() => setDraft(null)}>
                Cancelar
              </button>
              <button
                type="submit"
                className="button button--primary"
                disabled={!draft.name.trim() || !routineSteps(draft.text).length || !draft.targetId || draft.minutes < ROUTINE_MIN_INTERVAL || draft.minutes > ROUTINE_MAX_INTERVAL}
              >
                Salvar
              </button>
            </div>
          </form>
        ) : (
          <>
            {here.length === 0 ? (
              <p className="dialog__notice">Nenhuma rotina neste workspace.</p>
            ) : (
              <ul className="routine-list">
                {here.map((r) => (
                  <li key={r.id} className={`routine-list__row${r.paused ? ' is-paused' : ''}`}>
                    <span className="routine-list__text">
                      <span className="routine-list__name">{r.name}</span>
                      <span className="routine-list__meta">
                        {r.targetTitle} · {every(r.intervalMin)} · {r.paused ? 'pausada' : `próxima às ${when(r.nextRunAt)}`}
                      </span>
                      {r.lastResult && <span className="routine-list__meta">{r.lastResult}</span>}
                    </span>
                    <button className="icon-button" title="Rodar agora" onClick={() => window.spacepart.routines.runNow(r.id)}>
                      <Icon name="arrowRight" size={14} />
                    </button>
                    <button
                      className="icon-button"
                      title={r.paused ? 'Retomar' : 'Pausar'}
                      onClick={() => void put({ ...r, paused: !r.paused, nextRunAt: Date.now() + r.intervalMin * 60_000 })}
                    >
                      <Icon name={r.paused ? 'play' : 'pause'} size={14} />
                    </button>
                    <button
                      className="icon-button"
                      title="Editar"
                      onClick={() => setDraft({ id: r.id, name: r.name, text: r.text, targetId: r.targetId, minutes: r.intervalMin })}
                    >
                      <Icon name="pencil" size={14} />
                    </button>
                    <button
                      className="icon-button icon-button--danger"
                      title="Apagar"
                      onClick={() => void window.spacepart.routines.remove(r.id).then(setRoutines)}
                    >
                      <Icon name="close" size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {terminals.length === 0 && <span className="field__hint">Crie um agente neste workspace para poder criar uma rotina.</span>}
            <div className="dialog__actions">
              <button
                type="button"
                className="button button--left"
                disabled={terminals.length === 0}
                onClick={() => setDraft({ name: '', text: '', targetId: terminals[0]?.id ?? '', minutes: 60 })}
              >
                + Nova rotina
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
