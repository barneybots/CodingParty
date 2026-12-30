import { create } from 'zustand'
import type { Ask, QueueItem, Snapshot, WorkApi, WorkEvent } from '@shared/work'
import { useWorkspace } from '../store/workspace'

// O motor visto pela tela: work.nome(argumentos), e o que ele conta sem ninguém pedir

type Remote = { [K in keyof WorkApi]: (...args: Parameters<WorkApi[K]>) => Promise<Awaited<ReturnType<WorkApi[K]>>> }

// O Electron põe o nome do canal antes da mensagem de erro
export const errorText = (err: unknown): string => String(err).replace(/^.*Error invoking remote method '[^']*': (\w*Error: )?/s, '').replace(/^Error: /, '')

export const work = new Proxy({}, {
  get: (_, name: string) => (...args: unknown[]) => window.spacepart.work.call(name, args).catch((err: unknown) => {
    throw new Error(errorText(err))
  })
}) as Remote

interface WorkState {
  asks: Ask[]
  queues: Record<string, QueueItem[]>
  // O que cada agente está escrevendo agora
  live: Record<string, string>
  // Agentes que pararam pelo limite de uso, e quando ele volta (0: não se sabe)
  limits: Record<string, number>
  // Quem retoma sozinho, e quando
  resumes: Record<string, number>
  shots: Record<string, Snapshot[]>
}

export const useWork = create<WorkState>(() => ({ asks: [], queues: {}, live: {}, limits: {}, resumes: {}, shots: {} }))

export async function loadShots(id: string): Promise<void> {
  const list = await work.snapshots(id)
  useWork.setState((s) => ({ shots: { ...s.shots, [id]: list } }))
}

export const loadResumes = async (): Promise<void> => useWork.setState({ resumes: await work.resumes() })

const listeners = new Set<(event: WorkEvent) => void>()
export function onWork(listener: (event: WorkEvent) => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function listenWork(): () => void {
  // Quem já estava ligado antes desta janela abrir
  void work.states().then((states) => {
    const { status, setStatus } = useWorkspace.getState()
    for (const { id, state, reason } of states) if (!status[id]) setStatus(id, state, false, reason)
  })
  void work.asks().then((asks) => useWork.setState({ asks }))
  void work.queues().then((queues) => useWork.setState({ queues }))
  void work.live().then((live) => useWork.setState({ live }))
  void loadResumes()
  return window.spacepart.work.onEvent((event) => {
    if (event.type === 'asks') useWork.setState({ asks: event.asks })
    if (event.type === 'queue') useWork.setState((s) => ({ queues: { ...s.queues, [event.id]: event.items } }))
    if (event.type === 'live') useWork.setState((s) => ({ live: { ...s.live, [event.id]: event.text } }))
    if (event.type === 'limit') useWork.setState((s) => ({ limits: { ...s.limits, [event.id]: event.at } }))
    if (event.type === 'snapshot' && useWork.getState().shots[event.id]) void loadShots(event.id)
    listeners.forEach((listener) => listener(event))
  })
}
