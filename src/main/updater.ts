import { app, dialog, shell, type BrowserWindow } from 'electron'
import electronUpdater, { type UpdateInfo } from 'electron-updater'
import { RELEASES_REPO, type UpdateCheck } from '@shared/ipc'
import { writeLog } from './log'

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
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 1200)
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
  if (isPortable() && !testUrl()) return checkPortable()
  if (!configure()) return { state: 'disabled' }
  try {
    const result = await withTimeout(autoUpdater.checkForUpdates(), CHECK_TIMEOUT_MS)
    if (!result) return { state: 'error', error: 'sem resposta (sem internet?)' }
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
  const options = {
    type: 'info' as const,
    title: 'Atualização do CodingParty',
    message: `O CodingParty ${check.version} está disponível (você tem o ${app.getVersion()}).`,
    detail: portable
      ? 'A versão portátil não se atualiza sozinha: baixe a nova na página de versões.'
      : `${check.notes ? `O que mudou:\n${check.notes}\n\n` : ''}A atualização leva menos de um minuto e o app reabre sozinho.`,
    buttons: portable ? ['Abrir a página', 'Depois'] : ['Atualizar agora', 'Depois'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  }
  const choice = answer
    ? answer === 'agora'
      ? 0
      : 1
    : (parent && !parent.isDestroyed() ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)).response
  writeLog('INFO', `Atualização ${check.version} disponível: ${choice === 0 ? 'atualizar agora' : 'depois'}`)
  if (choice !== 0) return false
  if (portable) {
    if (check.url) void shell.openExternal(check.url)
    return false
  }
  try {
    autoUpdater.on('download-progress', (p) => progress(`Baixando a atualização… ${Math.round(p.percent)}%`))
    progress('Baixando a atualização…')
    await autoUpdater.downloadUpdate()
    progress('Instalando a atualização…')
    // Instalador silencioso, e o app reabre no fim
    setImmediate(() => autoUpdater.quitAndInstall(true, true))
    return true
  } catch (err) {
    writeLog('AVISO', 'Falha ao baixar a atualização:', err)
    await dialog.showMessageBox({
      type: 'warning',
      title: 'Atualização do CodingParty',
      message: 'Não deu para baixar a atualização agora.',
      detail: `${(err as Error).message}\n\nO CodingParty abre na versão atual; dá para tentar de novo em Configurações → Sobre.`
    })
    return false
  }
}
