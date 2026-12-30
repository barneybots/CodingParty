import { dialog, Menu, nativeImage, Tray, type BrowserWindow, type MessageBoxOptions } from 'electron'
import { t, tn } from '@shared/i18n'
import { getCloseChoiceSeen, setCloseChoiceSeen } from './app-settings'

// Lido na hora: o idioma pode mudar com o app aberto
const quitLabel = (): string => t('main.tray.quit')

interface OpenWork {
  agents: number
  shells: number
  otherWork: boolean
}

export class BackgroundWindow {
  private tray?: Tray
  private attentionCount = 0
  private asking = false
  // Espera a tela "desligar" antes de a janela sumir
  leave?: () => Promise<void>
  // Mostra a pergunta no próprio app; undefined quando a interface não pode mostrar
  askInApp?: (options: { title: string; message: string; detail?: string; buttons: string[]; defaultId: number; cancelId: number }) => Promise<number | undefined>

  constructor(
    private readonly getWindow: () => BrowserWindow | null,
    private readonly showWindow: () => void,
    private readonly openWork: () => OpenWork,
    private readonly quit: () => void,
    private readonly openAttention?: () => void
  ) {}

  start(iconPath: string): void {
    try {
      const icon = nativeImage.createFromPath(iconPath)
      if (icon.isEmpty()) throw new Error('Ícone da bandeja não encontrado.')
      this.tray = new Tray(icon)
      this.updateMenu()
      this.tray.on('click', this.showWindow)
      this.tray.on('double-click', this.showWindow)
    } catch (err) {
      this.stop()
      console.error('Falha ao criar o ícone do CodingParty na bandeja:', err)
    }
  }

  stop(): void {
    this.tray?.destroy()
    this.tray = undefined
  }

  get canHide(): boolean {
    return Boolean(this.tray)
  }

  setAttentionCount(count: number): void {
    if (count === this.attentionCount) return
    this.attentionCount = count
    this.updateMenu()
  }

  // Também chamado quando o idioma muda, para o menu da bandeja trocar sem reiniciar
  updateMenu(): void {
    if (!this.tray) return
    const count = this.attentionCount
    this.tray.setToolTip(count ? `CodingParty · ${tn('main.tray.pending', count)}` : 'CodingParty')
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: t('main.tray.open'), click: this.showWindow },
      { label: count ? t('main.tray.showPendingCount', { n: count }) : t('main.tray.showPending'), click: this.openAttention ?? this.showWindow },
      { type: 'separator' },
      { label: quitLabel(), click: () => void this.requestQuit() }
    ]))
  }

  async closeWindow(): Promise<void> {
    if (this.asking) return
    if (!this.tray) {
      await this.requestQuit()
      return
    }

    const work = this.openWork()
    if (this.hasWork(work) && !getCloseChoiceSeen()) {
      const choice = await this.ask({
        type: 'question',
        title: t('main.close.title'),
        message: t('main.close.message'),
        detail: t('main.close.detail', { work: this.describeWork(work) }),
        buttons: [t('main.close.keep'), quitLabel(), t('common.back')],
        defaultId: 0,
        cancelId: 2
      })
      if (choice !== 0 && choice !== 1) return
      try {
        setCloseChoiceSeen()
      } catch (err) {
        console.error('Falha ao salvar a escolha de fechamento:', err)
      }
      if (choice === 1) {
        await this.leaveAndQuit()
        return
      }
    }

    await this.leave?.()
    if (this.tray) this.getWindow()?.hide()
  }

  async requestQuit(): Promise<void> {
    if (this.asking) return
    const work = this.openWork()
    if (this.hasWork(work)) {
      const choice = await this.ask({
        type: 'question',
        title: quitLabel(),
        message: t('main.quit.message'),
        detail: t('main.quit.detail', { work: this.describeWork(work) }),
        buttons: [t('common.back'), quitLabel()],
        defaultId: 0,
        cancelId: 0
      })
      if (choice !== 1) return
    }
    await this.leaveAndQuit()
  }

  private async leaveAndQuit(): Promise<void> {
    await this.leave?.()
    this.quit()
  }

  private hasWork({ agents, shells, otherWork }: OpenWork): boolean {
    return agents > 0 || shells > 0 || otherWork
  }

  private describeWork({ agents, shells, otherWork }: OpenWork): string {
    const count = t('main.work.open', { agents: tn('common.agentCount', agents), shells: tn('main.work.shells', shells) })
    return otherWork ? t('main.work.background', { count }) : count
  }

  private async ask(options: MessageBoxOptions): Promise<number> {
    this.asking = true
    try {
      const win = this.getWindow()
      if (win?.isVisible() && this.askInApp) {
        const choice = await this.askInApp({
          title: options.title ?? 'CodingParty', message: options.message, detail: options.detail,
          buttons: options.buttons ?? ['OK'], defaultId: options.defaultId ?? 0, cancelId: options.cancelId ?? 0
        })
        if (choice !== undefined) return choice
      }
      const result = win?.isVisible() ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
      return result.response
    } catch (err) {
      console.error('Falha ao abrir o diálogo de fechamento:', err)
      return options.cancelId ?? 0
    } finally {
      this.asking = false
    }
  }
}
