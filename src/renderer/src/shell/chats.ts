import { useEffect } from 'react'
import { create } from 'zustand'
import type { ChatEntry, PlanStep } from '@shared/ipc'
import type { TerminalFlowNode } from '../store/workspace'
import { hasConversation } from './agents'
import { onWork } from './work'

// A conversa dos agentes, buscada só enquanto alguma tela a mostra. O motor devolve nada quando
// não há novidade.

const POLL_MS = 900
// Acabou de escrever um trecho: o registro dele chega logo
const LIVE_MS = 250
const known = new Map<string, { rev: string; entries: ChatEntry[]; plan?: PlanStep[] }>()
export const chatOf = (id: string): ChatEntry[] => known.get(id)?.entries ?? []
export const planOf = (id: string): PlanStep[] => known.get(id)?.plan ?? []

// Quem está sendo mostrado, e em quantos lugares
const watched = new Map<string, { agent: TerminalFlowNode; places: number }>()
const useVersions = create<Record<string, number>>(() => ({}))
let timer: ReturnType<typeof setTimeout> | undefined

async function refresh(): Promise<void> {
  await Promise.all([...watched.values()].map(async ({ agent: { id, data } }) => {
    const snapshot = await window.spacepart.pty.chat(id, data.kind, data.cwd, known.get(id)?.rev)
    if (!snapshot) return
    known.set(id, snapshot)
    useVersions.setState((s) => ({ [id]: (s[id] ?? 0) + 1 }))
  }))
}

function plan(ms: number): void {
  clearTimeout(timer)
  timer = watched.size ? setTimeout(() => void look(), ms) : undefined
}
async function look(): Promise<void> {
  if (!document.hidden) await refresh().catch(() => undefined)
  plan(POLL_MS)
}
onWork((event) => event.type === 'live' && !event.text && watched.has(event.id) && plan(LIVE_MS))

// Busca de novo já (a conversa mudou por fora: voltou no tempo)
export function forgetChat(id: string): void {
  known.delete(id)
  plan(0)
}

// Um texto que muda a cada novidade destes agentes
export function useChats(agents: TerminalFlowNode[]): string {
  const mine = agents.filter((agent) => hasConversation(agent.data.kind))
  const ids = mine.map((agent) => agent.id).join()
  useEffect(() => {
    for (const agent of mine) {
      const now = watched.get(agent.id)
      watched.set(agent.id, { agent, places: (now?.places ?? 0) + 1 })
    }
    plan(0)
    return () => {
      for (const { id } of mine) {
        const now = watched.get(id)
        if (now && now.places > 1) now.places--
        else watched.delete(id)
      }
    }
  }, [ids])
  return useVersions((s) => mine.map(({ id }) => s[id] ?? 0).join())
}
