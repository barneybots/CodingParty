import { useEffect, useState } from 'react'
import type { ChatEntry } from '@shared/ipc'
import { hasConversation, terminals } from './agents'

// A conversa dos agentes, buscada só enquanto o console está à vista. O motor devolve nada quando
// não há novidade.

const POLL_MS = 900
const known = new Map<string, { rev: string; entries: ChatEntry[] }>()
export const chatOf = (id: string): ChatEntry[] => known.get(id)?.entries ?? []

async function refresh(): Promise<boolean> {
  const news = await Promise.all(terminals().filter((agent) => hasConversation(agent.data.kind)).map(async ({ id, data }) => {
    const snapshot = await window.spacepart.pty.chat(id, data.kind, data.cwd, known.get(id)?.rev)
    if (!snapshot) return false
    known.set(id, snapshot)
    return true
  }))
  return news.some(Boolean)
}

// Um número que muda a cada novidade
export function useChats(): number {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const look = async (): Promise<void> => {
      if (!document.hidden && (await refresh().catch(() => false)) && alive) setVersion((n) => n + 1)
      if (alive) timer = setTimeout(() => void look(), POLL_MS)
    }
    void look()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [])
  return version
}
