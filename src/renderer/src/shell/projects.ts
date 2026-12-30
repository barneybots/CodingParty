import type { WorkspaceFile, WorkspaceMeta } from '@shared/ipc'
import { t } from '@shared/i18n'
import { createWorkspace, deleteWorkspace, renameWorkspace, saveNow, switchWorkspace } from '../store/persistence'
import { useWorkspace } from '../store/workspace'
import { startAll, terminals } from './agents'
import { askText, choose, currentTab, focusLine, say, useShell, type LogEntry } from './state'

// Um projeto é uma pasta do computador, com os agentes, tarefas e notas dela.

export interface ProjectInfo {
  id: string
  name: string
  folder: string
  agents: number
  modified?: number
}

export const folderName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path
const samePath = (a: string, b: string): boolean => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase()

// A pasta do projeto: a última usada ou, nos antigos, a da maioria dos agentes
function folderOf(file: WorkspaceFile): string {
  const count = new Map<string, number>()
  for (const { type, data } of file.nodes) {
    const { cwd, host } = data as { cwd?: string; host?: { type: string } }
    if (type === 'terminal' && cwd && (!host || host.type === 'local')) count.set(cwd, (count.get(cwd) ?? 0) + 1)
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? file.settings.lastCwd ?? ''
}

export const projectFolder = (): string => {
  const { loaded, toFile } = useWorkspace.getState()
  return loaded ? folderOf(toFile()) : ''
}

async function read(meta: WorkspaceMeta): Promise<ProjectInfo & { empty: boolean }> {
  const { workspaceId, toFile } = useWorkspace.getState()
  const file = meta.id === workspaceId ? toFile() : await window.spacepart.workspace.peek(meta.id)
  const folder = file ? folderOf(file) : ''
  return {
    id: meta.id, name: meta.name, folder, modified: meta.modified,
    agents: file?.nodes.filter((node) => node.type === 'terminal').length ?? 0,
    empty: !folder && !file?.nodes.length
  }
}

// Todos os projetos, do mais recente para o mais antigo (as cópias isoladas ficam na aba delas)
export async function listProjects(): Promise<ProjectInfo[]> {
  const list = useWorkspace.getState().workspaces.filter((meta) => !meta.floor)
  const all = await Promise.all(list.map(read))
  return all.filter((project) => !project.empty).sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0))
}

// As falas do app em cada projeto ficam guardadas enquanto o app está aberto
const logs = new Map<string, LogEntry[]>()

export async function openProject(id: string): Promise<void> {
  const before = useWorkspace.getState().workspaceId
  useShell.setState({ projects: false, side: null, agent: null })
  if (before === id) return focusLine()
  await switchWorkspace(id)
}

// O projeto aberto mudou, por aqui ou por uma cópia criada, juntada ou apagada
useWorkspace.subscribe(({ workspaceId: id }, { workspaceId: before }) => {
  if (id === before) return
  useShell.getState().question?.answer(null)
  if (before) logs.set(before, useShell.getState().log)
  const mine = new Set(terminals().map((agent) => agent.id))
  useShell.setState((s) => ({
    log: logs.get(id) ?? [], notices: [], keyboardIn: null, maximized: null, projects: false,
    side: null, agent: null, board: null, task: null, page: null, generator: null, allow: {},
    exited: Object.fromEntries(Object.entries(s.exited).filter(([agent]) => !mine.has(agent)))
  }))
  if (!id) return
  setTimeout(() => {
    if (useWorkspace.getState().workspaceId !== id) return
    if (!useWorkspace.getState().view.tab) useWorkspace.getState().setView({ tab: currentTab() })
    focusLine()
    void window.spacepart.workspace.allowAll(id).then((allow) => useWorkspace.getState().workspaceId === id && useShell.setState({ allow }))
    void startAll()
  })
})

// Escolher a pasta já é confiar nela, para todos os agentes. Só pergunta, uma vez, quando ela traz
// configuração que pode rodar comandos sozinha.
const asked = new Set<string>()
export async function trustFolder(folder: string): Promise<void> {
  const { state, found } = await window.spacepart.dialog.trustFolder(folder)
  if (state !== 'ask' || asked.has(folder)) return
  asked.add(folder)
  const yes = await choose(t('con.trust.title', { name: folderName(folder) }), [
    { label: t('con.trust.yes'), hint: t('con.trust.yesHint'), value: true },
    { label: t('con.trust.no'), hint: t('con.trust.noHint'), value: false }
  ], { detail: t('con.trust.text', { files: found.join(', ') }) })
  if (yes !== null) await window.spacepart.dialog.answerTrust(folder, yes)
}

// Abre o projeto da pasta, ou cria um
export async function openFolder(path: string): Promise<void> {
  await openOrCreate(path)
  await trustFolder(path)
}

async function openOrCreate(path: string): Promise<void> {
  const metas = useWorkspace.getState().workspaces.filter((meta) => !meta.floor)
  const all = await Promise.all(metas.map(read))
  const known = all.find((project) => project.folder && samePath(project.folder, path))
  if (known) return openProject(known.id)
  // O projeto vazio que todo mundo tem no começo vira este
  const empty = all.find((project) => project.empty)
  if (empty) {
    await openProject(empty.id)
    await renameWorkspace(empty.id, folderName(path))
  } else {
    await createWorkspace(folderName(path))
  }
  useWorkspace.setState({ lastCwd: path })
  saveNow()
  focusLine()
}

export async function pickFolder(): Promise<void> {
  const path = await window.spacepart.dialog.pickFolder(projectFolder() || undefined)
  if (path) await openFolder(path)
}

export async function newFolder(): Promise<void> {
  const name = await askText(t('con.home.newFolderName'), t('con.home.newFolderDefault'))
  if (!name) return
  const result = await window.spacepart.dialog.makeFolder(name)
  if ('error' in result) return say(result.error)
  await openFolder(result.path)
}

export async function renameProject(project: { id: string; name: string }): Promise<void> {
  const name = await askText(t('con.home.renameTitle'), project.name)
  if (name) await renameWorkspace(project.id, name)
}

export async function removeProject(project: ProjectInfo): Promise<void> {
  const sure = await choose(t('con.home.removeTitle', { name: project.name }), [
    { label: t('con.back'), hint: t('con.close.keep'), value: false },
    { label: t('con.home.remove'), hint: t('con.home.removeHint'), value: true, danger: true }
  ])
  if (!sure) return
  // O último projeto dá lugar a um vazio
  if (useWorkspace.getState().workspaces.length < 2) await createWorkspace('')
  await deleteWorkspace(project.id)
  logs.delete(project.id)
}
