import { existsSync, readFileSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { app, dialog, type BrowserWindow } from 'electron'

// Partituras no disco: salvar e abrir arquivos .spacepart (JSON). A validação do conteúdo é
// feita na interface antes de qualquer coisa entrar no projeto.

const MAX_BYTES = 2 * 1024 * 1024
const FILTERS = [{ name: 'Partitura do CodingParty', extensions: ['spacepart'] }]

const safeName = (name: string): string => name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim().slice(0, 80) || 'partitura'

export async function savePartitura(win: BrowserWindow | null, content: string, name: string): Promise<string | null> {
  if (typeof content !== 'string' || content.length > MAX_BYTES) return null
  // Verificação automática: salva direto nesta pasta, sem a janela de "Salvar como"
  const testDir = process.env.SPACEPART_PARTITURA_DIR
  if (testDir) {
    const path = join(testDir, `${safeName(name)}.spacepart`)
    await writeFile(path, content, 'utf8')
    return path
  }
  const opts = { title: 'Salvar partitura', defaultPath: join(app.getPath('documents'), `${safeName(name)}.spacepart`), filters: FILTERS }
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (r.canceled || !r.filePath) return null
  await writeFile(r.filePath, content, 'utf8')
  return r.filePath
}

export function readPartitura(path: string): string | null {
  if (typeof path !== 'string' || extname(path).toLowerCase() !== '.spacepart' || !existsSync(path)) return null
  if (statSync(path).size > MAX_BYTES) return null
  return readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
}

export async function openPartitura(win: BrowserWindow | null): Promise<{ path: string; content: string } | null> {
  const opts = { title: 'Abrir partitura', properties: ['openFile' as const], filters: FILTERS }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  const path = r.filePaths[0]
  if (r.canceled || !path) return null
  const content = readPartitura(path)
  return content === null ? null : { path, content }
}
