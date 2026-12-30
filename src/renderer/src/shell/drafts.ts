import { create } from 'zustand'
import { useWorkspace } from '../store/workspace'
import { focusedPane } from './panes'

// O que a pessoa estava escrevendo em cada conversa. Trocar de conversa ou fechar o app não perde.

export interface Draft {
  text: string
  images: string[]
}

const STORE = 'cp-rascunhos'
const EMPTY: Draft = { text: '', images: [] }

function saved(): Record<string, Draft> {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, Draft>
  } catch {
    return {}
  }
}

const useDrafts = create<Record<string, Draft>>(saved)
const changed = new Set<string>()
let timer: ReturnType<typeof setTimeout> | undefined

// Outra janela pode ter guardado as dela: só as que mudaram aqui são gravadas por cima
function save(): void {
  clearTimeout(timer)
  timer = undefined
  const all = saved()
  const now = useDrafts.getState()
  for (const key of changed) {
    if (now[key] && (now[key].text || now[key].images.length)) all[key] = now[key]
    else delete all[key]
  }
  changed.clear()
  localStorage.setItem(STORE, JSON.stringify(all))
}
window.addEventListener('beforeunload', save)

export const draftOf = (key: string): Draft => useDrafts.getState()[key] ?? EMPTY
export const useDraft = (key: string): Draft => useDrafts((s) => s[key] ?? EMPTY)

export function setDraft(key: string, patch: Partial<Draft>): void {
  useDrafts.setState((s) => ({ [key]: { ...(s[key] ?? EMPTY), ...patch } }))
  changed.add(key)
  timer ??= setTimeout(save, 400)
}

// A conversa da linha principal: a escolhida na barra ou, sem isso, a do projeto
export const mainKey = (): string => {
  const { loaded, workspaceId, view } = useWorkspace.getState()
  return loaded ? view.solo || workspaceId : 'inicio'
}

// Anexa uma imagem à linha do painel ativo
export function attach(path: string): void {
  const key = focusedPane()?.talk?.id ?? mainKey()
  setDraft(key, { images: [...draftOf(key).images, path] })
}
