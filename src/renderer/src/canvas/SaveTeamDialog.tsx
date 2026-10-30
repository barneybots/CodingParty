import { useState } from 'react'
import { AGENT_LABELS } from '@shared/ipc'
import { useWorkspace, type GroupFlowNode } from '../store/workspace'
import { nodesInsideGroup } from './actions'
import { teamFromNodes } from './teamFromNodes'

export function SaveTeamDialog(): React.JSX.Element | null {
  const groupId = useWorkspace((s) => s.saveTeamFrom)
  const group = useWorkspace((s) => s.nodes.find((n): n is GroupFlowNode => n.id === s.saveTeamFrom && n.type === 'frame'))
  if (!groupId || !group) return null
  return <SaveTeamForm key={groupId} group={group} />
}

function SaveTeamForm({ group }: { group: GroupFlowNode }): React.JSX.Element {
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
      teamFromNodes(inside, edges, group.position, name.trim(), description.trim() || `${agents.length} agentes`)
    )
    setSaved(true)
    setTimeout(close, 900)
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">Salvar como equipe pronta</h2>
        <p className="dialog__subtitle">
          A equipe aparece em Equipe pronta para criar de novo com um clique, em qualquer workspace. Vão junto os agentes
          (tipo, modelo e papel), as notas, os quadros (o fluxo, sem as tarefas), os portals, os geradores de imagem (a receita,
          sem as imagens) e as ligações entre eles.
        </p>
        <label className="field">
          <span className="field__label">Nome</span>
          <input className="input" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
          <span className="field__hint">Uma equipe salva com o mesmo nome é substituída.</span>
        </label>
        <label className="field">
          <span className="field__label">Descrição</span>
          <input className="input" value={description} placeholder="Para que serve esta equipe" onChange={(e) => setDescription(e.target.value)} />
        </label>
        <div className="save-team__summary">
          {agents.map((n) => (
            <span key={n.id} className="team-card__member">
              {n.data.title} · {n.type === 'terminal' ? AGENT_LABELS[n.data.kind] : ''}
            </span>
          ))}
          {others.map((n) => (
            <span key={n.id} className="team-card__extra">
              + {n.type === 'board' ? 'quadro' : 'nota'} {n.data.title}
            </span>
          ))}
        </div>
        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            Cancelar
          </button>
          <button type="submit" className="button button--primary" disabled={!name.trim() || saved}>
            {saved ? 'Salva ✓' : 'Salvar equipe'}
          </button>
        </div>
      </form>
    </div>
  )
}
