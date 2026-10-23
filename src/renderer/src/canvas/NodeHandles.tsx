import { Handle, Position } from '@xyflow/react'

// Pontos de ligação nos quatro lados. O canvas usa ConnectionMode.Loose,
// então qualquer ponto liga com qualquer outro (a ligação não tem direção).
export function NodeHandles(): React.JSX.Element {
  return (
    <>
      <Handle id="t" type="source" position={Position.Top} className="node-handle" />
      <Handle id="r" type="source" position={Position.Right} className="node-handle" />
      <Handle id="b" type="source" position={Position.Bottom} className="node-handle" />
      <Handle id="l" type="source" position={Position.Left} className="node-handle" />
    </>
  )
}
