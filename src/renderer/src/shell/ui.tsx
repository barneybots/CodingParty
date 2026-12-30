import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { t, type Key } from '@shared/i18n'
import type { AgentState } from './agents'
import { useCount } from './feel'

// Botão do console: [ texto ]. strong: a ação principal
export function Btn({ strong, tone, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { strong?: boolean; tone?: 'warn' | 'error' }): React.JSX.Element {
  return <button type="button" className={`cp-btn${strong ? ' cp-btn--strong' : ''}${tone ? ` cp-${tone}` : ''} ${className}`} {...props} />
}

const SIGNS: Record<AgentState, [glyph: string, tone: string]> = {
  off: ['–', 'cp-dim'], idle: ['○', 'cp-dim'], working: ['●', 'cp-spin'], waiting: ['!', 'cp-warn'], done: ['✓', 'cp-ok'], error: ['✕', 'cp-error']
}

export const Sign = ({ state }: { state: AgentState }): React.JSX.Element => <span className={SIGNS[state][1]} aria-hidden="true">{SIGNS[state][0]}</span>

export const StateLabel = ({ state }: { state: AgentState }): React.JSX.Element => (
  <span className={`cp-state${state === 'working' ? '' : ` ${SIGNS[state][1]}`}`}>
    <Sign state={state} /> {t(`con.state.${state}` as Key)}
  </span>
)

export const Bar = ({ percent }: { percent: number }): React.JSX.Element => {
  const shown = useCount(percent)
  const full = Math.max(0, Math.min(10, Math.round(shown / 10)))
  return (
    <span className="cp-bar" role="img" aria-label={`${Math.round(percent)}%`}>
      {'█'.repeat(full)}<i>{'░'.repeat(10 - full)}</i> {Math.round(shown)}%
    </span>
  )
}

export const Empty = ({ text, action, run }: { text: string; action?: string; run?(): void }): React.JSX.Element => (
  <div className="cp-page">
    <p className="cp-dim cp-says">{text}</p>
    {action && <div className="cp-btns cp-gap"><Btn strong onClick={run}>{action}</Btn></div>}
  </div>
)

// Várias coisas do mesmo tipo (quadros, páginas, geradores): uma por vez, com os nomes em cima
export const Pages = ({ list, value, onPick }: { list: [string, string][]; value: string; onPick(id: string): void }): React.JSX.Element | null =>
  list.length < 2 ? null : (
    <div className="cp-choices cp-pages">
      {list.map(([id, name]) => <button key={id} type="button" className="cp-choice" aria-pressed={id === value} onClick={() => onPick(id)}>{name}</button>)}
    </div>
  )

export const Choice = <T extends string | number | boolean>({ label, hint, value, options, onPick }: {
  label: string
  hint?: ReactNode
  value: T
  options: [T, string][]
  onPick(value: T): void
}): React.JSX.Element => (
  <div className="cp-setting">
    <div className="cp-title">{label}</div>
    {hint && <p className="cp-dim">{hint}</p>}
    <div className="cp-choices" role="group" aria-label={label}>
      {options.map(([option, name]) => (
        <button key={String(option)} type="button" className="cp-choice" aria-pressed={option === value} onClick={() => option !== value && onPick(option)}>
          {name}
        </button>
      ))}
    </div>
  </div>
)

export const timeOf = (at: number, locale: string): string => (at ? new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : '')
