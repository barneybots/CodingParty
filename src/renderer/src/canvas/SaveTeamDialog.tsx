import { useState } from 'react'
import type { BoardNodeData, EdgeData, NoteNodeData, SavedTeam } from '@shared/ipc'
import { AGENT_LABELS } from '@shared/ipc'
import { nodeSize, useWorkspace, type AppNode, type GroupFlowNode } from '../store/workspace'
import { nodesInsideGroup } from './actions'

export function SaveTeamDialog(): React.JSX.Element | null {
  const groupId = useWorkspace((s) => s.saveTeamFrom)
  const group = useWorkspace((s) => s.nodes.find((n): n is GroupFlowNode => n.id === s.saveTeamFrom && n.type === 'frame'))
  if (!groupId || !group) return null
  return <SaveTeamForm key={groupId} group={group} />
}

// Monta a equipe salva a partir do que está dentro do grupo: terminais (com tipo, modelo e
// papel), notas e quadros (o fluxo, sem as tarefas) e as ligações entre eles.
function teamFromGroup(group: GroupFlowNode, nodes: AppNode[], edges: { source: string; target: string; data?: unknown }[], name: string, description: string): SavedTeam {
  const inside = nodesInsideGroup(group, nodes)
  const origin = { x: group.position.x, y: group.position.y }
  const keys = new Map<string, string>()
  const place = (n: AppNode): { x: number; y: number; width: number; height: number } => ({
    x: n.position.x - origin.x,
    y: n.position.y - origin.y,
    ...nodeSize(n)
  })

  const members: SavedTeam['members'] = []
  for (const n of inside) {
    if (n.type !== 'terminal') continue
    const key = `m${members.length}`
    keys.set(n.id, key)
    members.push({
      key,
      title: n.data.title,
      ...(n.data.roleId ? { roleId: n.data.roleId } : {}),
      kind: n.data.kind,
      ...(n.data.model ? { model: n.data.model } : {}),
      ...place(n)
    })
  }

  const extras: SavedTeam['extras'] = []
  for (const n of inside) {
    if (n.type === 'note') {
      const key = `x${extras.length}`
      keys.set(n.id, key)
      extras.push({ key, type: 'note', ...place(n), data: { title: n.data.title, text: n.data.text } as NoteNodeData })
    } else if (n.type === 'board') {
      const key = `x${extras.length}`
      keys.set(n.id, key)
      // Responsáveis viram a key do membro; quem está fora do grupo deixa a etapa sem responsável
      const stages = n.data.stages.map((s) => ({ ...s, owner: s.owner ? keys.get(s.owner) : undefined }))
      extras.push({ key, type: 'board', ...place(n), data: { title: n.data.title, stages, tasks: [], nextId: 1 } as BoardNodeData })
    }
  }

  const links: SavedTeam['links'] = edges
    .filter((e) => keys.has(e.source) && keys.has(e.target))
    .map((e) => ({ a: keys.get(e.source)!, b: keys.get(e.target)!, ...(e.data ? { data: e.data as EdgeData } : {}) }))

  return { id: `eq-${crypto.randomUUID().slice(0, 8)}`, name, description, members, extras, links }
}

function SaveTeamForm({ group }: { group: GroupFlowNode }): React.JSX.Element {
  const { nodes, edges, setSaveTeamFrom } = useWorkspace.getState()
  const [name, setName] = useState(group.data.title)
  const [description, setDescription] = useState('')
  const [saved, setSaved] = useState(false)
  const close = (): void => setSaveTeamFrom(null)
  const inside = nodesInsideGroup(group, nodes)
  const agents = inside.filter((n) => n.type === 'terminal')
  const others = inside.filter((n) => n.type === 'note' || n.type === 'board')

  const save = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!name.trim()) return
    await window.spacepart.teams.save(teamFromGroup(group, nodes, edges, name.trim(), description.trim() || `${agents.length} agentes`))
    setSaved(true)
    setTimeout(close, 900)
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">Salvar como equipe pronta</h2>
        <p className="dialog__subtitle">
          A equipe aparece em Equipe pronta para criar de novo com um clique, em qualquer workspace. Vão junto os agentes
          (tipo, modelo e papel), as notas e os quadros (o fluxo, sem as tarefas) e as ligações entre eles.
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
