import type { SavedEdge } from '@shared/ipc'
import { t } from '@shared/i18n'
import { askConfirm } from '../dialogs/ConfirmDialog'
import { useWorkspace, type AppNode } from './workspace'

// Desfazer no projeto. Guarda como os itens e as permissões estavam antes de cada mudança da
// pessoa; mudanças seguidas (digitar numa nota) viram um passo só, que fecha depois de um instante.
//
// Fica de fora o que os agentes e o ComfyUI escrevem enquanto trabalham (tarefas dos quadros,
// imagens dos geradores): ao desfazer, isso continua como está, para não apagar o trabalho deles.

interface Snapshot { nodes: AppNode[]; edges: SavedEdge[] }

const LIMIT = 100
const QUIET_MS = 400
const LIVE_KEYS: Partial<Record<AppNode['type'], string[]>> = { generator: ['images'], board: ['tasks', 'nextId'] }

let past: Snapshot[] = []
let start: Snapshot | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let applying = false

const dataOf = (node: AppNode): Record<string, unknown> => node.data as Record<string, unknown>

function same(a: AppNode, b: AppNode): boolean {
  if (a === b || a.data === b.data) return true
  if (a.id !== b.id) return false
  const [da, db] = [dataOf(a), dataOf(b)]
  const live = LIVE_KEYS[a.type] ?? []
  return [...new Set([...Object.keys(da), ...Object.keys(db)])].every((key) => live.includes(key) || da[key] === db[key])
}

function commit(): void {
  clearTimeout(timer)
  if (!start) return
  past = [...past, start].slice(-LIMIT)
  start = null
}

export function clearHistory(): void {
  clearTimeout(timer)
  past = []
  start = null
}

// Volta ao que estava na cópia, mantendo o que os agentes escreveram no que fica
function apply(snap: Snapshot, gone: string[]): void {
  applying = true
  try {
    const now = new Map(useWorkspace.getState().nodes.map((node) => [node.id, node]))
    if (gone.length) useWorkspace.getState().removeNodes(gone)
    const nodes = snap.nodes.map((node) => {
      const current = now.get(node.id)
      const live = current ? LIVE_KEYS[node.type] ?? [] : []
      return live.length ? { ...node, data: { ...node.data, ...Object.fromEntries(live.map((key) => [key, dataOf(current!)[key]])) } } as AppNode : node
    })
    useWorkspace.setState({ nodes, edges: snap.edges })
  } finally {
    applying = false
  }
}

// Falso quando não há o que desfazer. Se desfazer encerra agentes, pergunta antes.
export function undo(): boolean {
  commit()
  const snap = past.at(-1)
  if (!snap) return false
  const kept = new Set(snap.nodes.map(({ id }) => id))
  const extra = useWorkspace.getState().nodes.filter(({ id }) => !kept.has(id))
  const go = (): void => {
    past.pop()
    apply(snap, extra.map(({ id }) => id))
  }
  const agents = extra.filter(({ type }) => type === 'terminal').map(({ data }) => data.title)
  if (!agents.length) go()
  else {
    void askConfirm({
      title: agents.length === 1 ? t('view.closeOne.title', { name: agents[0] }) : t('view.closeMany.title', { n: agents.length }),
      message: agents.length === 1 ? t('view.closeOne.message') : t('view.closeMany.message', { names: agents.join('\n') }),
      confirm: t(agents.length === 1 ? 'view.terminal.close' : 'view.closeMany.confirm'), danger: true, icon: 'terminal'
    }).then((yes) => void (yes && past.at(-1) === snap && go()))
  }
  return true
}

export function initHistory(): void {
  useWorkspace.subscribe((s, prev) => {
    if (s.workspaceId !== prev.workspaceId) return clearHistory()
    if (applying || (s.nodes === prev.nodes && s.edges === prev.edges)) return
    if (s.edges === prev.edges && s.nodes.length === prev.nodes.length && s.nodes.every((node, i) => same(node, prev.nodes[i]))) return
    start ??= { nodes: prev.nodes, edges: prev.edges }
    clearTimeout(timer)
    timer = setTimeout(commit, QUIET_MS)
  })
}
