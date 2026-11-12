import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { AttentionItem } from '@shared/ipc'
import { switchWorkspace } from '../store/persistence'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { Icon } from './Icon'

const LABELS: Record<AttentionItem['kind'], string> = {
  permission: 'Permissão',
  waiting: 'Aguarda resposta',
  returned: 'Tarefa devolvida',
  uncertain: 'Envio incerto',
  review: 'Revisão de entrega'
}

function age(since: number): string {
  if (!since) return ''
  const minutes = Math.floor(Math.max(0, Date.now() - since) / 60_000)
  return minutes === 0 ? 'agora' : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`
}

export function AttentionCenter(): React.JSX.Element {
  const workspaces = useWorkspace((s) => s.workspaces)
  const current = useWorkspace((s) => s.workspaceId)
  const currentName = useWorkspace((s) => s.name)
  const activity = useWorkspace((s) => s.activity)
  const statusSince = useWorkspace((s) => s.statusSince)
  const local = useWorkspace(useShallow((s) => s.nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal' && Boolean(s.attention[n.id]))))
  const [items, setItems] = useState<AttentionItem[]>([])
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLElement>(null)

  useEffect(() => {
    let mounted = true
    let received = false
    const off = window.spacepart.app.onAttentionChanged((next) => {
      received = true
      setItems(next)
    })
    const openPanel = window.spacepart.app.onAttentionOpen(() => setOpen(true))
    void window.spacepart.app.attentionList().then((initial) => {
      if (mounted && !received) setItems(initial)
    })
    return () => {
      mounted = false
      off()
      openPanel()
    }
  }, [])

  useEffect(() => {
    if (!open) return
    listRef.current?.focus()
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const navigate = async (target: Pick<AttentionItem, 'workspaceId' | 'nodeId' | 'taskId'>): Promise<void> => {
    setOpen(false)
    await switchWorkspace(target.workspaceId)
    if (useWorkspace.getState().workspaceId !== target.workspaceId) return
    useWorkspace.setState({ attentionTarget: { ...target } })
  }
  const completed = local.filter((agent) => !items.some((item) => item.workspaceId === current && item.nodeId === agent.id))
  const hasNotice = items.length > 0 || completed.length > 0

  return (
    <div className="attention-center" ref={ref} onKeyDown={(e) => {
      if (e.key !== 'Escape' || !open) return
      e.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    }}>
      <button ref={trigger} className={`attention-center__button${hasNotice ? '' : ' attention-center__button--quiet'}`}
        title="Central de atenção de todos os workspaces" aria-expanded={open} aria-controls={open ? 'attention-list' : undefined} onClick={() => setOpen((value) => !value)}>
        <Icon name="bell" size={13} />
        {items.length === 1 ? '1 pendência' : items.length > 1 ? `${items.length} pendências`
          : completed.length === 1 ? '1 aviso' : completed.length > 1 ? `${completed.length} avisos` : 'Atenção'}
      </button>
      {open && (
        <section className="attention-center__list" id="attention-list" ref={listRef} tabIndex={-1} aria-label="Central de atenção">
          <h2 className="attention-center__heading">Central de atenção</h2>
          {items.length === 0 && <p className="attention-center__empty">Nenhuma pendência nos workspaces.</p>}
          {items.map((item) => {
            const name = item.workspaceId === current ? currentName : workspaces.find((ws) => ws.id === item.workspaceId)?.name ?? item.workspaceId
            return (
              <button key={item.id} className="attention-center__item" onClick={() => void navigate(item)}>
                <Icon name={item.kind === 'permission' ? 'shield' : item.taskId ? 'board' : 'bell'} size={15} />
                <span className="attention-center__text">
                  <span className="attention-center__workspace">{name} · {LABELS[item.kind]}</span>
                  <span className="attention-center__name">{item.title}</span>
                  <span className="attention-center__detail" title={item.detail}>{item.detail}</span>
                  <span className="attention-center__action">{item.taskId ? 'Abrir tarefa' : 'Abrir agente'}</span>
                </span>
                <span className="attention-center__since">{age(item.since)}</span>
              </button>
            )
          })}
          {completed.map((agent) => (
            <button key={agent.id} className="attention-center__item" onClick={() => {
              useWorkspace.getState().clearAttention(agent.id)
              void navigate({ workspaceId: current, nodeId: agent.id })
            }}>
              <Icon name="bell" size={15} />
              <span className="attention-center__text">
                <span className="attention-center__name">{agent.data.title}</span>
                <span className="attention-center__detail">
                  {activity.find((event) => event.from === agent.id || event.to === agent.id)?.summary ?? 'Atividade recente neste workspace'}
                </span>
              </span>
              <span className="attention-center__since">{age(statusSince[agent.id])}</span>
            </button>
          ))}
          {local.length > 1 && (
            <button className="attention-center__item attention-center__all" onClick={() => {
              setOpen(false)
              useWorkspace.getState().openMesa(local.map((agent) => agent.id), { title: 'Esperando você' })
            }}>
              <Icon name="mesa" size={15} />
              <span className="attention-center__name">Abrir os agentes deste workspace na Mesa</span>
            </button>
          )}
        </section>
      )}
    </div>
  )
}
