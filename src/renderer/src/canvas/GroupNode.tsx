import { memo } from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import { NODE_COLORS } from '@shared/ipc'
import { terminalsInside, useWorkspace, type GroupFlowNode } from '../store/workspace'
import { ensureRole } from '../store/persistence'
import { EditableTitle } from './EditableTitle'
import { Icon } from '../components/Icon'

// Moldura que agrupa nós. Arrastar o cabeçalho leva junto tudo que está dentro
// (ver onNodeDrag em Canvas.tsx). O corpo deixa o clique passar para o canvas.
// O grupo também funciona como equipe: dá para escrever para todos e pôr um regente.
export const GroupNode = memo(function GroupNode({ id, data, selected }: NodeProps<GroupFlowNode>): React.JSX.Element {
  const { renameNode, removeNodes, setGroupColor, addConductor, openComposer, setSaveTeamFrom, setPartituraExport } = useWorkspace.getState()
  const members = useWorkspace((s) => {
    const group = s.nodes.find((n) => n.id === id)
    return group ? terminalsInside(group, s.nodes).length : 0
  })
  const hasConductor = useWorkspace((s) => {
    const group = s.nodes.find((n) => n.id === id)
    return group ? terminalsInside(group, s.nodes).some((t) => t.data.roleId === 'regente') : false
  })

  const addConductorWithRole = async (): Promise<void> => {
    await ensureRole('regente')
    addConductor(id)
  }

  return (
    <div
      className={`group-node${selected ? ' is-selected' : ''}`}
      style={{ '--group-color': data.color } as React.CSSProperties}
    >
      <NodeResizer
        minWidth={240}
        minHeight={160}
        isVisible={selected}
        lineClassName="node-resize-line"
        handleClassName="node-resize-handle"
      />
      <header className="group-node__header node-drag">
        <EditableTitle className="node-title" value={data.title} onChange={(t) => renameNode(id, t)} />
        {members > 0 && (
          <span className="group-node__count">
            {members} {members === 1 ? 'agente' : 'agentes'}
          </span>
        )}
        <span className="group-node__colors nodrag">
          {NODE_COLORS.map((c) => (
            <button
              key={c}
              className={`group-node__swatch${c === data.color ? ' is-active' : ''}`}
              style={{ background: c }}
              title="Cor do grupo"
              onClick={() => setGroupColor(id, c)}
            />
          ))}
        </span>
        {members > 0 && (
          <button className="icon-button nodrag" title="Escrever para todos os agentes do grupo" onClick={() => openComposer(id)}>
            <Icon name="pencil" size={14} />
          </button>
        )}
        {members > 0 && (
          <button className="icon-button nodrag" title="Salvar como equipe pronta (aparece em Equipe pronta)" onClick={() => setSaveTeamFrom(id)}>
            <Icon name="save" size={14} />
          </button>
        )}
        {members > 0 && (
          <button className="icon-button nodrag" title="Exportar como partitura (arquivo para guardar ou mandar para alguém)" onClick={() => setPartituraExport({ groupId: id })}>
            <Icon name="share" size={14} />
          </button>
        )}
        {members > 0 && !hasConductor && (
          <button className="group-node__action nodrag" title="Adiciona um agente regente ligado a todos do grupo" onClick={addConductorWithRole}>
            + Regente
          </button>
        )}
        <button
          className="icon-button icon-button--danger nodrag"
          title="Desfazer grupo (os nós continuam no canvas)"
          onClick={() => removeNodes([id])}
        >
          <Icon name="close" size={14} />
        </button>
      </header>
    </div>
  )
})
