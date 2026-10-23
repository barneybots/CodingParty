import { memo } from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import { NEON_COLORS } from '@shared/ipc'
import { useWorkspace, type GroupFlowNode } from '../store/workspace'
import { EditableTitle } from './EditableTitle'

// Moldura que agrupa nós. Arrastar o cabeçalho leva junto tudo que está dentro
// (ver onNodeDrag em Canvas.tsx). O corpo deixa o clique passar para o canvas.
export const GroupNode = memo(function GroupNode({ id, data, selected }: NodeProps<GroupFlowNode>): React.JSX.Element {
  const { renameNode, removeNodes, setGroupColor } = useWorkspace.getState()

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
        <span className="group-node__colors nodrag">
          {NEON_COLORS.map((c) => (
            <button
              key={c}
              className={`group-node__swatch${c === data.color ? ' is-active' : ''}`}
              style={{ background: c }}
              title="Cor do grupo"
              onClick={() => setGroupColor(id, c)}
            />
          ))}
        </span>
        <button
          className="icon-button icon-button--danger nodrag"
          title="Desfazer grupo (os nós continuam no canvas)"
          onClick={() => removeNodes([id])}
        >
          ×
        </button>
      </header>
    </div>
  )
})
