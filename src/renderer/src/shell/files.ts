import { create } from 'zustand'
import { t } from '@shared/i18n'
import { focusedPane, focusPane, MAIN, paneOf, patchPane } from './panes'
import { projectFolder } from './projects'
import { openTab, say } from './state'
import { findTalk } from './talks'
import { work } from './work'

// Arquivo aberto em cada painel ("main" é a aba Arquivos)
interface EditorState {
  files: Record<string, { path: string; line?: number } | undefined>
}
export const useEditor = create<EditorState>(() => ({ files: {} }))

export const showFile = (where: string, path?: string, line?: number): void =>
  useEditor.setState((s) => ({ files: { ...s.files, [where]: path ? { path, line } : undefined } }))

const isWhole = (path: string): boolean => /^([A-Za-z]:[\\/]|[\\/]{2})/.test(path)

// Abre um arquivo citado, "src/app.ts:42" ou o caminho inteiro, ao lado da conversa de quem citou
export async function openPath(text: string, agentId?: string): Promise<void> {
  const [, name, line] = /^(.*?)(?::(\d+))?$/.exec(text.trim())!
  const folder = findTalk(agentId)?.folder || projectFolder()
  let path = isWhole(name) ? name : `${folder}\\${name.replace(/\//g, '\\')}`
  // Só o nome do arquivo: procura no projeto
  if (!isWhole(name) && !(await work.fileStamp(path).catch(() => ''))) {
    const [found] = await work.findFiles(folder, name)
    if (!found) return say(t('con.files.notFound', { name }))
    path = `${folder}\\${found.replace(/\//g, '\\')}`
  }
  const pane = (agentId && paneOf(agentId)) || (focusedPane()?.talk && focusedPane())
  const where = pane ? pane.id : MAIN
  showFile(where, path, line ? Number(line) : undefined)
  if (pane) {
    patchPane(pane.id, { view: 'files' })
    focusPane(pane.id)
  } else openTab('files')
}
