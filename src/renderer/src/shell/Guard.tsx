import { Component, type ReactNode } from 'react'
import { t } from '@shared/i18n'
import { Btn } from './ui'

// Um erro numa parte da tela fica nela: o resto continua funcionando, e dá para tentar de novo
export class Guard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }
  componentDidCatch(error: Error): void {
    window.spacepart.log.error(error.stack ?? String(error))
  }
  render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="cp-call cp-call--error" role="alert">
        <div className="cp-call__title">{t('con.broke')}</div>
        <p className="cp-dim">{error.message}</p>
        <div className="cp-btns cp-btns--end">
          <Btn onClick={() => window.spacepart.log.openFolder()}>{t('con.brokeLogs')}</Btn>
          <Btn strong onClick={() => this.setState({ error: null })}>{t('con.retry')}</Btn>
        </div>
      </div>
    )
  }
}
