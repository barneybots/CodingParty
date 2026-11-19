import { useEffect, useState } from 'react'
import { saveNow } from '../store/persistence'
import { useWorkspace } from '../store/workspace'
import { Icon } from './Icon'
import { useT } from '../i18n'

// Aviso quando o workspace não foi para o disco nem depois das novas tentativas (outro programa
// segurando o arquivo, disco cheio). Some sozinho na próxima mudança, que grava de novo.
export function SaveWarning(): React.JSX.Element | null {
  const { t } = useT()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => window.spacepart.workspace.onSaveFailed((e) => setError(e.error)), [])
  useEffect(() => {
    if (!error) return
    return useWorkspace.subscribe((s, prev) => {
      if (s.nodes !== prev.nodes || s.edges !== prev.edges) setError(null)
    })
  }, [error])

  if (!error) return null
  return (
    <div className="save-warning" role="alert">
      <Icon name="alert" size={15} />
      <span>
        {t('shell.save.failed')} <span className="save-warning__detail">{error}</span>
      </span>
      <button className="button" onClick={() => (setError(null), saveNow())}>
        {t('shell.save.retry')}
      </button>
      <button className="icon-button" title={t('common.close')} onClick={() => setError(null)}>
        <Icon name="close" size={13} />
      </button>
    </div>
  )
}
