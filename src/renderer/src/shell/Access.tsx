import { useT } from '../i18n'
import { useWorkspace } from '../store/workspace'
import { terminals } from './agents'
import { accessOf, setAccess, share, type Access as Level } from './teams'
import { Btn } from './ui'

// Quem alcança uma nota, um quadro, uma página ou um gerador, e se pode mexer
export function Access({ id }: { id: string }): React.JSX.Element | null {
  const { t } = useT()
  useWorkspace((s) => s.edges)
  useWorkspace((s) => s.nodes)
  const agents = terminals()
  if (!agents.length) return null
  const now = new Map(agents.map((agent) => [agent.id, accessOf(id, agent.id)]))
  const levels = new Set(now.values())
  const reach = agents.filter((agent) => now.get(agent.id) !== 'none')
  const label = !reach.length ? t('con.access.onlyYou')
    : levels.size === 1 ? t(levels.has('write') ? 'con.access.allWrite' : 'con.access.allRead')
      : t('con.access.some', { names: reach.map((agent) => agent.data.title + (now.get(agent.id) === 'read' ? ` (${t('con.access.read')})` : '')).join(', ') })
  const options: [Level, string][] = [['write', t('con.access.write')], ['read', t('con.access.read')], ['none', t('con.access.none')]]
  const row = (key: string, name: string, value: Level | undefined, ids: string[]): React.JSX.Element => (
    <div className="cp-access__row" key={key} role="group" aria-label={name}>
      <span>{name}</span>
      {options.map(([level, text]) => <button key={level} type="button" className="cp-choice" aria-pressed={value === level} onClick={() => setAccess(id, ids, level)}>{text}</button>)}
    </div>
  )
  const box = (
    <details className="cp-access">
      <summary>{label}</summary>
      {agents.length > 1 && row('all', t('con.everyone'), levels.size === 1 ? [...levels][0] : undefined, agents.map((agent) => agent.id))}
      {agents.map((agent) => row(agent.id, agent.data.title, now.get(agent.id), [agent.id]))}
    </details>
  )
  // Ninguém alcança: um clique resolve
  return reach.length ? box : <div className="cp-access-shut">{box}<Btn onClick={() => share(id)}>{t('con.access.open')}</Btn></div>
}
