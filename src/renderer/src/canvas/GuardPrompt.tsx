import { useReactFlow } from '@xyflow/react'
import { Icon } from '../components/Icon'
import { useWorkspace, type AppNode } from '../store/workspace'
import { focusTerminal } from './actions'
import { useT } from '../i18n'

const CATEGORY_LABEL = { admin: 'canvas.guard.admin', registro: 'canvas.guard.registro', apagar: 'canvas.guard.apagar' } as const

// Trava de segurança: um agente quer rodar algo arriscado e está esperando você responder.
// Fica no alto da tela até a resposta (sem resposta em 3 minutos, o comando é bloqueado).
export function GuardPrompt(): React.JSX.Element | null {
  const queue = useWorkspace((s) => s.guardQueue)
  const rf = useReactFlow<AppNode>()
  const { t } = useT()
  if (queue.length === 0) return null
  const answer = (id: string, allow: boolean): void => {
    window.spacepart.bus.answerGuard(id, allow)
    useWorkspace.getState().resolveGuard(id)
  }
  return (
    <div className="guard-stack" role="alertdialog" aria-label={t('canvas.guard.aria')}>
      {queue.map((r) => (
        <section key={r.id} className={`guard-card guard-card--${r.category}`}>
          <header className="guard-card__head">
            <Icon name="shield" size={16} />
            <span className="guard-card__kind">{t(CATEGORY_LABEL[r.category])}</span>
            <span className="node-spacer" />
            <button className="guard-card__agent" title={t('canvas.guard.goToAgent')} onClick={() => focusTerminal(rf, r.terminalId)}>
              {r.title}
            </button>
          </header>
          <p className="guard-card__reason">
            <strong>{r.title}</strong> {r.reason}:
          </p>
          <pre className="guard-card__command">{r.command}</pre>
          <div className="guard-card__actions">
            <button className="button" onClick={() => answer(r.id, false)}>
              {t('canvas.guard.block')}
            </button>
            <button className="button button--primary" onClick={() => answer(r.id, true)}>
              {t('canvas.guard.allow')}
            </button>
          </div>
        </section>
      ))}
    </div>
  )
}
