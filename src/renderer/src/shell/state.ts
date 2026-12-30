import { create } from 'zustand'
import type { AllowAllState } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { motionOn } from '../motion'
import { focusedPane, focusPane, MAIN, usePanes } from './panes'

// O que está na tela do console agora. O que pertence ao projeto (agentes, tarefas, abas) fica no
// store do projeto; aqui só o que é da janela.

export const TABS = ['console', 'team', 'changes', 'board', 'notes', 'copies', 'files', 'browser', 'images'] as const
export type TabId = (typeof TABS)[number]
export type SideId = 'settings' | 'help' | 'usage' | 'pending' | 'activity' | 'brain' | 'agent' | 'task' | 'teams' | 'migration' | 'past' | 'connections'

export interface Action {
  label: string
  run(): void
}

// project e agent: de quem é a fala. Cada conversa mostra só as dela
export type LogEntry = { id: number; at: number; project: string; agent?: string } & (
  | { kind: 'app'; text: string; actions?: Action[] }
  | { kind: 'you'; to: string; text: string }
)

// Aviso curto acima da linha, para quem não está olhando o console
export interface Notice {
  id: number
  from: string
  to?: string
  text: string
  actions?: Action[]
}

export interface Option<T = string> {
  label: string
  hint?: string
  value: T
  danger?: boolean
}

export interface Question {
  title: string
  // Mais contexto, em texto corrido (as linhas são respeitadas)
  detail?: string
  options?: Option<unknown>[]
  field?: { value: string; placeholder?: string; long?: boolean; empty?: boolean }
  foot?: string
  // Painel em que a pergunta aparece
  at: string
  answer(value: unknown): void
}

interface ShellState {
  // Tela dos projetos aberta por cima do projeto
  projects: boolean
  side: SideId | null
  // Agente do painel de opções
  agent: string | null
  // Quadro e tarefa abertos
  board: string | null
  task: number | null
  // Página do navegador e gerador de imagens abertos
  page: string | null
  generator: string | null
  question: Question | null
  notices: Notice[]
  log: LogEntry[]
  // Agente com o teclado no terminal dele
  keyboardIn: string | null
  maximized: string | null
  // Agentes que saíram (código de saída)
  exited: Record<string, number>
  // Agentes que caíram junto com o processo dos terminais
  lost: number
  allow: AllowAllState
  // Versão nova do CodingParty à espera
  update: string | null
  happyUntil: number
}

export const useShell = create<ShellState>(() => ({
  projects: false,
  side: null,
  agent: null,
  board: null,
  task: null,
  page: null,
  generator: null,
  question: null,
  notices: [],
  log: [],
  keyboardIn: null,
  maximized: null,
  exited: {},
  lost: 0,
  allow: {},
  update: null,
  happyUntil: 0
}))

const MAX_LOG = 500
const MAX_NOTICES = 2
let seq = 0
export const nextId = (): number => ++seq

export function log(entry: { project?: string; agent?: string } & ({ kind: 'app'; text: string; actions?: Action[] } | { kind: 'you'; to: string; text: string })): void {
  const project = entry.project ?? useWorkspace.getState().workspaceId
  useShell.setState((s) => ({ log: [...s.log, { ...entry, project, id: nextId(), at: Date.now() }].slice(-MAX_LOG) }))
}

export function notify(notice: Omit<Notice, 'id'>): void {
  useShell.setState((s) => ({ notices: [...s.notices, { ...notice, id: nextId() }].slice(-MAX_NOTICES) }))
}

export const isTab = (value: unknown): value is TabId => TABS.includes(value as TabId)

export function currentTab(): TabId {
  const { tab } = useWorkspace.getState().view
  return isTab(tab) ? tab : 'console'
}

// Olhando para as falas (e não para um terminal ou outra aba)
export function seesConsole(): boolean {
  const { loaded, view } = useWorkspace.getState()
  return loaded && !useShell.getState().projects && currentTab() === 'console' && !view.terminal
}

// O CodingParty falando: fica no console e, para quem está noutro lugar, aparece acima da linha
export function say(text: string, ...actions: Action[]): void {
  // Num painel com uma conversa, a resposta aparece nele
  const talk = focusedPane()?.talk
  if (talk) return log({ kind: 'app', text, actions, project: talk.workspaceId, agent: talk.id })
  log({ kind: 'app', text, actions })
  if (!seesConsole()) notify({ from: 'app', text, actions })
}

export function openTab(tab: TabId): void {
  focusPane(MAIN)
  const { view, setView } = useWorkspace.getState()
  const tabs = view.tabs ?? []
  setView({ tab, tabs: tabs.includes(tab) ? tabs : [...tabs, tab], closed: view.closed?.filter((id) => id !== tab) })
  useShell.setState({ projects: false, notices: [], maximized: null })
}

// Só some da barra: o que tem dentro continua guardado. A conversa nunca fecha
export function closeTabs(gone: TabId[], shown: TabId[]): void {
  const { view, setView } = useWorkspace.getState()
  gone = gone.filter((id) => id !== 'console')
  const current = currentTab()
  const left = shown.filter((id) => !gone.includes(id))
  // Fechou a que estava aberta: vai para a vizinha da esquerda
  const tab = gone.includes(current) ? (left.findLast((id) => shown.indexOf(id) < shown.indexOf(current)) ?? 'console') : current
  setView({ tab, tabs: view.tabs?.filter((id) => !gone.includes(id as TabId)), closed: [...new Set([...(view.closed ?? []), ...gone])] })
  if (tab !== current) useShell.setState({ maximized: null })
}

export function openSide(side: SideId | null, agent: string | null = null): void {
  const now = useShell.getState()
  const same = now.side === side && now.agent === agent
  useShell.setState({ side: same ? null : side, agent: same ? null : agent })
  if (same || !side) focusLine()
}

// A linha do painel ativo; sem linha nele (uma ferramenta), a principal
export const lineField = (): HTMLTextAreaElement | null =>
  document.querySelector(`[data-pane="${usePanes.getState().focus}"] .cp-line__field`) ?? document.querySelector('[data-pane="main"] .cp-line__field')
export const focusLine = (): void => lineField()?.focus()

// Escreve na linha sem enviar
export function fillLine(text: string): void {
  const pane = focusedPane()
  if (pane && !pane.talk) focusPane(MAIN)
  window.dispatchEvent(new CustomEvent('cp-fill', { detail: text }))
}

// Junta ao que já está escrito
export function insertLine(text: string): void {
  const now = lineField()?.value ?? ''
  fillLine(now + (now && !/\s$/.test(now) ? ' ' : '') + text)
}

// Pergunta em linha: uma de cada vez; a nova cancela a anterior. Devolve null se a pessoa desistir.
function ask<T>(question: Omit<Question, 'answer' | 'at'>): Promise<T | null> {
  useShell.getState().question?.answer(null)
  return new Promise((resolve) => {
    const entry: Question = {
      ...question,
      at: focusedPane()?.talk ? usePanes.getState().focus : MAIN,
      answer(value) {
        if (useShell.getState().question === entry) useShell.setState({ question: null })
        if (!useShell.getState().keyboardIn) focusLine()
        resolve(value as T | null)
      }
    }
    useShell.setState({ question: entry })
  })
}

export const choose = <T,>(title: string, options: Option<T>[], extra: { detail?: string; foot?: string } = {}): Promise<T | null> =>
  ask<T>({ title, options, ...extra })

export const askText = (title: string, value = '', extra: { placeholder?: string; detail?: string; long?: boolean; foot?: string; empty?: boolean } = {}): Promise<string | null> =>
  ask<string>({ title, detail: extra.detail, foot: extra.foot, field: { value, placeholder: extra.placeholder, long: extra.long, empty: extra.empty } })

// O rosto do mascote fica contente por um instante
export function cheer(): void {
  const until = Date.now() + 4000
  useShell.setState({ happyUntil: until })
  setTimeout(() => useShell.setState((s) => (s.happyUntil === until ? { happyUntil: 0 } : {})), motionOn() ? 4000 : 2000)
}
