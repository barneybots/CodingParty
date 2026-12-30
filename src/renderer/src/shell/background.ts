import { useEffect } from 'react'
import { useWorkspace } from '../store/workspace'
import { sleepNow, stateNow } from './agents'
import { ALONE, usePanes } from './panes'
import { currentTab } from './state'
import { asNode, findTalk, refreshSoon, refreshTalks, useTalks } from './talks'
import { listenWork, loadResumes, onWork, useWork, work } from './work'

// O que anda sozinho: a lista das conversas em dia, quem retoma depois do limite e quem dorme parado

const LIST_MS = 45_000
const SLEEP_LOOK_MS = 30_000

export function useBackground(): void {
  useEffect(() => {
    const offs = [listenWork(), onWork((event) => {
      if (event.type === 'talks') void refreshTalks()
      if (event.type === 'limit' && event.at) {
        const talk = findTalk(event.id)
        if (talk?.agent.data.autoResume) void work.setResume(event.id, talk.workspaceId, event.at).then(loadResumes)
      }
    })]
    void refreshTalks()
    const list = setInterval(() => !document.hidden && void refreshTalks(), LIST_MS)
    // Quando cada um parou de trabalhar
    const since = new Map<string, number>()
    const offStatus = useWorkspace.subscribe((s, before) => {
      if (s.nodes !== before.nodes && s.nodes.length !== before.nodes.length) {
        refreshSoon()
        if (s.loaded && s.view.solo && !s.nodes.some((node) => node.id === s.view.solo)) s.setView({ solo: undefined, target: undefined })
      }
      if (s.status === before.status) return
      refreshSoon()
      for (const id of Object.keys(s.status)) if (s.status[id] !== before.status[id]) since.set(id, Date.now())
    })
    const sleep = setInterval(() => {
      const { prefs, view } = useWorkspace.getState()
      // A janela de uma conversa não sabe o que a principal mostra
      if (!prefs.sleepAfter || ALONE) return
      const seen = new Set(usePanes.getState().panes.map((pane) => pane.talk?.id))
      if (view.solo) seen.add(view.solo)
      if (currentTab() === 'team') return
      for (const talk of useTalks.getState().projects.flatMap((project) => project.talks)) {
        const agent = findTalk(talk.id)?.agent ?? asNode(talk)
        const last = since.get(talk.id)
        if (!last || agent.data.kind === 'shell' || agent.data.unloaded || seen.has(talk.id) || Date.now() - last < prefs.sleepAfter * 60_000) continue
        if (stateNow(agent) !== 'idle' && stateNow(agent) !== 'done') continue
        if (useWork.getState().queues[talk.id]?.length) continue
        since.delete(talk.id)
        sleepNow(talk.id)
      }
    }, SLEEP_LOOK_MS)
    return () => {
      offs.forEach((off) => off())
      offStatus()
      clearInterval(list)
      clearInterval(sleep)
    }
  }, [])
}
