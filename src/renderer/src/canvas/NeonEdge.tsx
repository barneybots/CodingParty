import { useEffect, useRef, useState } from 'react'
import { EdgeLabelRenderer, Position, type EdgeProps } from '@xyflow/react'
import type { EdgeData } from '@shared/ipc'
import { motionOn } from '../motion'
import { useWorkspace } from '../store/workspace'

const SIDE: Record<Position, [number, number]> = {
  [Position.Left]: [-1, 0],
  [Position.Right]: [1, 0],
  [Position.Top]: [0, -1],
  [Position.Bottom]: [0, 1]
}

// Caminho de cabo: sai de cada ponta na direção do encaixe e "pende" com o peso, mais quanto
// mais longa a ligação. sway desloca a barriga do cabo (o balanço quando uma ponta se mexe).
function ropePath(
  sx: number,
  sy: number,
  sp: Position,
  tx: number,
  ty: number,
  tp: Position,
  sway: { dx: number; dy: number }
): [string, number, number] {
  const dist = Math.hypot(tx - sx, ty - sy)
  const reach = Math.min(160, Math.max(36, dist * 0.3))
  const sag = Math.min(140, dist * 0.2)
  const c1x = sx + SIDE[sp][0] * reach + sway.dx
  const c1y = sy + SIDE[sp][1] * reach + sag + sway.dy
  const c2x = tx + SIDE[tp][0] * reach + sway.dx
  const c2y = ty + SIDE[tp][1] * reach + sag + sway.dy
  // Ponto do meio da curva (t = 0,5), para a etiqueta
  const mx = 0.125 * sx + 0.375 * c1x + 0.375 * c2x + 0.125 * tx
  const my = 0.125 * sy + 0.375 * c1y + 0.375 * c2y + 0.125 * ty
  return [`M${sx},${sy} C${c1x},${c1y} ${c2x},${c2y} ${tx},${ty}`, mx, my]
}

// Balanço do cabo: quando o meio da ligação anda (um nó arrastado), a barriga fica um pouco
// para trás e volta como uma mola, até parar
function useSway(x: number, y: number): { dx: number; dy: number } {
  const [offset, setOffset] = useState({ dx: 0, dy: 0 })
  const st = useRef({ px: x, py: y, ox: 0, oy: 0, vx: 0, vy: 0, raf: 0 })
  useEffect(() => {
    const s = st.current
    const mx = x - s.px
    const my = y - s.py
    s.px = x
    s.py = y
    if (!motionOn() || (mx === 0 && my === 0)) return
    s.ox = Math.max(-70, Math.min(70, s.ox - mx * 0.5))
    s.oy = Math.max(-70, Math.min(70, s.oy - my * 0.5))
    if (s.raf) return
    const tick = (): void => {
      s.vx = (s.vx - s.ox * 0.14) * 0.8
      s.vy = (s.vy - s.oy * 0.14) * 0.8
      s.ox += s.vx
      s.oy += s.vy
      if (Math.abs(s.ox) + Math.abs(s.oy) + Math.abs(s.vx) + Math.abs(s.vy) < 0.4) {
        s.ox = s.oy = s.vx = s.vy = 0
        s.raf = 0
        setOffset({ dx: 0, dy: 0 })
        return
      }
      setOffset({ dx: s.ox, dy: s.oy })
      s.raf = requestAnimationFrame(tick)
    }
    s.raf = requestAnimationFrame(tick)
  }, [x, y])
  useEffect(() => () => cancelAnimationFrame(st.current.raf), [])
  return offset
}

// Ligação em forma de cabo (pende e balança), com gradiente. Quando uma mensagem passa por
// ela, um cometa de luz corre do remetente até o destinatário; enquanto quem recebeu está
// trabalhando no pedido, traços continuam correndo na direção dele.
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
  selected,
  data
}: EdgeProps): React.JSX.Element {
  const sway = useSway((sourceX + targetX) / 2, (sourceY + targetY) / 2)
  const [path, labelX, labelY] = ropePath(sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, sway)
  const meaning = (data ?? {}) as EdgeData
  const commands = meaning.kind === 'comanda'
  const pulse = useWorkspace((s) => s.pulses[id])
  // Com o mouse em cima, a etiqueta discreta mostra o tipo da ligação por extenso
  const [hover, setHover] = useState(false)
  // Última coisa que passou por esta ligação, para a dica ao passar o mouse
  const last = useWorkspace((s) =>
    s.activity.find((a) => (a.from === source && a.to === target) || (a.from === target && a.to === source))
  )
  // A última mensagem por aqui ainda está sendo trabalhada por quem recebeu
  const working = useWorkspace((s) => (last?.kind === 'message' || last?.kind === 'task') && s.status[last.to] === 'working')
  // Ligação entre um agente e um gerador que está fazendo a imagem que ele pediu: traços correm
  // do agente para o gerador até a imagem ficar pronta
  const imageFlow = useWorkspace((s) => {
    const [gen, agent] = s.generating[target] ? [target, source] : [source, target]
    const e = s.generating[gen]
    return Boolean(e && e.byId === agent && (e.state === 'queued' || e.state === 'running')) ? gen : null
  })
  const flowing = working || imageFlow !== null
  const flowTowardTarget = imageFlow !== null ? imageFlow === target : last?.from === source
  const badge = [commands && 'comanda', meaning.readOnly && 'só lê', meaning.label].filter(Boolean).join(' · ')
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
        {/* Seta na ponta de quem é comandado */}
        <marker id={`edge-arrow-${id}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" style={{ fill: 'var(--edge-to)' }} />
        </marker>
      </defs>
      <path className="neon-edge__glow" d={path} stroke={`url(#${gradientId})`} />
      <path
        className={`neon-edge__line${meaning.readOnly ? ' neon-edge__line--readonly' : ''}`}
        d={path}
        stroke={`url(#${gradientId})`}
        markerEnd={commands ? `url(#edge-arrow-${id})` : undefined}
      />
      {flowing && (
        <path className={`neon-edge__flow${flowTowardTarget ? '' : ' neon-edge__flow--reverse'}`} d={path} />
      )}
      {/* área invisível mais larga, para facilitar clicar e selecionar a ligação */}
      <path
        className="react-flow__edge-interaction"
        d={path}
        fill="none"
        strokeOpacity={0}
        strokeWidth={20}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
      >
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
      {(badge || selected) && (
        <EdgeLabelRenderer>
          <EdgeBadge
            id={id}
            source={source}
            target={target}
            meaning={meaning}
            badge={badge}
            quiet={!selected && !hover && !pulse}
            x={labelX}
            y={labelY}
          />
        </EdgeLabelRenderer>
      )}
    </g>
  )
}

// Etiqueta no meio da ligação: mostra o tipo/rótulo e abre o menu para mudar
function EdgeBadge({
  id,
  source,
  target,
  meaning,
  badge,
  quiet,
  x,
  y
}: {
  id: string
  source: string
  target: string
  meaning: EdgeData
  badge: string
  // Só um ponto no meio da ligação, para não cobrir os terminais; abre com o mouse em cima
  quiet: boolean
  x: number
  y: number
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [labeling, setLabeling] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  // Nomes e tipos dos dois lados (texto, para o seletor devolver sempre o mesmo valor)
  const ends = useWorkspace((s) => {
    const n = (nid: string): string => {
      const node = s.nodes.find((x) => x.id === nid)
      return `${node?.type ?? ''}\u0000${node?.data.title ?? ''}`
    }
    return `${n(source)}\u0001${n(target)}`
  })
  const [[sourceType, sourceTitle], [targetType, targetTitle]] = ends.split('\u0001').map((x) => x.split('\u0000'))
  // Banda conta como agente (a ligação vale para cada membro)
  const isAgent = (type: string): boolean => type === 'terminal' || type === 'band'
  const betweenAgents = isAgent(sourceType) && isAgent(targetType)
  const { setEdgeData, reverseEdge, onEdgesChange } = useWorkspace.getState()

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) {
        setOpen(false)
        setLabeling(false)
      }
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  const choose = (patch: EdgeData, reverse = false): void => {
    setEdgeData(id, patch)
    if (reverse) reverseEdge(id)
    setOpen(false)
  }

  return (
    <div
      ref={ref}
      className={`edge-badge nodrag nopan${quiet && !open ? ' edge-badge--quiet' : ''}`}
      // Tamanho legível em qualquer zoom (o rótulo fica dentro do canvas, que escala)
      style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px) scale(min(calc(1 / var(--canvas-zoom)), 1.6))` }}
    >
      <button className={`edge-badge__pill${badge ? '' : ' edge-badge__pill--empty'}`} title="Tipo da ligação" onClick={() => setOpen((o) => !o)}>
        {badge || 'tipo da ligação'}
      </button>
      {open && (
        <div className="menu edge-badge__menu">
          {betweenAgents ? (
            <>
              <button className={`menu__item${meaning.kind !== 'comanda' ? ' is-active' : ''}`} onClick={() => choose({ kind: 'conversa' })}>
                <span>Conversa</span>
                <span className="menu__hint">os dois falam à vontade</span>
              </button>
              <button className={`menu__item${meaning.kind === 'comanda' ? ' is-active' : ''}`} onClick={() => choose({ kind: 'comanda' })}>
                <span>{sourceTitle} manda em {targetTitle}</span>
                <span className="menu__hint">{targetTitle} só responde</span>
              </button>
              <button className="menu__item" onClick={() => choose({ kind: 'comanda' }, true)}>
                <span>{targetTitle} manda em {sourceTitle}</span>
                <span className="menu__hint">{sourceTitle} só responde</span>
              </button>
            </>
          ) : (
            <>
              <button className={`menu__item${!meaning.readOnly ? ' is-active' : ''}`} onClick={() => choose({ readOnly: false })}>
                <span>Lê e escreve</span>
              </button>
              <button className={`menu__item${meaning.readOnly ? ' is-active' : ''}`} onClick={() => choose({ readOnly: true })}>
                <span>Só lê</span>
                <span className="menu__hint">não escreve nem age</span>
              </button>
            </>
          )}
          <div className="menu__divider" />
          {labeling ? (
            <input
              className="input edge-badge__input"
              autoFocus
              placeholder="ex.: revisa, pede testes"
              defaultValue={meaning.label ?? ''}
              onKeyDown={(e) => {
                if (e.key === 'Enter') choose({ label: e.currentTarget.value.trim() || undefined })
                if (e.key === 'Escape') setLabeling(false)
              }}
            />
          ) : (
            <button className="menu__item" onClick={() => setLabeling(true)}>
              {meaning.label ? 'Mudar o rótulo' : 'Escrever um rótulo'}
            </button>
          )}
          <button className="menu__item menu__item--danger" onClick={() => onEdgesChange([{ type: 'remove', id }])}>
            Remover a ligação
          </button>
        </div>
      )}
    </div>
  )
}
