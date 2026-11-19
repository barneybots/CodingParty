import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AGENT_LABELS, type AgentKind } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from './AgentGlyph'
import { useT } from '../i18n'

// Escolha do tipo de agente com o logotipo de cada um (um <select> não mostra os símbolos).
// O menu abre por cima de tudo, abaixo do botão ou acima se não couber.
export function AgentPicker({
  value,
  kinds,
  onChange,
  label,
  placeholder
}: {
  value?: AgentKind
  kinds: AgentKind[]
  onChange(kind: AgentKind): void
  label: string
  placeholder?: string
}): React.JSX.Element {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; width: number }>()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return
    const r = buttonRef.current.getBoundingClientRect()
    const width = Math.max(r.width, 360)
    const left = Math.min(r.left, window.innerWidth - width - 12)
    const below = window.innerHeight - r.bottom
    setPos(below > 220 ? { left, top: r.bottom + 6, width } : { left, bottom: window.innerHeight - r.top + 6, width })
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (e: MouseEvent): void => {
      if (!menuRef.current?.contains(e.target as Node) && !buttonRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const away = (): void => setOpen(false)
    document.addEventListener('mousedown', outside)
    window.addEventListener('resize', away)
    document.addEventListener('scroll', away, true)
    menuRef.current?.querySelector<HTMLButtonElement>('.is-active, button')?.focus()
    return () => {
      document.removeEventListener('mousedown', outside)
      window.removeEventListener('resize', away)
      document.removeEventListener('scroll', away, true)
    }
  }, [open, pos])

  const pick = (kind: AgentKind): void => {
    onChange(kind)
    setOpen(false)
    buttonRef.current?.focus()
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`agent-pick${open ? ' is-open' : ''}`}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        style={value ? ({ '--agent-color': AGENT_STYLE[value].color } as React.CSSProperties) : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {value ? (
          <>
            <span className="agent-pick__logo">
              <AgentGlyph kind={value} size={14} />
            </span>
            <span className="agent-pick__name">{AGENT_LABELS[value]}</span>
          </>
        ) : (
          <span className="agent-pick__name agent-pick__name--empty">{placeholder ?? t('shell.agentPicker.placeholder')}</span>
        )}
        <svg className="agent-pick__chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && pos && (
        <div
          ref={menuRef}
          className="agent-pick__menu"
          role="listbox"
          aria-label={label}
          style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              setOpen(false)
              buttonRef.current?.focus()
            }
          }}
        >
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              role="option"
              aria-selected={k === value}
              className={`agent-pick__option${k === value ? ' is-active' : ''}`}
              style={{ '--agent-color': AGENT_STYLE[k].color } as React.CSSProperties}
              onClick={() => pick(k)}
            >
              <span className="agent-pick__logo">
                <AgentGlyph kind={k} size={16} />
              </span>
              {AGENT_LABELS[k]}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
