import { useEffect, useRef, useState } from 'react'
import { Icon, type IconName } from '../components/Icon'
import { useT } from '../i18n'

export interface NodeMenuItem {
  label: string
  icon?: IconName
  hint?: string
  danger?: boolean
  onClick(): void
}

// Botão ⋯ do cabeçalho de um nó: junta as ações menos usadas numa lista.
// null na lista vira um separador.
export function NodeMenu({ items, marked }: { items: (NodeMenuItem | null)[]; marked?: boolean }): React.JSX.Element {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  return (
    <div className="node-menu nodrag" ref={ref}>
      <button
        className={`icon-button${open ? ' is-open' : ''}${marked ? ' icon-button--marked' : ''}`}
        title={t('shell.moreActions')}
        aria-label={t('shell.moreActions')}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="more" size={16} />
      </button>
      {open && (
        <div className="menu node-menu__list" role="menu">
          {items.map((item, i) =>
            item ? (
              <button
                key={item.label}
                role="menuitem"
                className={`menu__item${item.danger ? ' menu__item--danger' : ''}`}
                onClick={() => {
                  setOpen(false)
                  item.onClick()
                }}
              >
                {item.icon && <Icon name={item.icon} size={14} />}
                <span className="node-menu__label">{item.label}</span>
                {item.hint && <span className="menu__hint">{item.hint}</span>}
              </button>
            ) : (
              <div key={`sep-${i}`} className="menu__divider" />
            )
          )}
        </div>
      )}
    </div>
  )
}
