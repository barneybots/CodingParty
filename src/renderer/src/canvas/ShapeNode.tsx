import { memo, useState } from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import { NODE_COLORS } from '@shared/ipc'
import { useWorkspace, type ShapeFlowNode } from '../store/workspace'
import { Icon } from '../components/Icon'
import { useT } from '../i18n'

const STROKE = 2.5
const PAD = STROKE

// Desenho livre no canvas: retângulo, elipse, seta, traço de caneta ou texto.
// Retângulo e elipse também aceitam um texto no meio (duplo clique).
export const ShapeNode = memo(function ShapeNode({ id, data, selected, width, height }: NodeProps<ShapeFlowNode>): React.JSX.Element {
  const { t } = useT()
  const { updateShape, removeNodes } = useWorkspace.getState()
  const [editing, setEditing] = useState(data.shape === 'text' && !data.text)
  const w = width ?? 100
  const h = height ?? 60
  const canHaveText = data.shape === 'rect' || data.shape === 'ellipse' || data.shape === 'text'
  const style = { '--shape-color': data.color } as React.CSSProperties

  const finishEditing = (value: string): void => {
    setEditing(false)
    if (data.shape === 'text' && !value.trim()) removeNodes([id])
    else updateShape(id, { text: value })
  }

  return (
    <div
      className={`shape-node shape-node--${data.shape}${selected ? ' is-selected' : ''}`}
      style={style}
      onDoubleClick={() => canHaveText && setEditing(true)}
    >
      <NodeResizer
        minWidth={16}
        minHeight={16}
        isVisible={selected && data.shape !== 'text'}
        lineClassName="node-resize-line"
        handleClassName="node-resize-handle"
      />

      {selected && (
        <div className="shape-node__tools nodrag">
          {NODE_COLORS.map((c) => (
            <button
              key={c}
              className={`group-node__swatch${c === data.color ? ' is-active' : ''}`}
              style={{ background: c }}
              title={t('canvas.shape.color')}
              onClick={() => updateShape(id, { color: c })}
            />
          ))}
          <button className="icon-button icon-button--danger" title={t('canvas.shape.delete')} onClick={() => removeNodes([id])}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {data.shape !== 'text' && (
        <svg className="shape-node__svg" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
          <defs>
            <marker id={`arrow-${id}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill={data.color} />
            </marker>
          </defs>
          {data.shape === 'rect' && (
            <rect x={PAD} y={PAD} width={Math.max(w - PAD * 2, 1)} height={Math.max(h - PAD * 2, 1)} rx={10} className="shape-node__stroke shape-node__fill" />
          )}
          {data.shape === 'ellipse' && (
            <ellipse cx={w / 2} cy={h / 2} rx={Math.max(w / 2 - PAD, 1)} ry={Math.max(h / 2 - PAD, 1)} className="shape-node__stroke shape-node__fill" />
          )}
          {data.shape === 'arrow' && data.points && data.points.length === 2 && (
            <line
              x1={data.points[0][0] * w}
              y1={data.points[0][1] * h}
              x2={data.points[1][0] * w}
              y2={data.points[1][1] * h}
              className="shape-node__stroke"
              markerEnd={`url(#arrow-${id})`}
            />
          )}
          {data.shape === 'pen' && data.points && (
            <polyline
              points={data.points.map(([x, y]) => `${x * w},${y * h}`).join(' ')}
              className="shape-node__stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
        </svg>
      )}

      {canHaveText &&
        (editing ? (
          <textarea
            className="shape-node__text shape-node__text--editing nodrag nowheel"
            defaultValue={data.text ?? ''}
            autoFocus
            spellCheck={false}
            placeholder={data.shape === 'text' ? t('canvas.shape.textPlaceholder') : ''}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => finishEditing(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) e.currentTarget.blur()
            }}
          />
        ) : (
          data.text && <div className="shape-node__text">{data.text}</div>
        ))}
    </div>
  )
})
