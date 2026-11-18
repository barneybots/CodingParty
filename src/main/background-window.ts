import { dialog, Menu, nativeImage, Tray, type BrowserWindow, type MessageBoxOptions } from 'electron'
import { getCloseChoiceSeen, setCloseChoiceSeen } from './app-settings'

const QUIT = 'Parar tudo e sair'

interface OpenWork {
  agents: number
  shells: number
  otherWork: boolean
}

export class BackgroundWindow {
  private tray?: Tray
  private attentionCount = 0
  private asking = false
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

  private updateMenu(): void {
    if (!this.tray) return
    const count = this.attentionCount
    const label = count === 1 ? '1 pendência' : `${count} pendências`
    this.tray.setToolTip(count ? `CodingParty · ${label}` : 'CodingParty')
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir CodingParty', click: this.showWindow },
      { label: count ? `Ver pendências (${count})` : 'Ver pendências', click: this.openAttention ?? this.showWindow },
      { type: 'separator' },
      { label: QUIT, click: () => void this.requestQuit() }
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
        title: 'Fechar o CodingParty',
        message: 'Como você quer fechar o CodingParty?',
        detail: `${this.describeWork(work)}\n\nVocê pode manter o trabalho em segundo plano e reabrir a janela pelo ícone perto do relógio.`,
        buttons: ['Manter em segundo plano', QUIT, 'Voltar'],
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
        this.quit()
        return
      }
    }

    if (this.tray) this.getWindow()?.hide()
  }

  async requestQuit(): Promise<void> {
    if (this.asking) return
    const work = this.openWork()
    if (this.hasWork(work)) {
      const choice = await this.ask({
        type: 'question',
        title: QUIT,
        message: 'Encerrar o CodingParty e o trabalho em andamento?',
        detail: `${this.describeWork(work)}\n\nAs sessões serão encerradas. Ao voltar, você pode escolher quais recarregar.`,
        buttons: ['Voltar', QUIT],
        defaultId: 0,
        cancelId: 0
      })
      if (choice !== 1) return
    }
    this.quit()
  }

  private hasWork({ agents, shells, otherWork }: OpenWork): boolean {
    return agents > 0 || shells > 0 || otherWork
  }

  private describeWork({ agents, shells, otherWork }: OpenWork): string {
    const count = `${agents} ${agents === 1 ? 'agente' : 'agentes'} e ${shells} ${shells === 1 ? 'terminal' : 'terminais'} de shell abertos.`
    return otherWork ? `${count} Há operações em segundo plano.` : count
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
