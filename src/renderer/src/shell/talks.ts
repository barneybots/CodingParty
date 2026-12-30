import { create } from 'zustand'
import type { AgentKind, TerminalNodeData } from '@shared/ipc'
import type { PastTalk, TalkInfo, TalkProject } from '@shared/work'
import { t } from '@shared/i18n'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { sleepNow, stateOf, type AgentState } from './agents'
import { closePane, paneOf, type TalkRef } from './panes'
import { useShell } from './state'
import { work } from './work'

// Todas as conversas de todos os projetos. As do projeto aberto vêm da própria tela, que está
// sempre um passo à frente do disco.

interface TalksState {
  projects: TalkProject[]
  // A ordem não muda enquanto o app está aberto: nada pula de lugar debaixo do mouse
  order: string[]
}
export const useTalks = create<TalksState>(() => ({ projects: [], order: [] }))

const lastAt = (project: TalkProject): number => Math.max(project.modified, ...project.talks.map((talk) => talk.at))

let running: Promise<void> | undefined
export function refreshTalks(): Promise<void> {
  running ??= work.talks().then((projects) => {
    const { order } = useTalks.getState()
    const fresh = projects.filter((project) => !order.includes(project.id)).sort((a, b) => lastAt(b) - lastAt(a)).map((project) => project.id)
    useTalks.setState({ projects, order: [...fresh, ...order] })
  }).finally(() => (running = undefined))
  return running
}

let soon: ReturnType<typeof setTimeout> | undefined
export function refreshSoon(): void {
  clearTimeout(soon)
  soon = setTimeout(() => void refreshTalks(), 700)
}

export const asNode = (talk: TalkInfo): TerminalFlowNode => ({ id: talk.id, type: 'terminal', data: talk.data })

export interface FoundTalk {
  agent: TerminalFlowNode
  workspaceId: string
  project: string
  folder: string
  topic?: string
  at: number
}

// Um agente de qualquer projeto
export function findTalk(id: string | null | undefined): FoundTalk | undefined {
  if (!id) return undefined
  const { nodes, workspaceId, name, loaded } = useWorkspace.getState()
  const known = useTalks.getState().projects.flatMap((project) => project.talks.filter((talk) => talk.id === id).map((talk) => ({ project, talk })))[0]
  const here = loaded ? nodes.find((node): node is TerminalFlowNode => node.type === 'terminal' && node.id === id) : undefined
  if (here) return { agent: here, workspaceId, project: name, folder: here.data.cwd, topic: known?.talk.topic, at: known?.talk.at ?? 0 }
  if (!known || (loaded && known.project.id === workspaceId)) return undefined
  return { agent: asNode(known.talk), workspaceId: known.project.id, project: known.project.name, folder: known.talk.data.cwd || known.project.folder, topic: known.talk.topic, at: known.talk.at }
}

export function useTalk(id: string | undefined): FoundTalk | undefined {
  useTalks((s) => s.projects)
  useWorkspace((s) => (id ? s.nodes.find((node) => node.id === id) : undefined))
  useWorkspace((s) => s.workspaceId)
  return findTalk(id)
}

export const talkName = (data: TerminalNodeData, topic?: string): string => data.label || topic || data.title

// Lista pronta para a barra: o projeto aberto usa o que está na tela
export function useProjects(): TalkProject[] {
  const { projects, order } = useTalks()
  const nodes = useWorkspace((s) => s.nodes)
  const workspaceId = useWorkspace((s) => s.workspaceId)
  const loaded = useWorkspace((s) => s.loaded)
  const name = useWorkspace((s) => s.name)
  const merged = projects.map((project) => {
    if (!loaded || project.id !== workspaceId) return project
    const talks = nodes.filter((node): node is TerminalFlowNode => node.type === 'terminal').map((node): TalkInfo => {
      const known = project.talks.find((talk) => talk.id === node.id)
      return { id: node.id, data: node.data, topic: known?.topic, at: known?.at ?? 0 }
    })
    return { ...project, name, talks }
  })
  return merged.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
}

// O estado de uma conversa; de outro projeto, sem notícia nenhuma é porque não está ligada
export function useTalkState(agent: TerminalFlowNode, workspaceId: string): AgentState {
  const exited = useShell((s) => s.exited)
  const state = useWorkspace((s) => stateOf(agent, s, exited))
  const known = useWorkspace((s) => s.workspaceId === workspaceId || s.status[agent.id] !== undefined || s.stopReason[agent.id] !== undefined)
  return known || state === 'error' ? state : 'off'
}

export function patchTalk({ id, workspaceId }: TalkRef, patch: Partial<TerminalNodeData>): Promise<void> {
  const store = useWorkspace.getState()
  if (store.loaded && store.workspaceId === workspaceId) {
    store.patchTerminal(id, patch)
    refreshSoon()
    return Promise.resolve()
  }
  // Aparece já; o disco confirma em seguida
  useTalks.setState((s) => ({
    projects: s.projects.map((project) => (project.id === workspaceId ? { ...project, talks: project.talks.map((talk) => (talk.id === id ? { ...talk, data: { ...talk.data, ...patch } } : talk)) } : project))
  }))
  return work.patchTalk(workspaceId, id, patch)
}

export async function archiveTalk(ref: TalkRef, archived: boolean): Promise<void> {
  if (archived) {
    sleepNow(ref.id)
    const pane = paneOf(ref.id)
    if (pane) closePane(pane.id)
    const { view, setView, workspaceId } = useWorkspace.getState()
    if (ref.workspaceId === workspaceId && view.solo === ref.id) setView({ solo: undefined, target: undefined })
  }
  await patchTalk(ref, archived ? { archived: true, unloaded: true } : { archived: undefined })
}

// O que uma conversa nova herda de outra do mesmo agente
export const inheritFrom = ({ kind, cwd, roleId, host, model, bypass, modelName, effort, mode }: TerminalNodeData): Pick<TerminalNodeData, 'kind' | 'cwd' | 'roleId' | 'host' | 'model' | 'bypass' | 'modelName' | 'effort' | 'mode'> => ({ kind, cwd, roleId, host, model, bypass, modelName, effort, mode })

export const canFork = (kind: AgentKind): boolean => kind === 'claude' || kind === 'codex'
export const pastTitle = (talk: PastTalk): string => talk.topic || t('con.rail.noTopic')
