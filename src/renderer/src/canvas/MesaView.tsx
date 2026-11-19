import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { planTasks, taskExecution } from '@shared/execution-plan'
import { AGENT_LABELS, type BoardNodeData, type NoteNodeData } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon, type IconName } from '../components/Icon'
import { MOTION, flipFrom, motionOn } from '../motion'
import { useWorkspace, type AppNode, type MesaLayout, type TerminalFlowNode } from '../store/workspace'
import { ChatView, renderMarkdown } from '../terminal/ChatView'
import { TerminalView } from '../terminal/TerminalView'
import { focusNode, nodesInsideGroup } from './actions'
import { ExecutionMesaPanel } from './ExecutionMesaPanel'
import { ModelChip } from './ModelChip'
import { RoleChip } from './RoleChip'
import { useT } from '../i18n'
import { t as tGlobal, type Key } from '@shared/i18n'

// Modo Mesa: os agentes de um grupo (ou os escolhidos) lado a lado, preenchendo a janela em
// tamanho real. O canvas encolhe tudo com o zoom; aqui a letra do terminal é sempre a das
// Configurações. Os painéis se arrumam sozinhos (ou num dos arranjos prontos), as divisórias
// arrastam, arrastar o cabeçalho troca dois de lugar e o duplo clique abre um sozinho.
// Enquanto a mesa está aberta, os nós no canvas mostram só um aviso (como no modo foco).

// Largura mínima confortável de um painel (OpenCode e Freebuff precisam de ~80 colunas)
const PANE_MIN_WIDTH = 560
// Menor tamanho de um painel ao arrastar uma divisória
const PANE_MIN_PX = 180
// Espaço entre os painéis
const GAP = 8

type Dir = 'rows' | 'cols'
interface Arrangement {
  // rows: linhas empilhadas, painéis lado a lado em cada linha; cols: o contrário
  dir: Dir
  lines: number[]
}
interface Sizes {
  key: string
  outer: number[]
  inner: number[][]
}
interface Rect {
  x: number
  y: number
  w: number
  h: number
}

const LAYOUTS: { id: MesaLayout; label: Key; icon: IconName }[] = [
  { id: 'auto', label: 'execution.mesa.layout.auto', icon: 'layout-auto' },
  { id: 'colunas', label: 'execution.mesa.layout.columns', icon: 'layout-colunas' },
  { id: 'linhas', label: 'execution.mesa.layout.rows', icon: 'layout-linhas' },
  { id: 'destaque', label: 'execution.mesa.layout.spotlight', icon: 'layout-destaque' }
]

function arrange(n: number, layout: MesaLayout, width: number): Arrangement {
  if (n <= 1) return { dir: 'rows', lines: [1] }
  if (layout === 'colunas') return { dir: 'rows', lines: [n] }
  if (layout === 'linhas') return { dir: 'rows', lines: Array(n).fill(1) }
  if (layout === 'destaque') return { dir: 'cols', lines: [1, n - 1] }
  // Automático: o máximo de colunas que mantém cada painel confortável, em linhas equilibradas
  const fit = Math.max(1, Math.min(n, Math.floor(width / PANE_MIN_WIDTH)))
  const rows = Math.ceil(n / fit)
  const cols = Math.ceil(n / rows)
  const lines: number[] = []
  let left = n
  for (let r = 0; r < rows; r++) {
    const count = Math.min(cols, left - (rows - r - 1))
    lines.push(Math.max(1, Math.min(count, left)))
    left -= lines[r]
  }
  return { dir: 'rows', lines }
}

const arrangementKey = (a: Arrangement): string => `${a.dir}:${a.lines.join(',')}`
const even = (n: number): number[] => Array(n).fill(1 / n)
const evenSizes = (a: Arrangement): Sizes => ({ key: arrangementKey(a), outer: even(a.lines.length), inner: a.lines.map(even) })

// Retângulo (em frações da mesa) de cada painel, na ordem
function paneRects(a: Arrangement, sizes: Sizes): Rect[] {
  const rects: Rect[] = []
  let outerPos = 0
  a.lines.forEach((count, li) => {
    const outerSize = sizes.outer[li]
    let innerPos = 0
    for (let i = 0; i < count; i++) {
      const innerSize = sizes.inner[li][i]
      rects.push(a.dir === 'rows' ? { x: innerPos, y: outerPos, w: innerSize, h: outerSize } : { x: outerPos, y: innerPos, w: outerSize, h: innerSize })
      innerPos += innerSize
    }
    outerPos += outerSize
  })
  return rects
}

// Posição na tela de um retângulo em frações, com o espaço entre os painéis
const rectStyle = (r: Rect): React.CSSProperties => ({
  left: `calc(${r.x * 100}% + ${GAP / 2}px)`,
  top: `calc(${r.y * 100}% + ${GAP / 2}px)`,
  width: `calc(${r.w * 100}% - ${GAP}px)`,
  height: `calc(${r.h * 100}% - ${GAP}px)`
})

// Arranjo, ordem e tamanhos ficam guardados por workspace e grupo
const storageKey = (workspaceId: string, groupId?: string): string => `spacepart.mesa.${workspaceId}.${groupId ?? 'livre'}`
interface Saved {
  layout?: MesaLayout
  order?: string[]
  sizes?: Sizes
}
export function readMesaSaved(workspaceId: string, groupId?: string): Saved {
  try {
    return JSON.parse(localStorage.getItem(storageKey(workspaceId, groupId)) ?? '{}') as Saved
  } catch {
    return {}
  }
}
function writeMesaSaved(workspaceId: string, groupId: string | undefined, saved: Saved): void {
  try {
    localStorage.setItem(storageKey(workspaceId, groupId), JSON.stringify(saved))
  } catch {
    // sem armazenamento: a mesa só não lembra o arranjo
  }
}

// Onde o nó está no canvas (para a mesa nascer dali e voltar para lá)
function canvasRect(id: string): DOMRect | null {
  const { nodes } = useWorkspace.getState()
  const band = nodes.find((n) => n.type === 'band' && n.data.members.includes(id))
  const el = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${band?.id ?? id}"]`)
  const rect = el?.getBoundingClientRect()
  if (!rect || !rect.width) return null
  // Fora da tela não vale a viagem: o painel só aparece no lugar
  if (rect.right < 0 || rect.bottom < 0 || rect.left > innerWidth || rect.top > innerHeight) return null
  return rect
}

// Agentes de um grupo (com os membros das bandas que estão nele), na ordem de leitura do mapa
function agentsOf(nodes: AppNode[], inside: AppNode[]): string[] {
  const byRow = (a: AppNode, b: AppNode): number => Math.round(a.position.y / 120) - Math.round(b.position.y / 120) || a.position.x - b.position.x
  return [...inside].sort(byRow).flatMap((n) => {
    if (n.type === 'terminal' && !n.hidden) return [n.id]
    if (n.type === 'band') return n.data.members.filter((m) => nodes.some((t) => t.id === m && t.type === 'terminal'))
    return []
  })
}

// Abre a mesa com a ordem e o arranjo de quando ela foi usada da última vez
function openWithSaved(ids: string[], groupId: string | undefined, title: string): void {
  const ws = useWorkspace.getState()
  const saved = readMesaSaved(ws.workspaceId, groupId)
  const rank = (id: string): number => {
    const i = saved.order?.indexOf(id) ?? -1
    return i < 0 ? Number.MAX_SAFE_INTEGER : i
  }
  const ordered = saved.order ? [...ids].sort((a, b) => rank(a) - rank(b)) : ids
  ws.openMesa(ordered, { groupId, title, layout: saved.layout })
}

export function openMesaForGroup(groupId: string): void {
  const { nodes } = useWorkspace.getState()
  const group = nodes.find((n) => n.id === groupId)
  if (!group || group.type !== 'frame') return
  const ids = agentsOf(nodes, nodesInsideGroup(group, nodes))
  if (ids.length) openWithSaved(ids, groupId, group.data.title)
}

// Mesa "do momento": os terminais selecionados; senão o grupo do terminal atual ou selecionado;
// senão todos os agentes do workspace
export function openMesaSmart(currentId?: string): void {
  const { nodes, name } = useWorkspace.getState()
  const selected = nodes.filter((n) => n.selected && (n.type === 'terminal' || n.type === 'band'))
  if (selected.length > 1) return openWithSaved(agentsOf(nodes, selected), undefined, tGlobal('execution.mesa.selection'))
  const selectedGroup = nodes.find((n) => n.selected && n.type === 'frame')
  if (selectedGroup) return openMesaForGroup(selectedGroup.id)
  const anchor = nodes.find((n) => n.id === (currentId ?? selected[0]?.id))
  if (anchor) {
    const group = nodes.find((g) => g.type === 'frame' && nodesInsideGroup(g, nodes).some((n) => n.id === anchor.id))
    if (group) return openMesaForGroup(group.id)
  }
  const all = agentsOf(nodes, nodes)
  if (all.length) openWithSaved(all, undefined, name || tGlobal('execution.mesa.allAgents'))
}

// Põe o cursor no terminal de um painel da mesa
export function focusMesaPane(id: string): void {
  document.querySelector<HTMLTextAreaElement>(`.mesa [data-pane-id="${id}"] .xterm-helper-textarea`)?.focus()
}

// Fecha a mesa com a animação de volta (os atalhos e a paleta usam esta)
let animatedClose: (() => void) | null = null
export function closeMesa(): void {
  if (animatedClose) animatedClose()
  else useWorkspace.getState().closeMesa()
}

export function openTaskMesa(boardId: string, taskId: number): void {
  const ws = useWorkspace.getState()
  const node = ws.nodes.find((item) => item.id === boardId)
  if (node?.type !== 'board') return
  const task = node.data.tasks.find((item) => item.id === taskId)
  if (!task) return
  const execution = taskExecution(node.data, task)
  const related = execution ? planTasks(node.data, execution.id) : []
  const agents = new Set([execution?.plannerId, ...[task, ...related].flatMap((item) =>
    [item.assignee, item.attempt?.holder, item.lastHolder, node.data.stages.find((stage) => stage.id === item.stage)?.owner]
  )].filter((id): id is string => Boolean(id)))
  for (let size = -1; size !== agents.size;) {
    size = agents.size
    for (const item of ws.nodes) {
      if (item.type === 'terminal' && item.data.delegatedBy && agents.has(item.data.delegatedBy)) agents.add(item.id)
    }
  }
  ws.openMesa([...agents], { title: task.title, execution: { boardId, taskId } })
}

export function MesaView(): React.JSX.Element | null {
  const mesa = useWorkspace((s) => s.mesa)
  if (!mesa) return null
  // Mesa nova (outro grupo) começa do zero; trocar arranjo ou ordem não remonta nada
  return <MesaBoard key={mesa.execution ? mesa.execution.boardId + ':' + mesa.execution.taskId : mesa.groupId ?? 'livre'} />
}

function MesaBoard(): React.JSX.Element {
  const { t, tn } = useT()
  const rf = useReactFlow<AppNode>()
  const mesa = useWorkspace((s) => s.mesa)!
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const states = useWorkspace(useShallow((s) => mesa.ids.map((id) => (s.attention[id] ? 'attention' : s.status[id] === 'working' ? 'working' : 'idle'))))
  const { setMesa } = useWorkspace.getState()
  const boardRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(() => innerWidth)
  const [dragging, setDragging] = useState(false)
  const [swapTarget, setSwapTarget] = useState<string | null>(null)
  const [closing, setClosing] = useState(false)
  const [sideOpen, setSideOpen] = useState(Boolean(mesa.execution))

  const arrangement = useMemo(() => arrange(mesa.ids.length, mesa.layout, width), [mesa.ids.length, mesa.layout, width])
  const [sizes, setSizes] = useState<Sizes>(() => {
    const saved = readMesaSaved(workspaceId, mesa.groupId).sizes
    return saved?.key === arrangementKey(arrangement) ? saved : evenSizes(arrangement)
  })
  // Arranjo mudou (outro número de agentes ou outro arranjo): tamanhos iguais de novo
  const current = useMemo(() => (sizes.key === arrangementKey(arrangement) ? sizes : evenSizes(arrangement)), [sizes, arrangement])
  const rects = paneRects(arrangement, current)

  // Lembra o arranjo, a ordem e os tamanhos deste grupo
  useEffect(() => {
    writeMesaSaved(workspaceId, mesa.groupId, { layout: mesa.layout, order: mesa.ids, sizes: current })
  }, [workspaceId, mesa.groupId, mesa.layout, mesa.ids, current])

  useLayoutEffect(() => {
    const el = boardRef.current
    if (!el) return
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Chegada: cada painel sai do lugar do nó no canvas e vai para a grade
  useLayoutEffect(() => {
    const board = boardRef.current
    if (!board) return
    mesa.ids.forEach((id, i) => {
      const pane = board.querySelector<HTMLElement>(`[data-pane-id="${id}"]`)
      const from = canvasRect(id)
      if (!pane) return
      if (from) flipFrom(pane, from, { delay: i * 28 })
      else if (motionOn())
        pane.animate([{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 1, transform: 'none' }], {
          duration: MOTION.base,
          delay: i * 28,
          easing: MOTION.out,
          fill: 'backwards'
        })
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Com a mesa cobrindo tudo, o mapa por baixo para de ser desenhado (os agentes de fora da
  // mesa continuam rodando); volta a aparecer antes da animação de saída
  useEffect(() => {
    const space = boardRef.current?.closest('.space')
    const timer = setTimeout(() => space?.classList.add('is-covered'), MOTION.slow + 120)
    return () => {
      clearTimeout(timer)
      space?.classList.remove('is-covered')
    }
  }, [])

  // Saída: os painéis voltam para os nós e a mesa some; só então o canvas assume os terminais
  const close = useCallback(() => {
    if (closing) return
    boardRef.current?.closest('.space')?.classList.remove('is-covered')
    const board = boardRef.current
    if (!board || !motionOn()) return useWorkspace.getState().closeMesa()
    setClosing(true)
    const animations: Animation[] = []
    for (const id of useWorkspace.getState().mesa?.ids ?? []) {
      const pane = board.querySelector<HTMLElement>(`[data-pane-id="${id}"]`)
      const to = canvasRect(id)
      if (!pane) continue
      const from = pane.getBoundingClientRect()
      const keyframes: Keyframe[] = to
        ? [
            { transformOrigin: '0 0', transform: 'none', opacity: 1 },
            {
              transformOrigin: '0 0',
              transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`,
              opacity: 0.4
            }
          ]
        : [{ opacity: 1 }, { opacity: 0, transform: 'scale(0.96)' }]
      animations.push(pane.animate(keyframes, { duration: MOTION.base + 60, easing: MOTION.inOut, fill: 'forwards' }))
    }
    Promise.all(animations.map((a) => a.finished))
      .catch(() => undefined)
      .finally(() => useWorkspace.getState().closeMesa())
  }, [closing])

  useEffect(() => {
    animatedClose = close
    return () => {
      if (animatedClose === close) animatedClose = null
    }
  }, [close])

  // Divisória: muda o tamanho dos dois vizinhos, em frações da mesa
  const startResize = (e: React.PointerEvent, line: number | null, index: number): void => {
    const board = boardRef.current
    if (!board) return
    e.preventDefault()
    const box = board.getBoundingClientRect()
    // A divisória de fora corre no eixo das linhas; as de dentro, no outro
    const alongY = (line === null) === (arrangement.dir === 'rows')
    const total = alongY ? box.height : box.width
    const start = alongY ? e.clientY : e.clientX
    const base = line === null ? [...current.outer] : [...current.inner[line]]
    const min = Math.min(0.45, PANE_MIN_PX / total)
    setDragging(true)
    const move = (ev: PointerEvent): void => {
      const delta = ((alongY ? ev.clientY : ev.clientX) - start) / total
      const pair = base[index] + base[index + 1]
      const a = Math.max(min, Math.min(pair - min, base[index] + delta))
      const next = [...base]
      next[index] = a
      next[index + 1] = pair - a
      setSizes(
        line === null
          ? { ...current, outer: next }
          : { ...current, inner: current.inner.map((sizesOfLine, li) => (li === line ? next : sizesOfLine)) }
      )
    }
    const up = (): void => {
      setDragging(false)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  // Divisórias entre as linhas e entre os painéis de cada linha
  const gutters: React.JSX.Element[] = []
  if (!mesa.max) {
    let outerPos = 0
    arrangement.lines.forEach((count, li) => {
      const outerSize = current.outer[li]
      if (li > 0) {
        const style: React.CSSProperties =
          arrangement.dir === 'rows' ? { top: `${outerPos * 100}%`, left: 0, right: 0 } : { left: `${outerPos * 100}%`, top: 0, bottom: 0 }
        gutters.push(
          <div
            key={`o${li}`}
            className={`mesa__gutter mesa__gutter--${arrangement.dir === 'rows' ? 'h' : 'v'}`}
            style={style}
            onPointerDown={(e) => startResize(e, null, li - 1)}
          />
        )
      }
      let innerPos = 0
      for (let i = 0; i < count; i++) {
        if (i > 0) {
          const style: React.CSSProperties =
            arrangement.dir === 'rows'
              ? { left: `${innerPos * 100}%`, top: `${outerPos * 100}%`, height: `${outerSize * 100}%` }
              : { top: `${innerPos * 100}%`, left: `${outerPos * 100}%`, width: `${outerSize * 100}%` }
          gutters.push(
            <div
              key={`i${li}-${i}`}
              className={`mesa__gutter mesa__gutter--${arrangement.dir === 'rows' ? 'v' : 'h'}`}
              style={style}
              onPointerDown={(e) => startResize(e, li, i - 1)}
            />
          )
        }
        innerPos += current.inner[li][i]
      }
      outerPos += outerSize
    })
  }

  const swap = (a: string, b: string): void => {
    if (a === b) return
    const ids = [...mesa.ids]
    const i = ids.indexOf(a)
    const j = ids.indexOf(b)
    if (i < 0 || j < 0) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    setMesa({ ids })
  }

  const working = states.filter((s) => s === 'working').length
  const waiting = states.filter((s) => s === 'attention').length

  return (
    <section className={`mesa${closing ? ' is-closing' : ''}${sideOpen ? ' has-side' : ''}${mesa.ids.length ? '' : ' mesa--evidence-only'}`} aria-label={t('execution.mesa.aria', { title: mesa.title })}>
      <header className="mesa__bar">
        <Icon name="mesa" size={16} className="mesa__bar-icon" />
        <span className="mesa__title">{mesa.title}</span>
        <span className="mesa__summary">
          {tn('common.agentCount', mesa.ids.length)}
          {working > 0 && <span className="mesa__working">{t('execution.band.working', { n: working })}</span>}
          {waiting > 0 && <span className="mesa__waiting">{t('execution.band.waiting', { n: waiting })}</span>}
        </span>
        <span className="node-spacer" />
        <div className="mesa__layouts" role="group" aria-label={t('execution.mesa.layouts')}>
          {LAYOUTS.map((l) => (
            <button
              key={l.id}
              className={`mesa__layout${mesa.layout === l.id ? ' is-active' : ''}`}
              title={t(l.label)}
              aria-pressed={mesa.layout === l.id}
              onClick={() => setMesa({ layout: l.id, max: null })}
            >
              <Icon name={l.icon} size={15} />
            </button>
          ))}
        </div>
        {(mesa.groupId || mesa.execution) && (
          <button
            className={`icon-button${sideOpen ? ' is-open' : ''}`}
            title={mesa.execution ? t('execution.mesa.runTracking') : t('execution.mesa.groupSide')}
            aria-expanded={sideOpen}
            onClick={() => setSideOpen((o) => !o)}
          >
            <Icon name="sidebar" size={15} />
          </button>
        )}
        <button className="button mesa__back" title={t('execution.mesa.backToMap')} onClick={close}>
          <Icon name="map" size={15} /> {t('execution.mesa.map')}
        </button>
      </header>
      <div className="mesa__body">
        <div className={`mesa__board${dragging ? ' is-resizing' : ''}`} ref={boardRef}>
          {mesa.ids.map((id, i) => (
            <MesaPane
              key={id}
              id={id}
              style={mesa.max ? (mesa.max === id ? rectStyle({ x: 0, y: 0, w: 1, h: 1 }) : rectStyle(rects[i])) : rectStyle(rects[i])}
              hidden={Boolean(mesa.max && mesa.max !== id)}
              maxed={mesa.max === id}
              swapTarget={swapTarget === id}
              onToggleMax={() => setMesa({ max: mesa.max === id ? null : id })}
              onShowOnCanvas={() => {
                close()
                setTimeout(() => focusNode(rf, id), MOTION.base + 80)
              }}
              onRemove={() => {
                const ids = mesa.ids.filter((m) => m !== id)
                if (ids.length || mesa.execution) setMesa({ ids, max: mesa.max === id ? null : mesa.max })
                else close()
              }}
              onDragOverPane={(over) => setSwapTarget((target) => (over ? id : target === id ? null : target))}
              onDropPane={(from) => {
                setSwapTarget(null)
                swap(from, id)
              }}
            />
          ))}
          {gutters}
        </div>
        {sideOpen && mesa.execution && <ExecutionMesaPanel location={mesa.execution} ids={mesa.ids} onClose={() => setSideOpen(false)} />}
        {sideOpen && mesa.groupId && !mesa.execution && <MesaSide groupId={mesa.groupId} onClose={() => setSideOpen(false)} />}
      </div>
    </section>
  )
}

const PANE_MIME = 'application/x-spacepart-pane'

function MesaPane({
  id,
  style,
  hidden,
  maxed,
  swapTarget,
  onToggleMax,
  onShowOnCanvas,
  onRemove,
  onDragOverPane,
  onDropPane
}: {
  id: string
  style: React.CSSProperties
  hidden: boolean
  maxed: boolean
  swapTarget: boolean
  onToggleMax(): void
  onShowOnCanvas(): void
  onRemove(): void
  onDragOverPane(over: boolean): void
  onDropPane(from: string): void
}): React.JSX.Element | null {
  const { t } = useT()
  const node = useWorkspace((s) => s.nodes.find((n): n is TerminalFlowNode => n.id === id && n.type === 'terminal'))
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const status = useWorkspace((s) => s.status[id])
  const attention = useWorkspace((s) => s.attention[id] === true)
  const fontSize = useWorkspace((s) => s.prefs.terminalFontSize)
  const fontFamily = useWorkspace((s) => s.prefs.terminalFont)
  const hasDraft = useWorkspace((s) => Boolean(s.drafts[id]))
  const { setTerminalRole, setTerminalModel, openComposer, clearAttention, renameNode } = useWorkspace.getState()
  const [generation, setGeneration] = useState(0)
  const [exited, setExited] = useState(false)
  const epoch = useWorkspace((s) => s.terminalEpochs[id])
  useEffect(() => setExited(false), [epoch])
  const [chat, setChat] = useState(false)
  const [spawned, setSpawned] = useState(() => ({ roleId: node?.data.roleId, model: node?.data.model }))
  const [renaming, setRenaming] = useState(false)
  if (!node) return null

  const { data } = node
  const isLocal = !data.host || data.host.type === 'local'
  const canChat = data.kind === 'claude' && isLocal
  const chatting = canChat && chat
  const state = exited ? 'off' : status === 'working' ? 'working' : attention ? 'attention' : 'idle'
  const stateLabel = t(({ off: 'execution.mesa.state.off', attention: 'execution.mesa.state.attention', working: 'execution.mesa.state.working', idle: 'execution.mesa.state.idle' } as const)[state])

  const restart = (): void => {
    window.spacepart.pty.kill(id)
    setExited(false)
    setSpawned({ roleId: data.roleId, model: data.model })
    setGeneration((g) => g + 1)
  }

  return (
    <div
      className={`mesa-pane mesa-pane--${state}${maxed ? ' is-max' : ''}${swapTarget ? ' is-swap-target' : ''}`}
      data-pane-id={id}
      style={{ ...style, '--agent-color': AGENT_STYLE[data.kind].color, visibility: hidden ? 'hidden' : undefined } as React.CSSProperties}
      onMouseDown={() => clearAttention(id)}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(PANE_MIME)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        onDragOverPane(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) onDragOverPane(false)
      }}
      onDrop={(e) => {
        const from = e.dataTransfer.getData(PANE_MIME)
        if (!from) return
        e.preventDefault()
        e.stopPropagation()
        onDropPane(from)
      }}
    >
      <header
        className="mesa-pane__header"
        draggable={!renaming}
        onDragStart={(e) => {
          e.dataTransfer.setData(PANE_MIME, id)
          e.dataTransfer.effectAllowed = 'move'
        }}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('button, input')) return
          onToggleMax()
        }}
        title={t('execution.mesa.dragHint')}
      >
        <Icon name="grip" size={14} className="mesa-pane__grip" />
        <span className={`status-dot status-dot--${state}`} title={stateLabel} />
        <AgentGlyph kind={data.kind} size={14} className="mesa-pane__glyph" />
        {renaming ? (
          <input
            className="mesa-pane__rename"
            autoFocus
            defaultValue={data.title}
            onBlur={(e) => {
              if (e.target.value.trim()) renameNode(id, e.target.value.trim())
              setRenaming(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setRenaming(false)
            }}
          />
        ) : (
          <span className="mesa-pane__title" onDoubleClick={() => setRenaming(true)} title={t('execution.mesa.renameHint')}>
            {data.title}
          </span>
        )}
        <span className={`mesa-pane__state mesa-pane__state--${state}`}>{stateLabel}</span>
        <span className="mesa-pane__meta">
          {data.kind === 'claude' && isLocal ? (
            <ModelChip model={data.model} onChange={(model) => setTerminalModel(id, model)} pendingRestart={!exited && spawned.model !== data.model} />
          ) : (
            <span className="mesa-pane__kind">{AGENT_LABELS[data.kind]}</span>
          )}
          {data.kind !== 'shell' && (
            <RoleChip roleId={data.roleId} onChange={(roleId) => setTerminalRole(id, roleId)} pendingRestart={!exited && spawned.roleId !== data.roleId} />
          )}
        </span>
        <span className="node-spacer" />
        {canChat && (
          <button className={`icon-button${chatting ? ' is-open' : ''}`} title={chatting ? t('execution.mesa.backToTerminal') : t('execution.mesa.viewAsChat')} onClick={() => setChat((c) => !c)}>
            <Icon name={chatting ? 'terminal' : 'chat'} size={15} />
          </button>
        )}
        <button
          className={`icon-button${hasDraft ? ' icon-button--marked' : ''}`}
          title={t('execution.band.composer')}
          onClick={() => openComposer(id)}
        >
          <Icon name="pencil" size={15} />
        </button>
        <button className="icon-button" title={t('execution.mesa.restart')} onClick={restart}>
          <Icon name="restart" size={15} />
        </button>
        <button className="icon-button" title={t('execution.mesa.showOnMap')} onClick={onShowOnCanvas}>
          <Icon name="target" size={15} />
        </button>
        <button className="icon-button" title={maxed ? t('execution.mesa.backToGrid') : t('execution.mesa.openAlone')} onClick={onToggleMax}>
          <Icon name={maxed ? 'shrink' : 'expand'} size={15} />
        </button>
        <button className="icon-button" title={t('execution.mesa.remove')} onClick={onRemove}>
          <Icon name="close" size={15} />
        </button>
      </header>
      <TerminalView
        key={generation}
        id={id}
        workspaceId={workspaceId}
        kind={data.kind}
        cwd={data.cwd}
        roleId={data.roleId}
        host={data.host}
        model={data.model}
        fontSize={fontSize}
        fontFamily={fontFamily}
        autoFocus={generation > 0}
        onExit={() => setExited(true)}
        onFocus={() => clearAttention(id)}
        hidden={chatting}
      />
      {chatting && <ChatView id={id} cwd={data.cwd} working={status === 'working'} />}
    </div>
  )
}

// Lado da mesa: as notas e os quadros de tarefas do grupo, para acompanhar sem voltar ao mapa
function MesaSide({ groupId, onClose }: { groupId: string; onClose(): void }): React.JSX.Element {
  const { t } = useT()
  const items = useWorkspace(
    useShallow((s) => {
      const group = s.nodes.find((n) => n.id === groupId)
      return group ? nodesInsideGroup(group, s.nodes).filter((n) => n.type === 'note' || n.type === 'board') : []
    })
  )
  return (
    <aside className="mesa-side">
      <header className="mesa-side__header">
        <span>{t('execution.mesa.notesAndBoards')}</span>
        <button className="icon-button" title={t('common.close')} onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </header>
      <div className="mesa-side__list">
        {items.length === 0 && <p className="mesa-side__empty">{t('execution.mesa.empty')}</p>}
        {items.map((n) =>
          n.type === 'note' ? <SideNote key={n.id} data={n.data as NoteNodeData} /> : <SideBoard key={n.id} data={n.data as BoardNodeData} />
        )}
      </div>
    </aside>
  )
}

function SideNote({ data }: { data: NoteNodeData }): React.JSX.Element {
  const { t } = useT()
  const html = useMemo(() => renderMarkdown(data.text || t('execution.mesa.emptyNote')), [data.text, t])
  return (
    <section className="mesa-side__card">
      <h3 className="mesa-side__title">
        <Icon name="note" size={14} /> {data.title}
      </h3>
      <div className="mesa-side__note chat-md" dangerouslySetInnerHTML={{ __html: html }} />
    </section>
  )
}

function SideBoard({ data }: { data: BoardNodeData }): React.JSX.Element {
  return (
    <section className="mesa-side__card">
      <h3 className="mesa-side__title">
        <Icon name="board" size={14} /> {data.title}
      </h3>
      {data.stages.map((stage) => {
        const tasks = data.tasks.filter((t) => t.stage === stage.id)
        return (
          <div key={stage.id} className="mesa-side__stage">
            <div className="mesa-side__stage-name">
              {stage.name} <span className="mesa-side__count">{tasks.length}</span>
            </div>
            {tasks.slice(-6).map((t) => (
              <div key={t.id} className="mesa-side__task">
                <span className="mesa-side__task-id">#{t.id}</span> {t.title}
              </div>
            ))}
          </div>
        )
      })}
    </section>
  )
}
