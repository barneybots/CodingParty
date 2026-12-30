import { Unicode11Addon } from '@xterm/addon-unicode11'
import { Terminal, type IBuffer, type IBufferCell, type ITerminalAddon } from '@xterm/headless'

// Cópia da tela de um terminal, com o histórico, que existe com ou sem janela. Outros agentes leem
// por aqui, e uma aba que volta a aparecer recebe a tela pronta (snapshot) em vez da saída repetida.

// Mesmo tamanho do histórico da tela
export const SCROLLBACK = 10_000

// Não entram na lista de modos: a troca de tela e o modo de origem são tratados à parte, a largura
// de 132 colunas apagaria tudo e a pausa de desenho é momentânea
const SKIPPED_MODES = new Set([3, 6, 47, 1047, 1048, 1049, 2026])
const ALT_SCREEN_MODES = new Set([47, 1047, 1049])
// Também guardam (ligar) ou devolvem (desligar) o cursor e a cor
const CURSOR_MODES = new Set([1048, 1049])
const MAX_PEN = 60

type Params = (number | number[])[]

export class AgentScreen {
  private term: Terminal
  // O que o programa ligou e a biblioteca não conta: modos, área de rolagem, cor atual e cursor
  private modes = new Map<number, boolean>()
  private regions: Partial<Record<IBuffer['type'], [number, number]>> = {}
  private pen: string[] = []
  private cursorStyle?: number
  // Cursor e cor que o programa guardou para voltar depois (uma vaga em cada tela)
  private saved: Partial<Record<IBuffer['type'], { x: number; line: number; pen: string[] }>> = {}

  // onReply: respostas que um terminal dá a perguntas do programa (posição do cursor, tipo do terminal)
  constructor(cols: number, rows: number, onReply: (data: string) => void) {
    this.term = new Terminal({ cols, rows, scrollback: SCROLLBACK, allowProposedApi: true })
    // Emojis ocupam duas colunas, como na tela; sem isso o texto sairia do lugar
    this.term.loadAddon(new Unicode11Addon() as unknown as ITerminalAddon)
    this.term.unicode.activeVersion = '11'
    this.term.onData(onReply)
    const { parser } = this.term
    parser.registerCsiHandler({ prefix: '?', final: 'h' }, (params) => this.setModes(params, true))
    parser.registerCsiHandler({ prefix: '?', final: 'l' }, (params) => this.setModes(params, false))
    parser.registerCsiHandler({ final: 'm' }, (params) => this.setPen(params))
    parser.registerCsiHandler({ final: 'r' }, ([top, bottom]) => {
      this.regions[this.term.buffer.active.type] = [Number(top) || 1, Number(bottom) || this.term.rows]
      return false
    })
    parser.registerCsiHandler({ intermediates: ' ', final: 'q' }, ([style]) => {
      this.cursorStyle = Number(style) || 0
      return false
    })
    parser.registerCsiHandler({ intermediates: '!', final: 'p' }, () => {
      this.modes.delete(25)
      this.regions = {}
      this.pen = []
      return false
    })
    parser.registerEscHandler({ final: '7' }, () => this.saveCursor())
    parser.registerCsiHandler({ final: 's' }, () => this.saveCursor())
    parser.registerEscHandler({ final: '8' }, () => this.restoreCursor())
    parser.registerCsiHandler({ final: 'u' }, () => this.restoreCursor())
    parser.registerEscHandler({ final: 'c' }, () => {
      this.modes.clear()
      this.saved = {}
      this.regions = {}
      this.pen = []
      this.cursorStyle = undefined
      return false
    })
  }

  // done: chamado quando este pedaço já está na tela
  write(data: string, done?: () => void): void {
    this.term.write(data, done)
  }

  resize(cols: number, rows: number): void {
    if (cols === this.term.cols && rows === this.term.rows) return
    this.regions = {}
    this.term.resize(cols, rows)
  }

  dispose(): void {
    this.term.dispose()
  }

  // Últimas linhas com texto, sem cores
  lastLines(max: number): string {
    const buffer = this.term.buffer.active
    const lines: string[] = []
    for (let y = buffer.length - 1; y >= 0 && lines.length < max; y--) {
      const text = buffer.getLine(y)?.translateToString(true) ?? ''
      if (lines.length || text.trim()) lines.push(text)
    }
    return lines.reverse().join('\n')
  }

  // Texto que, escrito num terminal do mesmo tamanho, deixa a tela igual a esta: histórico, cores,
  // cursor e modos. Começa limpando o que houver lá.
  snapshot(): string {
    const { active, normal, alternate } = this.term.buffer
    // ?2026: a tela só redesenha no fim, sem piscar
    const out = ['\x1bc\x1b[?2026h', this.content(normal), this.savedCursor(normal), this.cursorAt(normal)]
    if (active.type === 'alternate') out.push('\x1b[?1047h\x1b[H', this.content(alternate), this.savedCursor(alternate))
    const { applicationKeypadMode, insertMode } = this.term.modes
    if (applicationKeypadMode) out.push('\x1b=')
    if (insertMode) out.push('\x1b[4h')
    for (const [mode, on] of this.modes) out.push(`\x1b[?${mode}${on ? 'h' : 'l'}`)
    if (this.cursorStyle !== undefined) out.push(`\x1b[${this.cursorStyle} q`)
    const region = this.regions[active.type]
    if (region) out.push(`\x1b[${region[0]};${region[1]}r`)
    out.push(this.cursorAt(active), penOf(this.pen), '\x1b[?2026l')
    return out.join('')
  }

  private setModes(params: Params, on: boolean): boolean {
    for (const mode of params) {
      if (typeof mode !== 'number') continue
      if (CURSOR_MODES.has(mode)) {
        if (on) this.saveCursor()
        else this.restoreCursor(mode === 1049 ? 'normal' : undefined)
      }
      // A tela cheia começa sem área de rolagem (pedir de novo, já estando nela, não muda nada)
      if (ALT_SCREEN_MODES.has(mode) && !(on && this.term.buffer.active.type === 'alternate')) delete this.regions.alternate
      if (!SKIPPED_MODES.has(mode)) {
        // Volta para o fim da lista: a ordem importa (um modo de mouse troca o outro)
        this.modes.delete(mode)
        this.modes.set(mode, on)
      }
    }
    return false
  }

  private saveCursor(): boolean {
    const { type, cursorX, cursorY, baseY } = this.term.buffer.active
    this.saved[type] = { x: cursorX, line: baseY + cursorY, pen: [...this.pen] }
    return false
  }

  private restoreCursor(type = this.term.buffer.active.type): boolean {
    this.pen = [...(this.saved[type]?.pen ?? [])]
    return false
  }

  private savedCursor(buffer: IBuffer): string {
    const saved = this.saved[buffer.type]
    if (!saved) return ''
    return `${this.cursorAt(buffer, saved.x, Math.max(0, saved.line - buffer.baseY))}${penOf(saved.pen)}\x1b7\x1b[0m`
  }

  // Guarda as cores ligadas desde a última vez que o programa voltou ao normal
  private setPen(params: Params): boolean {
    let from = 0
    for (let i = 0; i < params.length; i++) {
      const code = params[i]
      if (code === 0) from = i + 1
      // 38;5;n e 38;2;r;g;b: os números seguintes são a cor
      else if ((code === 38 || code === 48 || code === 58) && typeof params[i + 1] === 'number') i += params[i + 1] === 2 ? 4 : 2
    }
    if (from > 0 || !params.length) this.pen = []
    let sgr = ''
    for (const code of params.slice(from)) {
      if (typeof code === 'number') sgr += `${sgr && ';'}${code}`
      else sgr += `:${code.map((n) => (n < 0 ? '' : n)).join(':')}`
    }
    if (sgr) this.pen.push(sgr)
    if (this.pen.length > MAX_PEN) this.pen.shift()
    return false
  }

  private cursorAt(buffer: IBuffer, cursorX = buffer.cursorX, cursorY = buffer.cursorY): string {
    const { cols } = this.term
    if (cursorX < cols) return `\x1b[${cursorY + 1};${cursorX + 1}H`
    // Logo depois da última coluna: só se chega lá escrevendo nela (a próxima letra desce de linha)
    const line = buffer.getLine(buffer.baseY + cursorY)
    const x = line?.getCell(cols - 1)?.getWidth() === 0 ? cols - 2 : cols - 1
    const cell = line?.getCell(x)
    return `\x1b[${cursorY + 1};${x + 1}H\x1b[0;${cell ? styleOf(cell) : ''}m${cell?.getChars() || ' '}\x1b[0m`
  }

  private content(buffer: IBuffer): string {
    const { cols } = this.term
    const cell = buffer.getNullCell()
    const out: string[] = []
    let style = ''
    for (let y = 0; y < buffer.length; y++) {
      const line = buffer.getLine(y)
      if (!line) continue
      const next = buffer.getLine(y + 1)
      const wraps = next?.isWrapped === true
      if (y > 0 && !line.isWrapped) {
        // Uma linha nova herdaria a cor de fundo
        if (style) out.push('\x1b[0m')
        style = ''
        out.push('\r\n')
      }
      // Lugares vazios no fim da linha só contam se a linha continua na de baixo
      let blanks = 0
      let wide = false
      for (let x = 0; x < cols; x++) {
        line.getCell(x, cell)
        const width = cell.getWidth()
        if (width === 0 && wide) {
          wide = false
          continue
        }
        wide = width === 2
        // Metade que sobrou de um caractere largo apagado: vale como lugar vazio
        const chars = width === 0 ? '' : cell.getChars()
        const now = width === 0 ? '' : styleOf(cell)
        if (!chars && !now) {
          blanks++
          continue
        }
        if (blanks) {
          out.push(style ? '\x1b[0m' : '', ' '.repeat(blanks))
          style = ''
          blanks = 0
        }
        if (now !== style) {
          out.push(now ? `\x1b[0;${now}m` : '\x1b[0m')
          style = now
        }
        out.push(chars || ' ')
      }
      // Um caractere largo que não coube deixa a última coluna vazia e desce sozinho
      if (wraps && blanks === 1 && next.getCell(0, cell)?.getWidth() === 2) blanks = 0
      // Vazia, mas continuação da de cima: sem escrever algo, o cursor não desceria até ela
      const fill = wraps ? blanks : line.isWrapped && blanks === cols ? 1 : 0
      if (fill) {
        out.push(style ? '\x1b[0m' : '', ' '.repeat(fill))
        style = ''
      } else if (line.isWrapped && blanks) {
        // Descer de linha no rodapé pinta a linha nova com a cor de fundo do momento
        out.push('\x1b[0m\x1b[K')
        style = ''
      }
    }
    if (style) out.push('\x1b[0m')
    return out.join('')
  }
}

const penOf = (pen: string[]): string => pen.map((sgr) => `\x1b[${sgr}m`).join('')

function styleOf(cell: IBufferCell): string {
  if (cell.isAttributeDefault()) return ''
  const codes: (number | string)[] = []
  if (cell.isBold()) codes.push(1)
  if (cell.isDim()) codes.push(2)
  if (cell.isItalic()) codes.push(3)
  if (cell.isUnderline()) codes.push(4)
  if (cell.isBlink()) codes.push(5)
  if (cell.isInverse()) codes.push(7)
  if (cell.isInvisible()) codes.push(8)
  if (cell.isStrikethrough()) codes.push(9)
  if (cell.isOverline()) codes.push(53)
  if (cell.isFgRGB()) codes.push(38, 2, rgb(cell.getFgColor()))
  else if (cell.isFgPalette()) codes.push(palette(cell.getFgColor(), cell.getFgColorMode(), 30))
  if (cell.isBgRGB()) codes.push(48, 2, rgb(cell.getBgColor()))
  else if (cell.isBgPalette()) codes.push(palette(cell.getBgColor(), cell.getBgColorMode(), 40))
  return codes.join(';')
}

const rgb = (color: number): string => `${(color >> 16) & 255};${(color >> 8) & 255};${color & 255}`

// As 16 cores básicas (31, 94…) e a paleta de 256 (38;5;n) são coisas diferentes para o xterm
const BASIC_COLORS = 0x1000000
const palette = (color: number, mode: number, base: 30 | 40): string | number =>
  mode !== BASIC_COLORS ? `${base + 8};5;${color}` : color < 8 ? base + color : base + 52 + color
