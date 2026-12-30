import { app, shell, type BrowserWindow } from 'electron'
import electronUpdater, { type UpdateInfo } from 'electron-updater'
import { RELEASES_REPO, type UpdateCheck } from '@shared/ipc'
import { t } from '@shared/i18n'
import { isBeta } from './beta'
import { writeLog } from './log'
import { UpdateWindow, type UpdateSection } from './update-window'

// Atualizações: o app instalado confere, antes de abrir a janela, se há uma versão nova no
// repositório público de versões (só os instaladores; o código fica privado). Se houver, mostra o
// que mudou e oferece atualizar agora (baixa com o progresso na tela de carregamento, instala e
// reabre) ou depois. A versão portátil não se atualiza sozinha: só avisa e leva à página.
//
// Teste sem publicar: SPACEPART_UPDATE_URL aponta para um servidor com um latest.yml (provedor
// "generic"), inclusive no modo de desenvolvimento; SPACEPART_UPDATE_ANSWER=depois responde a
// pergunta sozinho.

const { autoUpdater } = electronUpdater
const CHECK_TIMEOUT_MS = 8000

const isPortable = (): boolean => Boolean(process.env.PORTABLE_EXECUTABLE_DIR)
const testUrl = (): string | undefined => process.env.SPACEPART_UPDATE_URL

// Compara versões x.y.z (sem sufixos)
export function isNewer(candidate: string, current: string): boolean {
  const parse = (v: string): number[] => v.replace(/^v/, '').split(/[.-]/).slice(0, 3).map((n) => Number(n) || 0)
  const [a, b] = [parse(candidate), parse(current)]
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

function notesOf(info: UpdateInfo): string {
  const raw = Array.isArray(info.releaseNotes)
    ? info.releaseNotes.map((n) => n.note ?? '').join('\n')
    : (info.releaseNotes ?? '')
  // As notas vêm em HTML (GitHub): vira texto simples para a caixa de diálogo
  return raw
    .replace(/<h\d[^>]*>/gi, '\n## ')
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// Separa as notas em seções pelos títulos (## Novidades, ## Correções…). Os itens são as linhas
// com marcador; notas sem títulos ficam todas em "O que mudou".
export function sectionsOf(notes: string | undefined): UpdateSection[] {
  const sections: UpdateSection[] = []
  let current: UpdateSection | undefined
  const kindOf = (title: string): UpdateSection['kind'] =>
    /corre|arrum|consert|bug|fix/i.test(title) ? 'fix' : /novidad|novo|melhor|chegou|new|improv|feature/i.test(title) ? 'new' : 'other'
  for (const raw of (notes ?? '').split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const item = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line)
    if (item) {
      if (!current) sections.push((current = { kind: 'new', title: t('main.update.whatChanged'), items: [] }))
      current.items.push(item[1].trim())
    } else {
      const title = line.replace(/^#+\s*/, '').replace(/:$/, '')
      sections.push((current = { kind: kindOf(title), title, items: [] }))
    }
  }
  return sections.filter((section) => section.items.length)
}

function configure(): boolean {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.logger = { info: () => undefined, warn: (m: unknown) => writeLog('AVISO', 'Atualização:', m), error: (m: unknown) => writeLog('AVISO', 'Atualização:', m), debug: () => undefined }
  const url = testUrl()
  if (url) {
    autoUpdater.forceDevUpdateConfig = true
    autoUpdater.setFeedURL({ provider: 'generic', url })
    return true
  }
  // Rodando do código (npm run dev) não há o que atualizar
  return app.isPackaged
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([promise, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))])
}

// Versão portátil: só confere a última versão publicada e oferece abrir a página dela
async function checkPortable(): Promise<UpdateCheck> {
  try {
    const res = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`, { signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) })
    if (!res.ok) return { state: 'error', error: `HTTP ${res.status}` }
    const release = (await res.json()) as { tag_name?: string; html_url?: string }
    const version = String(release.tag_name ?? '').replace(/^v/, '')
    return version && isNewer(version, app.getVersion()) ? { state: 'available', version, url: release.html_url } : { state: 'current' }
  } catch (err) {
    return { state: 'error', error: (err as Error).message }
  }
}

// Confere se há versão nova (sem perguntar nada)
export async function checkForUpdate(): Promise<UpdateCheck> {
  if (isBeta) return { state: 'disabled' }
  if (isPortable() && !testUrl()) return checkPortable()
  if (!configure()) return { state: 'disabled' }
  try {
    const result = await withTimeout(autoUpdater.checkForUpdates(), CHECK_TIMEOUT_MS)
    if (!result) return { state: 'error', error: t('main.update.noResponse') }
    const version = result.updateInfo.version
    return isNewer(version, app.getVersion()) ? { state: 'available', version, notes: notesOf(result.updateInfo) } : { state: 'current' }
  } catch (err) {
    return { state: 'error', error: (err as Error).message }
  }
}

// Pergunta se quer atualizar; se sim, baixa (mostrando o progresso) e reinicia no instalador.
// Devolve true se o app vai fechar para instalar.
export async function offerUpdate(
  check: UpdateCheck,
  parent: BrowserWindow | null,
  progress: (text: string) => void
): Promise<boolean> {
  if (check.state !== 'available') return false
  const portable = isPortable() && !testUrl()
  const answer = process.env.SPACEPART_UPDATE_ANSWER
  // Tela própria (ver update-window.ts); SPACEPART_UPDATE_ANSWER responde sem mostrar nada
  const screen = answer
    ? undefined
    : new UpdateWindow({ version: check.version ?? '', current: app.getVersion(), sections: sectionsOf(check.notes), portable, parent })
  const choice = screen ? await screen.next() : answer === 'agora' ? 'agora' : 'depois'
  writeLog('INFO', `Atualização ${check.version} disponível: ${choice === 'agora' ? 'atualizar agora' : 'depois'}`)
  if (choice !== 'agora') {
    screen?.close()
    return false
  }
  if (portable) {
    screen?.close()
    if (check.url) void shell.openExternal(check.url)
    return false
  }
  try {
    autoUpdater.on('download-progress', (p) => {
      progress(t('main.update.downloadingPct', { pct: Math.round(p.percent) }))
      screen?.progress(t('main.update.downloading'), p.percent)
    })
    progress(t('main.update.downloading'))
    screen?.progress(t('main.update.downloading'), 0)
    await autoUpdater.downloadUpdate()
    progress(t('main.update.installing'))
    screen?.progress(t('main.update.installingReopen'))
    // Instalador silencioso, e o app reabre no fim
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
    return true
  } catch (err) {
    writeLog('AVISO', 'Falha ao baixar a atualização:', err)
    if (screen) {
      screen.error(t('main.update.downloadFailed', { error: (err as Error).message }))
      await screen.next()
      screen.close()
    }
    return false
  }
}
