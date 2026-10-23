import { getBezierPath, type EdgeProps } from '@xyflow/react'
import { useWorkspace } from '../store/workspace'

// Ligação com gradiente neon. Quando uma mensagem passa por ela, um pulso
// de luz corre do remetente até o destinatário.
export function NeonEdge({
  id,
  source,
  target,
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
  // Última coisa que passou por esta ligação, para a dica ao passar o mouse
  const last = useWorkspace((s) =>
    s.activity.find((a) => (a.from === source && a.to === target) || (a.from === target && a.to === source))
  )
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
      <path className="react-flow__edge-interaction" d={path} fill="none" strokeOpacity={0} strokeWidth={20}>
        <title>
          {last
            ? `${new Date(last.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} · ${last.fromTitle} → ${last.toTitle}\n${last.summary.slice(0, 280)}`
            : 'Nenhuma mensagem por esta ligação ainda'}
        </title>
      </path>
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
