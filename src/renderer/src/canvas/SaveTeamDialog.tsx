import { useState } from 'react'
import { AGENT_LABELS } from '@shared/ipc'
import { useWorkspace, type GroupFlowNode } from '../store/workspace'
import { nodesInsideGroup } from './actions'
import { teamFromNodes } from './teamFromNodes'
import { useT } from '../i18n'

export function SaveTeamDialog(): React.JSX.Element | null {
  const groupId = useWorkspace((s) => s.saveTeamFrom)
  const group = useWorkspace((s) => s.nodes.find((n): n is GroupFlowNode => n.id === s.saveTeamFrom && n.type === 'frame'))
  if (!groupId || !group) return null
  return <SaveTeamForm key={groupId} group={group} />
}

function SaveTeamForm({ group }: { group: GroupFlowNode }): React.JSX.Element {
  const { t } = useT()
  const { nodes, edges, setSaveTeamFrom } = useWorkspace.getState()
  const [name, setName] = useState(group.data.title)
  const [description, setDescription] = useState('')
  const [saved, setSaved] = useState(false)
  const close = (): void => setSaveTeamFrom(null)
  const inside = nodesInsideGroup(group, nodes)
  const agents = inside.filter((n) => n.type === 'terminal')
  const others = inside.filter((n) => n.type === 'note' || n.type === 'board' || n.type === 'portal' || n.type === 'generator')

  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!name.trim()) return
    await window.spacepart.teams.save(
      teamFromNodes(inside, edges, group.position, name.trim(), description.trim() || t('agents.saveTeam.defaultDescription', { n: agents.length }))
    )
    setSaved(true)
    setTimeout(close, 900)
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{t('agents.saveTeam.title')}</h2>
        <p className="dialog__subtitle">{t('agents.saveTeam.subtitle')}</p>
        <label className="field">
          <span className="field__label">{t('agents.name')}</span>
          <input className="input" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
          <span className="field__hint">{t('agents.saveTeam.nameHint')}</span>
        </label>
        <label className="field">
          <span className="field__label">{t('agents.saveTeam.description')}</span>
          <input className="input" value={description} placeholder={t('agents.saveTeam.descriptionPlaceholder')} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="save-team__summary">
          {agents.map((n) => (
            <span key={n.id} className="team-card__member">
              {n.data.title} · {n.type === 'terminal' ? AGENT_LABELS[n.data.kind] : ''}
            </span>
          ))}
          {others.map((n) => (
            <span key={n.id} className="team-card__extra">
              + {n.type === 'board' ? t('agents.teams.extraBoard') : t('agents.teams.extraNote')} {n.data.title}
            </span>
          ))}
        </div>
        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button button--primary" disabled={!name.trim() || saved}>
            {saved ? t('agents.saveTeam.saved') : t('agents.saveTeam.save')}
          </button>
        </div>
      </form>
    </div>
  )
}
