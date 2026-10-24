import { getBezierPath, type EdgeProps } from '@xyflow/react'
import { useWorkspace } from '../store/workspace'

// Ligação com gradiente neon. Quando uma mensagem passa por ela, um cometa de luz corre do
// remetente até o destinatário; enquanto quem recebeu está trabalhando no pedido, traços
// continuam correndo na direção dele.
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
  // A última mensagem por aqui ainda está sendo trabalhada por quem recebeu
  const flowing = useWorkspace((s) => last?.kind === 'message' && s.status[last.to] === 'working')
  const gradientId = `edge-gradient-${id}`
  const reverse = pulse !== undefined && pulse.from !== source
  const motion = (delay: number): React.JSX.Element => (
    <animateMotion
      dur="0.9s"
      begin={`${delay}s`}
      fill="freeze"
      path={path}
      keyPoints={reverse ? '1;0' : '0;1'}
      keyTimes="0;1"
      calcMode="spline"
      keySplines="0.4 0 0.2 1"
    />
  )

  return (
    <g className={`neon-edge${selected ? ' is-selected' : ''}${pulse || flowing ? ' is-active' : ''}`}>
      <defs>
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1={sourceX} y1={sourceY} x2={targetX} y2={targetY}>
          <stop offset="0" style={{ stopColor: 'var(--edge-from)' }} />
          <stop offset="1" style={{ stopColor: 'var(--edge-to)' }} />
        </linearGradient>
      </defs>
      <path className="neon-edge__glow" d={path} stroke={`url(#${gradientId})`} />
      <path className="neon-edge__line" d={path} stroke={`url(#${gradientId})`} />
      {flowing && (
        <path className={`neon-edge__flow${last?.from === source ? '' : ' neon-edge__flow--reverse'}`} d={path} />
      )}
      {/* área invisível mais larga, para facilitar clicar e selecionar a ligação */}
      <path className="react-flow__edge-interaction" d={path} fill="none" strokeOpacity={0} strokeWidth={20}>
        <title>
          {last
            ? `${new Date(last.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} · ${last.fromTitle} → ${last.toTitle}${flowing ? ' (trabalhando nisso)' : ''}\n${last.summary.slice(0, 280)}`
            : 'Nenhuma mensagem por esta ligação ainda'}
        </title>
      </path>
      {pulse && (
        <g key={pulse.at}>
          {/* rastro: dois pontos menores logo atrás do principal */}
          <circle r={3} className="neon-edge__trail neon-edge__trail--2" opacity={0}>
            {motion(0.12)}
            <set attributeName="opacity" to="0.3" begin="0.12s" />
          </circle>
          <circle r={4} className="neon-edge__trail" opacity={0}>
            {motion(0.06)}
            <set attributeName="opacity" to="0.55" begin="0.06s" />
          </circle>
          <circle r={5.5} className="neon-edge__pulse">
            {motion(0)}
          </circle>
        </g>
      )}
    </g>
  )
}
