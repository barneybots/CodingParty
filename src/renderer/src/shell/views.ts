import type { TabId } from './state'

// A tela de cada aba do projeto, e o texto ao lado do nome dela (quantas tarefas prontas, por exemplo)
export const VIEWS: Partial<Record<TabId, () => React.JSX.Element>> = {}
export const BADGES: Partial<Record<TabId, () => string>> = {}
export function setTab(id: TabId, view: () => React.JSX.Element, badge?: () => string): void {
  VIEWS[id] = view
  if (badge) BADGES[id] = badge
}
