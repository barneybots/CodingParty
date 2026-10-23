import { getBezierPath, type EdgeProps } from '@xyflow/react'
import { useWorkspace } from '../store/workspace'

// Ligação com gradiente neon. Quando uma mensagem passa por ela, um pulso
// de luz corre do remetente até o destinatário.
export function NeonEdge({
  id,
  source,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected
}: EdgeProps): React.JSX.Element {
  const [path] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition })
  const pulse = useWorkspace((s) => s.pulses[id])
  const gradientId = `edge-gradient-${id}`
  const reverse = pulse !== undefined && pulse.from !== source

  return (
    <g className={`neon-edge${selected ? ' is-selected' : ''}${pulse ? ' is-active' : ''}`}>
      <defs>
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1={sourceX} y1={sourceY} x2={targetX} y2={targetY}>
          <stop offset="0" stopColor="#22e5ff" />
          <stop offset="1" stopColor="#a855f7" />
        </linearGradient>
      </defs>
      <path className="neon-edge__glow" d={path} stroke={`url(#${gradientId})`} />
      <path className="neon-edge__line" d={path} stroke={`url(#${gradientId})`} />
      {/* área invisível mais larga, para facilitar clicar e selecionar a ligação */}
      <path className="react-flow__edge-interaction" d={path} fill="none" strokeOpacity={0} strokeWidth={20} />
      {pulse && (
        <circle key={pulse.at} r={5} className="neon-edge__pulse">
          <animateMotion
            dur="0.9s"
            fill="freeze"
            path={path}
            keyPoints={reverse ? '1;0' : '0;1'}
            keyTimes="0;1"
            calcMode="linear"
          />
        </circle>
      )}
    </g>
  )
}
