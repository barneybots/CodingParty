import { useEffect, useRef, useState } from 'react'
import { EdgeLabelRenderer, Position, type ConnectionLineComponentProps, type EdgeProps } from '@xyflow/react'
import type { EdgeData } from '@shared/ipc'
import { motionOn } from '../motion'
import { takeJustLinked, useWorkspace, type AppNode } from '../store/workspace'
import { useT } from '../i18n'

const SIDE: Record<Position, [number, number]> = {
  [Position.Left]: [-1, 0],
  [Position.Right]: [1, 0],
  [Position.Top]: [0, -1],
  [Position.Bottom]: [0, 1]
}

type Sway = { ax: number; ay: number; bx: number; by: number }
const STILL: Sway = { ax: 0, ay: 0, bx: 0, by: 0 }

// Caminho de cabo: sai de cada ponta na direção do encaixe e "pende" com o peso, mais quanto
// mais longa a ligação. sway desloca a barriga do cabo de cada lado (o balanço de uma ponta chega
// ao outro lado mais fraco, por isso cada lado tem o seu).
function ropePath(sx: number, sy: number, sp: Position, tx: number, ty: number, tp: Position, sway: Sway): [string, number, number] {
  const dist = Math.hypot(tx - sx, ty - sy)
  const reach = Math.min(160, Math.max(36, dist * 0.3))
  const sag = Math.min(140, dist * 0.2)
  const c1x = sx + SIDE[sp][0] * reach + sway.ax
  const c1y = sy + SIDE[sp][1] * reach + sag + sway.ay
  const c2x = tx + SIDE[tp][0] * reach + sway.bx
  const c2y = ty + SIDE[tp][1] * reach + sag + sway.by
  // Ponto do meio da curva (t = 0,5), para a etiqueta
  const mx = 0.125 * sx + 0.375 * c1x + 0.375 * c2x + 0.125 * tx
  const my = 0.125 * sy + 0.375 * c1y + 0.375 * c2y + 0.125 * ty
  return [`M${sx},${sy} C${c1x},${c1y} ${c2x},${c2y} ${tx},${ty}`, mx, my]
}

const RAIL_STUB = 24
const RAIL_RADIUS = 10

// Trilho: linhas retas com até duas curvas arredondadas, para canvas cheios
function railPath(sx: number, sy: number, sp: Position, tx: number, ty: number, tp: Position): [string, number, number] {
  const [a, b] = [SIDE[sp], SIDE[tp]]
  const start = { x: sx + a[0] * RAIL_STUB, y: sy + a[1] * RAIL_STUB }
  const end = { x: tx + b[0] * RAIL_STUB, y: ty + b[1] * RAIL_STUB }
  const startsFlat = a[0] !== 0
  const endsFlat = b[0] !== 0
  let middle: { x: number; y: number }[]
  if (startsFlat && endsFlat) middle = [{ x: (start.x + end.x) / 2, y: start.y }, { x: (start.x + end.x) / 2, y: end.y }]
  else if (!startsFlat && !endsFlat) middle = [{ x: start.x, y: (start.y + end.y) / 2 }, { x: end.x, y: (start.y + end.y) / 2 }]
  else middle = [startsFlat ? { x: end.x, y: start.y } : { x: start.x, y: end.y }]
  const points = [{ x: sx, y: sy }, start, ...middle, end, { x: tx, y: ty }]
  let d = `M${sx},${sy}`
  for (let i = 1; i < points.length - 1; i++) {
    const [prev, at, next] = [points[i - 1], points[i], points[i + 1]]
    const toPrev = Math.hypot(prev.x - at.x, prev.y - at.y)
    const toNext = Math.hypot(next.x - at.x, next.y - at.y)
    const r = Math.min(RAIL_RADIUS, toPrev / 2, toNext / 2)
    if (r < 0.5) {
      d += ` L${at.x},${at.y}`
      continue
    }
    const from = { x: at.x + ((prev.x - at.x) / toPrev) * r, y: at.y + ((prev.y - at.y) / toPrev) * r }
    const to = { x: at.x + ((next.x - at.x) / toNext) * r, y: at.y + ((next.y - at.y) / toNext) * r }
    d += ` L${from.x},${from.y} Q${at.x},${at.y} ${to.x},${to.y}`
  }
  d += ` L${tx},${ty}`
  const mid = middle.length === 2 ? { x: (middle[0].x + middle[1].x) / 2, y: (middle[0].y + middle[1].y) / 2 } : middle[0]
  return [d, mid.x, mid.y]
}

// Física do balanço. Quem se mexe puxa mais o próprio lado; o outro lado recebe só uma parte, e
// com a mola um pouco diferente, então o cabo ondula em vez de só ir e voltar inteiro.
const NEAR_PULL = 0.55
const FAR_PULL = 0.14
const MAX_SWAY = 90
const STIFF_A = 0.13
const STIFF_B = 0.105
const DAMPING = 0.84
const FRAME_MS = 1000 / 60
// Tranco de um cabo recém-ligado
const PLUCK = 58
const MESSAGE_NUDGE = 20
// Trecho da mensagem na etiqueta que viaja pelo cabo
const PARCEL_CHARS = 26
const PARCEL_CHAR_WIDTH = 6.2
const clampSway = (v: number): number => Math.max(-MAX_SWAY, Math.min(MAX_SWAY, v))

function useRopeSway(sx: number, sy: number, tx: number, ty: number, enabled: boolean, pluck: boolean, nudge?: number): Sway {
  const [offset, setOffset] = useState<Sway>(STILL)
  const st = useRef({ sx, sy, tx, ty, ax: 0, ay: 0, bx: 0, by: 0, vax: 0, vay: 0, vbx: 0, vby: 0, raf: 0, last: 0 })

  const run = useRef(() => {})
  run.current = () => {
    const s = st.current
    if (s.raf) return
    s.last = performance.now()
    const tick = (now: number): void => {
      // A mesma velocidade em telas de 60 Hz ou 144 Hz
      const steps = Math.max(1, Math.min(4, Math.round((now - s.last) / FRAME_MS)))
      s.last = now
      for (let i = 0; i < steps; i++) {
        s.vax = (s.vax - s.ax * STIFF_A) * DAMPING
        s.vay = (s.vay - s.ay * STIFF_A) * DAMPING
        s.vbx = (s.vbx - s.bx * STIFF_B) * DAMPING
        s.vby = (s.vby - s.by * STIFF_B) * DAMPING
        s.ax += s.vax
        s.ay += s.vay
        s.bx += s.vbx
        s.by += s.vby
      }
      const energy = [s.ax, s.ay, s.bx, s.by, s.vax, s.vay, s.vbx, s.vby].reduce((sum, v) => sum + Math.abs(v), 0)
      if (energy < 0.5) {
        s.ax = s.ay = s.bx = s.by = s.vax = s.vay = s.vbx = s.vby = 0
        s.raf = 0
        setOffset(STILL)
        return
      }
      setOffset({ ax: s.ax, ay: s.ay, bx: s.bx, by: s.by })
      s.raf = requestAnimationFrame(tick)
    }
    s.raf = requestAnimationFrame(tick)
  }

  useEffect(() => {
    const s = st.current
    const [dsx, dsy, dtx, dty] = [sx - s.sx, sy - s.sy, tx - s.tx, ty - s.ty]
    Object.assign(s, { sx, sy, tx, ty })
    if (!enabled || !motionOn() || (dsx === 0 && dsy === 0 && dtx === 0 && dty === 0)) return
    s.ax = clampSway(s.ax - dsx * NEAR_PULL - dtx * FAR_PULL)
    s.ay = clampSway(s.ay - dsy * NEAR_PULL - dty * FAR_PULL)
    s.bx = clampSway(s.bx - dtx * NEAR_PULL - dsx * FAR_PULL)
    s.by = clampSway(s.by - dty * NEAR_PULL - dsy * FAR_PULL)
    run.current()
  }, [sx, sy, tx, ty, enabled])

  useEffect(() => {
    if (!pluck || !enabled || !motionOn()) return
    const s = st.current
    s.ay = -PLUCK
    s.by = PLUCK * 0.7
    run.current()
  }, [pluck, enabled])

  // Uma mensagem passando: o cabo cede um pouco, sem o tranco de quando é ligado
  useEffect(() => {
    if (!nudge || !enabled || !motionOn()) return
    const s = st.current
    s.ay = clampSway(s.ay + MESSAGE_NUDGE)
    s.by = clampSway(s.by + MESSAGE_NUDGE * 0.5)
    run.current()
  }, [nudge, enabled])

  useEffect(() => {
    const s = st.current
    return () => {
      cancelAnimationFrame(s.raf)
      // No modo estrito o efeito roda de novo: sem isso o balanço não voltaria a andar
      s.raf = 0
    }
  }, [])
  return enabled ? offset : STILL
}

// Linha enquanto se arrasta uma ligação nova: um cabo que acompanha o mouse, balançando
export function RopeConnectionLine({ fromX, fromY, toX, toY, fromPosition, toPosition }: ConnectionLineComponentProps<AppNode>): React.JSX.Element {
  const sway = useRopeSway(fromX, fromY, toX, toY, true, false)
  const [path] = ropePath(fromX, fromY, fromPosition, toX, toY, toPosition, sway)
  return (
    <g className="neon-edge neon-edge--preview">
      <path className="neon-edge__line" d={path} fill="none" />
    </g>
  )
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
  const { t, locale } = useT()
  const meaning = (data ?? {}) as EdgeData
  const rail = meaning.shape === 'trilho'
  const [plucked] = useState(() => takeJustLinked(id))
  const pulse = useWorkspace((s) => s.pulses[id])
  const sway = useRopeSway(sourceX, sourceY, targetX, targetY, !rail, plucked, pulse?.at)
  const [path, labelX, labelY] = rail
    ? railPath(sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition)
    : ropePath(sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, sway)
  const commands = meaning.kind === 'comanda'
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
  const badge = [commands && t('canvas.edge.commands'), meaning.readOnly && t('canvas.edge.readOnlyBadge'), meaning.label].filter(Boolean).join(' · ')
  const gradientId = `edge-gradient-${id}`
  const reverse = pulse !== undefined && pulse.from !== source
  const parcel = pulse?.text ? (pulse.text.length > PARCEL_CHARS ? `${pulse.text.slice(0, PARCEL_CHARS - 1).trimEnd()}…` : pulse.text) : ''
  const parcelWidth = parcel.length * PARCEL_CHAR_WIDTH + 18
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
    <g className={`neon-edge${selected ? ' is-selected' : ''}${pulse || flowing ? ' is-active' : ''}${plucked ? ' is-new' : ''}`}>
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
            ? `${new Date(last.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })} · ${last.fromTitle} → ${last.toTitle}${flowing ? t('canvas.edge.working') : ''}\n${last.summary.slice(0, 280)}`
            : t('canvas.edge.noMessages')}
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
          {/* Etiqueta com o começo da mensagem, no mesmo tamanho em qualquer zoom */}
          {parcel && (
            <g className="neon-edge__parcel" opacity={0}>
              {motion(0)}
              <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.14;0.8;1" dur="0.9s" fill="freeze" />
              <g style={{ transform: 'scale(min(calc(1 / var(--canvas-zoom)), 1.6))' }}>
                <rect x={-parcelWidth / 2} y={-30} width={parcelWidth} height={20} rx={10} />
                <text y={-16} textAnchor="middle">
                  {parcel}
                </text>
              </g>
            </g>
          )}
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
  const { t } = useT()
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
      <button className={`edge-badge__pill${badge ? '' : ' edge-badge__pill--empty'}`} title={t('canvas.edge.typeTitle')} onClick={() => setOpen((o) => !o)}>
        {badge || t('canvas.edge.typePlaceholder')}
      </button>
      {open && (
        <div className="menu edge-badge__menu">
          {betweenAgents ? (
            <>
              <button className={`menu__item${meaning.kind !== 'comanda' ? ' is-active' : ''}`} onClick={() => choose({ kind: 'conversa' })}>
                <span>{t('canvas.edge.conversation')}</span>
                <span className="menu__hint">{t('canvas.edge.conversationHint')}</span>
              </button>
              <button className={`menu__item${meaning.kind === 'comanda' ? ' is-active' : ''}`} onClick={() => choose({ kind: 'comanda' })}>
                <span>{t('canvas.edge.commandsOver', { a: sourceTitle, b: targetTitle })}</span>
                <span className="menu__hint">{t('canvas.edge.onlyReplies', { name: targetTitle })}</span>
              </button>
              <button className="menu__item" onClick={() => choose({ kind: 'comanda' }, true)}>
                <span>{t('canvas.edge.commandsOver', { a: targetTitle, b: sourceTitle })}</span>
                <span className="menu__hint">{t('canvas.edge.onlyReplies', { name: sourceTitle })}</span>
              </button>
            </>
          ) : (
            <>
              <button className={`menu__item${!meaning.readOnly ? ' is-active' : ''}`} onClick={() => choose({ readOnly: false })}>
                <span>{t('canvas.edge.readWrite')}</span>
              </button>
              <button className={`menu__item${meaning.readOnly ? ' is-active' : ''}`} onClick={() => choose({ readOnly: true })}>
                <span>{t('canvas.edge.readOnly')}</span>
                <span className="menu__hint">{t('canvas.edge.readOnlyHint')}</span>
              </button>
            </>
          )}
          <div className="menu__divider" />
          <button className="menu__item" onClick={() => choose({ shape: meaning.shape === 'trilho' ? 'cabo' : 'trilho' })}>
            <span>{t(meaning.shape === 'trilho' ? 'canvas.edge.drawCable' : 'canvas.edge.drawRail')}</span>
            <span className="menu__hint">{t(meaning.shape === 'trilho' ? 'canvas.edge.cableHint' : 'canvas.edge.railHint')}</span>
          </button>
          {labeling ? (
            <input
              className="input edge-badge__input"
              autoFocus
              placeholder={t('canvas.edge.labelPlaceholder')}
              defaultValue={meaning.label ?? ''}
              onKeyDown={(e) => {
                if (e.key === 'Enter') choose({ label: e.currentTarget.value.trim() || undefined })
                if (e.key === 'Escape') setLabeling(false)
              }}
            />
          ) : (
            <button className="menu__item" onClick={() => setLabeling(true)}>
              {t(meaning.label ? 'canvas.edge.changeLabel' : 'canvas.edge.writeLabel')}
            </button>
          )}
          <button className="menu__item menu__item--danger" onClick={() => onEdgesChange([{ type: 'remove', id }])}>
            {t('canvas.edge.remove')}
          </button>
        </div>
      )}
    </div>
  )
}
