import { existsSync, readFileSync, statSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { shell } from 'electron'
import type { DirListing, FileInfo } from '@shared/ipc'
import { localeOf } from '@shared/i18n'

// Arquivos arrastados para o canvas: prévia (texto ou imagem), mostrar na pasta e abrir.
// Abrir nunca executa programas nem scripts: esses só aparecem na pasta.

const TEXT_EXT = new Set(['.txt', '.md', '.json', '.js', '.ts', '.tsx', '.jsx', '.css', '.html', '.py', '.cs', '.java', '.go', '.rs', '.c', '.cpp', '.h', '.yml', '.yaml', '.toml', '.ini', '.csv', '.log', '.xml', '.sql', '.sh', '.ps1', '.bat', '.cmd'])
const IMAGE_EXT: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' }
const RUNNABLE = new Set(['.exe', '.bat', '.cmd', '.com', '.ps1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.msi', '.msp', '.scr', '.lnk', '.reg', '.jar', '.hta', '.cpl', '.pif', '.appref-ms'])
const TEXT_PREVIEW = 4000
const IMAGE_LIMIT = 4 * 1024 * 1024

export function fileInfo(path: string): FileInfo {
  if (typeof path !== 'string' || !existsSync(path)) return { exists: false, size: 0, folder: false }
  const st = statSync(path)
  if (st.isDirectory()) return { exists: true, size: 0, folder: true }
  const ext = extname(path).toLowerCase()
  const info: FileInfo = { exists: true, size: st.size, folder: false }
  if (TEXT_EXT.has(ext)) info.text = readFileSync(path, 'utf8').slice(0, TEXT_PREVIEW)
  else if (IMAGE_EXT[ext] && st.size <= IMAGE_LIMIT) info.image = `data:${IMAGE_EXT[ext]};base64,${readFileSync(path).toString('base64')}`
  return info
}

// Pastas que só atrapalham a navegação na árvore
const TREE_HIDDEN = new Set(['.git', 'node_modules', '$RECYCLE.BIN', 'System Volume Information'])
const TREE_LIMIT = 1000

// Conteúdo de uma pasta para a árvore de arquivos: pastas primeiro, em ordem de nome
export async function listFolder(path: string): Promise<DirListing> {
  if (typeof path !== 'string' || !existsSync(path)) return { exists: false, entries: [], truncated: false }
  try {
    const found = (await readdir(path, { withFileTypes: true })).filter((e) => !TREE_HIDDEN.has(e.name))
    found.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name, localeOf(), { numeric: true }))
    return {
      exists: true,
      truncated: found.length > TREE_LIMIT,
      entries: found.slice(0, TREE_LIMIT).map((e) => ({ name: e.name, path: join(path, e.name), folder: e.isDirectory() }))
    }
  } catch {
    return { exists: true, entries: [], truncated: false }
  }
}

export function revealFile(path: string): void {
  if (typeof path === 'string' && existsSync(path)) shell.showItemInFolder(path)
}

// Abre com o programa padrão; programas e scripts só aparecem na pasta (não rodam)
export function openFile(path: string): void {
  if (typeof path !== 'string' || !existsSync(path)) return
  if (RUNNABLE.has(extname(path).toLowerCase())) shell.showItemInFolder(path)
  else shell.openPath(path)
}
