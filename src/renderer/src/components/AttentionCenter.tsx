import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { ATTENTION_GROUP, ATTENTION_GROUPS, attentionHasNotice, type AttentionGroup } from '@shared/attention'
import type { AttentionItem } from '@shared/ipc'
import { openExecution, switchWorkspace } from '../store/persistence'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { Icon } from './Icon'

const GROUPS = Object.entries(ATTENTION_GROUPS) as [AttentionGroup, string][]

function age(since: number): string {
  if (!since) return ''
  const minutes = Math.floor(Math.max(0, Date.now() - since) / 60_000)
  if (minutes < 1) return 'agora'
  if (minutes < 60) return `${minutes} min`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`
  return `${Math.floor(minutes / 1440)} d`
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
  const [group, setGroup] = useState<AttentionGroup | 'all'>('all')
  const [error, setError] = useState('')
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
    const openPanel = window.spacepart.app.onAttentionOpen(() => { setGroup('all'); setOpen(true) })
    void window.spacepart.app.attentionList().then((initial) => {
      if (mounted && !received) setItems(initial)
    }).catch(() => { if (mounted) setError('Não foi possível carregar a Central.') })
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

  const navigate = async (item: AttentionItem): Promise<void> => {
    setError('')
    setOpen(false)
    try {
      if (item.taskId !== undefined) {
        await openExecution(item.workspaceId, { boardId: item.nodeId, taskId: item.taskId })
        return
      }
      await switchWorkspace(item.workspaceId)
      if (useWorkspace.getState().workspaceId === item.workspaceId) {
        useWorkspace.setState({ attentionTarget: { workspaceId: item.workspaceId, nodeId: item.nodeId } })
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      setOpen(true)
    }
  }

  const completed = local.filter((agent) => !items.some((item) => item.workspaceId === current && item.nodeId === agent.id))
  const localItems = completed.map((agent): AttentionItem => ({
    id: current + ':' + agent.id + ':local', workspaceId: current, nodeId: agent.id, kind: 'completed',
    title: agent.data.title, since: statusSince[agent.id],
    detail: activity.find((event) => event.from === agent.id || event.to === agent.id)?.summary ?? 'Atividade recente neste workspace'
  }))
  const all = [...items, ...localItems]
  const visible = group === 'all' ? all : all.filter((item) => ATTENTION_GROUP[item.kind] === group)
  const count = all.filter(attentionHasNotice).length

  return (
    <div className="attention-center" ref={ref} onKeyDown={(e) => {
      if (!open) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
        trigger.current?.focus()
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const entries = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('.attention-center__item') ?? [])]
        if (!entries.length) return
        const index = entries.findIndex((entry) => entry === e.target)
        const next = index < 0 ? (e.key === 'ArrowDown' ? 0 : entries.length - 1)
          : Math.max(0, Math.min(entries.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)))
        e.preventDefault()
        e.stopPropagation()
        entries[next].focus()
      }
    }}>
      <button ref={trigger} className={`attention-center__button${count ? '' : ' attention-center__button--quiet'}`}
        title="Central de trabalho de todos os workspaces" aria-expanded={open} aria-controls={open ? 'attention-list' : undefined}
        onClick={() => setOpen((value) => !value)}>
        <Icon name="bell" size={13} />
        {count ? `Central · ${count}` : 'Central'}
      </button>
      {open && (
        <section className="attention-center__list" id="attention-list" ref={listRef} tabIndex={-1} aria-label="Central de trabalho">
          <h2 className="attention-center__heading">Central de trabalho</h2>
          <div className="attention-center__filters" role="group" aria-label="Filtrar por estado">
            <button className="button" aria-pressed={group === 'all'} onClick={() => setGroup('all')}>Todos</button>
            {GROUPS.map(([key, label]) => (
              <button className="button" key={key} aria-pressed={group === key} onClick={() => setGroup(key)}>{label}</button>
            ))}
          </div>
          {error && <p className="attention-center__empty" role="alert">{error}</p>}
          {visible.length === 0 && <p className="attention-center__empty">Nenhum item nesta seleção.</p>}
          {GROUPS.map(([key, label]) => {
            const entries = visible.filter((item) => ATTENTION_GROUP[item.kind] === key)
            if (!entries.length) return null
            return (
              <section key={key} aria-label={label}>
                <h3 className="attention-center__category">{label} <span>{entries.length}</span></h3>
                {entries.map((item) => {
                  const name = item.workspaceId === current ? currentName : workspaces.find((ws) => ws.id === item.workspaceId)?.name ?? item.workspaceId
                  const action = item.kind === 'review' ? 'Revisar entrega' : item.kind === 'integration' ? 'Abrir integração' :
                    item.taskId !== undefined ? 'Abrir tarefa' : 'Abrir agente'
                  return (
                    <button key={item.id} className="attention-center__item" onClick={() => void navigate(item)}>
                      <Icon name={item.kind === 'permission' ? 'shield' : item.taskId !== undefined ? 'board' : 'bell'} size={15} />
                      <span className="attention-center__text">
                        <span className="attention-center__workspace">{name}{item.stage ? ' · ' + item.stage : ''}</span>
                        <span className="attention-center__name">{item.title}</span>
                        <span className="attention-center__detail">{item.detail}</span>
                        <span className="attention-center__action">{action}</span>
                      </span>
                      <span className="attention-center__since">{age(item.since)}</span>
                    </button>
                  )
                })}
              </section>
            )
          })}
          {group === 'all' && local.length > 1 && (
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
