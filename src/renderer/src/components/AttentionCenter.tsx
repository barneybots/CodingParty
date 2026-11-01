import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { AGENT_STYLE } from '../agents'
import { goToAgent } from '../canvas/actions'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { AgentGlyph } from './AgentGlyph'
import { Icon } from './Icon'

// "3 esperando você" no topo: abre a lista de quem parou e espera uma resposta, com há quanto
// tempo e a última coisa que passou por ele. Clicar leva até o agente (no mapa ou na mesa);
// com dois ou mais, dá para abrir todos juntos na Mesa.
export function AttentionCenter(): React.JSX.Element | null {
  const waiting = useWorkspace(
    useShallow((s) => s.nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal' && Boolean(s.attention[n.id])))
  )
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [open])

  useEffect(() => {
    if (!waiting.length) setOpen(false)
  }, [waiting.length])

  if (!waiting.length) return null

  const go = (id: string): void => {
    setOpen(false)
    goToAgent(id)
  }

  return (
    <div className="attention-center" ref={ref}>
      <button className="attention-center__button" title="Quem espera você · Ctrl+Shift+A vai até o próximo" onClick={() => setOpen((o) => !o)}>
        <Icon name="bell" size={13} />
        {waiting.length} esperando você
      </button>
      {open && (
        <div className="attention-center__list" role="menu">
          {waiting.map((t) => (
            <Waiting key={t.id} agent={t} onGo={() => go(t.id)} />
          ))}
          {waiting.length > 1 && (
            <button
              className="attention-center__item attention-center__all"
              onClick={() => {
                setOpen(false)
                useWorkspace.getState().openMesa(
                  waiting.map((t) => t.id),
                  { title: 'Esperando você' }
                )
              }}
            >
              <Icon name="mesa" size={15} />
              <span className="attention-center__name">Abrir todos na Mesa</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function Waiting({ agent, onGo }: { agent: TerminalFlowNode; onGo(): void }): React.JSX.Element {
  const since = useWorkspace((s) => s.statusSince[agent.id])
  const last = useWorkspace((s) => s.activity.find((a) => a.from === agent.id || a.to === agent.id))
  const minutes = since ? Math.floor((Date.now() - since) / 60_000) : 0
  return (
    <button
      className="attention-center__item"
      role="menuitem"
      style={{ '--agent-color': AGENT_STYLE[agent.data.kind].color } as React.CSSProperties}
      onClick={onGo}
    >
      <span className="status-dot status-dot--attention" />
      <AgentGlyph kind={agent.data.kind} size={15} className="attention-center__glyph" />
      <span className="attention-center__text">
        <span className="attention-center__name">{agent.data.title}</span>
        {last && <span className="attention-center__detail">{last.summary}</span>}
      </span>
      <span className="attention-center__since">{minutes < 1 ? 'agora' : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`}</span>
    </button>
  )
}
