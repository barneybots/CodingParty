import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import { t } from '@shared/i18n'
import { Icon, type IconName } from '../components/Icon'
import { useT } from '../i18n'

// Confirmações e avisos no visual do app, no lugar das caixas window.confirm e window.alert do
// Windows. askConfirm devolve uma Promise: true se a pessoa confirmou.

export interface ConfirmOptions {
  title: string
  message?: string
  // Texto do botão de confirmar (padrão "Confirmar")
  confirm?: string
  cancel?: string
  // Ação que encerra ou apaga algo: botão vermelho
  danger?: boolean
  icon?: IconName
  // Só um botão (aviso)
  alert?: boolean
}

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void
}

const useConfirm = create<{ queue: Pending[] }>(() => ({ queue: [] }))

export function askConfirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => useConfirm.setState((s) => ({ queue: [...s.queue, { ...options, resolve }] })))
}

export function showAlert(title: string, message?: string): Promise<void> {
  return askConfirm({ title, message, alert: true, confirm: t('shell.confirm.gotIt'), icon: 'alert' }).then(() => undefined)
}

export function ConfirmDialog(): React.JSX.Element | null {
  const { t } = useT()
  const current = useConfirm((s) => s.queue[0])
  const confirmRef = useRef<HTMLButtonElement>(null)
  useEffect(() => confirmRef.current?.focus(), [current])
  if (!current) return null

  const answer = (ok: boolean): void => {
    useConfirm.setState((s) => ({ queue: s.queue.slice(1) }))
    current.resolve(ok)
  }
  const icon = current.icon ?? (current.alert ? 'alert' : current.danger ? 'trash' : 'alert')
  const tone = current.alert ? 'info' : current.danger ? 'danger' : 'accent'

  return (
    <div className="dialog-backdrop window-ask-backdrop" onMouseDown={(e) => e.target === e.currentTarget && answer(false)}>
      <div
        className={`dialog window-ask app-confirm app-confirm--${tone}`}
        role="alertdialog"
        aria-labelledby="app-confirm-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            answer(false)
          }
        }}
      >
        <div className="window-ask__head">
          <span className="window-ask__icon">
            <Icon name={icon} size={18} />
          </span>
          <div>
            <h2 id="app-confirm-title" className="dialog__title">{current.title}</h2>
            {current.message?.split(/\n{2,}/).map((part, i) => (
              <p key={i} className={i === 0 ? 'window-ask__message' : 'window-ask__work app-confirm__list'}>{part}</p>
            ))}
          </div>
        </div>
        <div className="dialog__actions">
          {!current.alert && (
            <button type="button" className="button button--left" onClick={() => answer(false)}>
              {current.cancel ?? t('common.cancel')}
            </button>
          )}
          <button
            ref={confirmRef}
            type="button"
            className={`button ${current.danger ? 'button--danger' : 'button--primary'}`}
            onClick={() => answer(true)}
          >
            {current.confirm ?? t('common.confirm')}
          </button>
        </div>
      </div>
    </div>
  )
}
