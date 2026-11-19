import { useEffect, useRef, useState } from 'react'
import { CLAUDE_MODELS, type ClaudeModel } from '@shared/ipc'
import { useT } from '../i18n'

interface Props {
  model?: ClaudeModel
  onChange(model: ClaudeModel | undefined): void
  // Modelo mudou mas o agente ainda roda com o antigo
  pendingRestart?: boolean
}

// Etiqueta do modelo no cabeçalho de um Claude Code. Clicar abre a lista de modelos.
export function ModelChip({ model, onChange, pendingRestart }: Props): React.JSX.Element {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const current = CLAUDE_MODELS.find((m) => m.id === model) ?? CLAUDE_MODELS[0]

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  return (
    <div className="role-chip-wrap nodrag" ref={ref}>
      <button
        className={`model-chip${model ? '' : ' model-chip--default'}`}
        title={pendingRestart ? t('agents.modelChip.restart') : t('agents.modelChip.title', { hint: current.hint })}
        onClick={() => setOpen((o) => !o)}
      >
        {current.label}
        {pendingRestart && <span className="role-chip__pending">↻</span>}
      </button>
      {open && (
        <div className="menu role-menu">
          {CLAUDE_MODELS.map((m) => (
            <button
              key={m.label}
              className={`menu__item${m.id === model ? ' is-active' : ''}`}
              onClick={() => {
                onChange(m.id)
                setOpen(false)
              }}
            >
              <span className="menu__model">{m.label}</span>
              <span className="menu__hint">{m.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
