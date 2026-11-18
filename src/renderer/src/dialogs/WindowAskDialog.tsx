import { useEffect, useRef, useState } from 'react'
import type { WindowAsk } from '@shared/ipc'
import { Icon } from '../components/Icon'

// Pergunta do processo principal ao fechar ou sair (manter em segundo plano, parar tudo),
// no visual do app em vez da caixa padrão do Windows.
export function WindowAskDialog(): React.JSX.Element | null {
  const [ask, setAsk] = useState<WindowAsk | null>(null)
  const defaultRef = useRef<HTMLButtonElement>(null)

  useEffect(
    () =>
      window.spacepart.window.onAsk((next) => {
        setAsk(next)
        // Avisa que mostrou; sem isso o processo principal volta para a caixa do Windows
        window.spacepart.window.askDone(next.requestId, -1)
      }),
    []
  )
  useEffect(() => defaultRef.current?.focus(), [ask])

  if (!ask) return null
  const answer = (choice: number): void => {
    window.spacepart.window.askDone(ask.requestId, choice)
    setAsk(null)
  }
  // Voltar à esquerda; parar tudo em vermelho; a opção padrão em destaque
  const order = ask.buttons
    .map((label, index) => ({ label, index }))
    .sort((a, b) => Number(b.index === ask.cancelId) - Number(a.index === ask.cancelId))
  const kind = (index: number): string =>
    index === ask.cancelId ? 'button button--left' : index === ask.defaultId ? 'button button--primary' : 'button button--danger'

  return (
    <div className="dialog-backdrop window-ask-backdrop" onMouseDown={(e) => e.target === e.currentTarget && answer(ask.cancelId)}>
      <div
        className="dialog window-ask"
        role="alertdialog"
        aria-labelledby="window-ask-title"
        onKeyDown={(e) => e.key === 'Escape' && answer(ask.cancelId)}
      >
        <div className="window-ask__head">
          <span className="window-ask__icon">
            <Icon name="power" size={18} />
          </span>
          <div>
            <h2 id="window-ask-title" className="dialog__title">{ask.title}</h2>
            <p className="window-ask__message">{ask.message}</p>
          </div>
        </div>
        {ask.detail
          ?.split(/\n{2,}/)
          .map((part, i) => <p key={i} className={i === 0 ? 'window-ask__work' : 'window-ask__detail'}>{part}</p>)}
        <div className="dialog__actions">
          {order.map(({ label, index }) => (
            <button
              key={index}
              type="button"
              ref={index === ask.defaultId ? defaultRef : undefined}
              className={kind(index)}
              onClick={() => answer(index)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
