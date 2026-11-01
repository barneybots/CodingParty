import { useEffect, useMemo, useState } from 'react'
import type { SavedNode, WorkspaceFile } from '@shared/ipc'
import { Icon } from '../components/Icon'
import { MOTION, motionOn } from '../motion'
import { switchWorkspace } from '../store/persistence'
import { useWorkspace } from '../store/workspace'

// Andares em 3D: o workspace (o térreo) e as cópias dele em git worktrees (os andares) viram
// planos empilhados, cada um com o desenho do seu canvas. Passar o mouse levanta o andar;
// clicar entra nele (o plano vem para a frente e o workspace abre). Esc ou clique fora fecha.

interface Floor {
  id: string
  name: string
  branch?: string
  nodes: (Pick<SavedNode, 'id' | 'type' | 'position' | 'width' | 'height' | 'data'> & { measured?: { width?: number; height?: number } })[]
}

// Tamanho de cada plano (px) e a distância entre um andar e o de cima
const PLANE_W = 620
const PLANE_H = 380
const LEVEL = 120

export function FloorsOverview(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.floorsOverviewOpen)
  return open ? <Overview /> : null
}

function Overview(): React.JSX.Element {
  const workspaces = useWorkspace((s) => s.workspaces)
  const currentId = useWorkspace((s) => s.workspaceId)
  const currentName = useWorkspace((s) => s.name)
  const currentFloor = useWorkspace((s) => s.floor)
  const currentNodes = useWorkspace((s) => s.nodes)
  const [others, setOthers] = useState<Floor[] | null>(null)
  const [leaving, setLeaving] = useState<string | null>(null)
  const close = (): void => useWorkspace.getState().setFloorsOverviewOpen(false)

  // Família do workspace aberto: o térreo e os andares que saíram dele
  const baseId = currentFloor?.baseWorkspaceId ?? currentId
  useEffect(() => {
    let alive = true
    const ids = workspaces.filter((w) => w.id !== currentId && (w.floor || w.id === baseId)).map((w) => w.id)
    void Promise.all(ids.map(async (id) => [id, await window.spacepart.workspace.peek(id)] as const)).then((files) => {
      if (!alive) return
      setOthers(
        files
          .filter((entry): entry is readonly [string, WorkspaceFile] => Boolean(entry[1]))
          .filter(([id, f]) => id === baseId || f.floor?.baseWorkspaceId === baseId)
          .map(([id, f]) => ({ id, name: f.name, branch: f.floor?.branch, nodes: f.nodes }))
      )
    })
    return () => {
      alive = false
    }
  }, [workspaces, currentId, baseId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const floors = useMemo<Floor[]>(() => {
    const current: Floor = { id: currentId, name: currentName, branch: currentFloor?.branch, nodes: currentNodes }
    const all = [current, ...(others ?? [])]
    // Térreo embaixo, andares por ordem de nome
    return all.sort((a, b) => (a.id === baseId ? -1 : b.id === baseId ? 1 : a.name.localeCompare(b.name)))
  }, [others, currentId, currentName, currentFloor, currentNodes, baseId])

  const enter = (id: string): void => {
    if (id === currentId) return close()
    setLeaving(id)
    setTimeout(
      () => {
        void switchWorkspace(id)
        close()
      },
      motionOn() ? MOTION.slow + 80 : 0
    )
  }

  return (
    <div className="floors" role="dialog" aria-label="Andares" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <header className="floors__bar">
        <Icon name="layers" size={16} />
        <span className="floors__title">Andares</span>
        <span className="floors__hint">Cada andar é uma cópia do workspace numa branch própria (git worktree). Clique para entrar.</span>
        <span className="node-spacer" />
        <button className="button" onClick={() => useWorkspace.getState().setFloorDialogOpen(true)}>
          <span className="sidebar__floor-glyph">⎇</span> Novo andar
        </button>
        <button className="icon-button" aria-label="Fechar" onClick={close}>
          <Icon name="close" size={15} />
        </button>
      </header>
      <div className="floors__stage" onMouseDown={(e) => e.target === e.currentTarget && close()}>
        <div className="floors__stack" style={{ '--levels': floors.length } as React.CSSProperties}>
          {floors.map((f, i) => (
            <button
              key={f.id}
              className={`floor-plane${f.id === currentId ? ' is-current' : ''}${leaving === f.id ? ' is-entering' : ''}${leaving && leaving !== f.id ? ' is-fading' : ''}`}
              style={{ '--level': i, '--z': `${(i - (floors.length - 1) / 2) * LEVEL}px` } as React.CSSProperties}
              onClick={() => enter(f.id)}
            >
              <Miniature nodes={f.nodes} />
              <span className="floor-plane__label">
                <span className="floor-plane__name">{f.id === baseId ? 'Térreo' : f.branch ? `⎇ ${f.branch.replace(/^spacepart\//, '')}` : f.name}</span>
                <span className="floor-plane__meta">
                  {f.name} · {f.nodes.filter((n) => n.type === 'terminal').length} agentes
                  {f.id === currentId ? ' · aberto' : ''}
                </span>
              </span>
            </button>
          ))}
        </div>
        {others !== null && floors.length === 1 && (
          <p className="floors__empty">
            Nenhum andar ainda. Um andar copia este workspace numa branch nova, para tentar algo arriscado ou corrigir outra
            coisa sem mexer no que está aqui.
          </p>
        )}
      </div>
    </div>
  )
}

const MINI_COLOR: Record<string, string> = {
  terminal: 'var(--floor-terminal)',
  note: 'var(--note-accent)',
  board: 'var(--floor-board)',
  portal: 'var(--floor-board)',
  generator: 'var(--floor-board)',
  file: 'var(--floor-board)',
  band: 'var(--floor-terminal)'
}

// Desenho do canvas do andar: cada nó como um retângulo, na proporção do plano
function Miniature({ nodes }: { nodes: Floor['nodes'] }): React.JSX.Element {
  // Membros de bandas não aparecem soltos no canvas (a banda os mostra)
  const inBands = new Set(nodes.flatMap((n) => (n.type === 'band' ? ((n.data as { members?: string[] }).members ?? []) : [])))
  const shown = nodes.filter((n) => n.type !== 'shape' && !inBands.has(n.id))
  const boxes = shown.map((n) => ({
    ...n.position,
    width: n.width ?? n.measured?.width ?? 0,
    height: n.height ?? n.measured?.height ?? 0,
    type: n.type,
    color: (n.data as { color?: string }).color
  }))
  const valid = boxes.filter((b) => b.width > 0 && b.height > 0)
  if (!valid.length) return <svg className="floor-plane__map" viewBox={`0 0 ${PLANE_W} ${PLANE_H}`} />
  const minX = Math.min(...valid.map((b) => b.x))
  const minY = Math.min(...valid.map((b) => b.y))
  const maxX = Math.max(...valid.map((b) => b.x + b.width))
  const maxY = Math.max(...valid.map((b) => b.y + b.height))
  const pad = 28
  const scale = Math.min((PLANE_W - pad * 2) / (maxX - minX || 1), (PLANE_H - pad * 2) / (maxY - minY || 1))
  const ox = (PLANE_W - (maxX - minX) * scale) / 2
  const oy = (PLANE_H - (maxY - minY) * scale) / 2
  return (
    <svg className="floor-plane__map" viewBox={`0 0 ${PLANE_W} ${PLANE_H}`}>
      {valid.map((b, i) => {
        const x = ox + (b.x - minX) * scale
        const y = oy + (b.y - minY) * scale
        const w = b.width * scale
        const h = b.height * scale
        if (b.type === 'frame')
          return <rect key={i} x={x} y={y} width={w} height={h} rx={6} fill="none" stroke={b.color ?? 'var(--text-dim)'} strokeOpacity={0.6} strokeDasharray="5 4" />
        return (
          <g key={i}>
            <rect x={x} y={y} width={w} height={h} rx={4} fill="var(--floor-node)" stroke="var(--border-strong)" />
            <rect x={x} y={y} width={w} height={Math.min(8, h)} rx={3} fill={MINI_COLOR[b.type] ?? 'var(--text-dim)'} opacity={0.85} />
          </g>
        )
      })}
    </svg>
  )
}
