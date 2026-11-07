import crypto from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import QRCode from 'qrcode'
import type { AgentKind, PhoneStatus } from '@shared/ipc'
import { PHONE_PAGE } from './phone-page'

// Celular na rede local: uma página que o celular abre pelo QR code, com os agentes rodando, a
// tela de cada um, uma caixa de mensagem e teclas rápidas (Enter, Esc, 1/2/3, setas, Ctrl+C).
// - Desligado por padrão; ligado, fica ligado até a pessoa desligar (inclusive ao reabrir o app).
// - Escuta só no endereço da rede local do PC (nada de 0.0.0.0).
// - O segredo vai no QR, depois do "#": o navegador nunca manda essa parte pela rede. Cada pedido
//   do celular é assinado com ele (HMAC-SHA256 com hora e número único), então quem escuta a rede
//   não consegue repetir nem forjar um pedido. As telas e mensagens passam sem criptografia na rede
//   local: o navegador do celular só libera a criptografia nativa em páginas HTTPS.
// - "Código novo" troca o segredo: os celulares pareados perdem o acesso.
// Ideia do Octo (github.com/lucasmarujo/octo, MIT).

export interface PhoneAgent {
  id: string
  title: string
  kind: AgentKind
  workspace: string
  state: 'working' | 'idle'
  reason?: 'waiting' | 'done'
}

export interface PhoneDeps {
  agents(): PhoneAgent[]
  screen(id: string, lines: number): string | undefined
  send(id: string, text: string): void
  write(id: string, data: string): void
}

const PORT = 47821
const MAX_BODY = 64 * 1024
const CLOCK_SKEW_MS = 120_000
const SEEN_MS = 30_000
const MAX_FAILURES = 20

// Teclas que o celular pode mandar (nada além disto chega cru ao terminal)
const KEYS: Record<string, string> = {
  enter: '\r',
  esc: '\x1b',
  tab: '\t',
  up: '\x1b[A',
  down: '\x1b[B',
  left: '\x1b[D',
  right: '\x1b[C',
  ctrlc: '\x03',
  '1': '1',
  '2': '2',
  '3': '3',
  y: 'y',
  n: 'n'
}

interface Config {
  enabled: boolean
  secret: string
}

// Endereço IPv4 da rede local (Wi-Fi ou cabo), preferindo as faixas privadas
export function lanAddress(): string | undefined {
  const all = Object.values(os.networkInterfaces())
    .flat()
    .filter((a): a is os.NetworkInterfaceInfo => Boolean(a) && a!.family === 'IPv4' && !a!.internal)
    .map((a) => a.address)
  const isPrivate = (ip: string): boolean => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
  return all.find(isPrivate) ?? all[0]
}

export function sign(secretHex: string, message: string): string {
  return crypto.createHmac('sha256', Buffer.from(secretHex, 'hex')).update(message, 'utf8').digest('hex')
}

export class PhoneBridge {
  private config: Config
  private server?: http.Server
  private address?: string
  private error?: string
  private nonces = new Map<string, number>()
  private clients = new Map<string, number>()
  private failures: number[] = []

  constructor(
    private file: string,
    private deps: PhoneDeps
  ) {
    this.config = { enabled: false, secret: crypto.randomBytes(32).toString('hex') }
    try {
      if (existsSync(file)) this.config = { ...this.config, ...JSON.parse(readFileSync(file, 'utf8')) }
    } catch {
      // arquivo ilegível: começa desligado, com segredo novo
    }
    if (!/^[0-9a-f]{64}$/.test(this.config.secret)) this.config.secret = crypto.randomBytes(32).toString('hex')
  }

  private save(): void {
    writeFileSync(this.file, JSON.stringify(this.config, null, 2), 'utf8')
  }

  async start(): Promise<void> {
    if (!this.config.enabled || this.server) return
    const host = lanAddress()
    if (!host) {
      this.error = 'Este computador não está numa rede local (Wi-Fi ou cabo).'
      return
    }
    const server = http.createServer((req, res) => void this.handle(req, res))
    await new Promise<void>((resolve) => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        this.error = err.code === 'EADDRINUSE' ? `A porta ${PORT} já está em uso por outro programa.` : err.message
        resolve()
      })
      server.listen(PORT, host, () => {
        this.server = server
        this.address = host
        this.error = undefined
        resolve()
      })
    })
  }

  stop(): void {
    this.server?.close()
    this.server = undefined
    this.address = undefined
  }

  async setEnabled(enabled: boolean): Promise<PhoneStatus> {
    this.config.enabled = enabled
    this.save()
    if (enabled) await this.start()
    else this.stop()
    return this.status()
  }

  // Código novo: os celulares já pareados perdem o acesso
  async renew(): Promise<PhoneStatus> {
    this.config.secret = crypto.randomBytes(32).toString('hex')
    this.save()
    this.nonces.clear()
    this.clients.clear()
    return this.status()
  }

  async status(): Promise<PhoneStatus> {
    const now = Date.now()
    const phones = [...this.clients.values()].filter((at) => now - at < SEEN_MS).length
    if (!this.config.enabled) return { enabled: false, phones: 0 }
    if (!this.server || !this.address) return { enabled: true, phones, error: this.error ?? 'Não foi possível ligar.' }
    const url = `http://${this.address}:${PORT}/#${this.config.secret}`
    const qr = await QRCode.toDataURL(url, { margin: 1, width: 240, errorCorrectionLevel: 'M' })
    return { enabled: true, url, shownUrl: `http://${this.address}:${PORT}`, qr, phones }
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (req.method === 'GET' && (req.url === '/' || req.url?.startsWith('/?'))) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:")
      res.end(PHONE_PAGE)
      return
    }
    if (req.method !== 'POST' || req.url !== '/api') {
      res.statusCode = 404
      res.end()
      return
    }
    const now = Date.now()
    this.failures = this.failures.filter((t) => now - t < 60_000)
    if (this.failures.length >= MAX_FAILURES) return this.reply(res, 429, { error: 'Muitas tentativas. Espere um minuto.' })

    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > MAX_BODY) return this.reply(res, 413, { error: 'Pedido grande demais.' })
    }
    const t = Number(req.headers['x-time'])
    const nonce = String(req.headers['x-nonce'] ?? '')
    const sig = String(req.headers['x-sig'] ?? '')
    const expected = sign(this.config.secret, `${t}.${nonce}.${body}`)
    const fresh = Number.isFinite(t) && Math.abs(now - t) < CLOCK_SKEW_MS
    const valid =
      fresh &&
      /^[0-9a-f]{16,64}$/.test(nonce) &&
      !this.nonces.has(nonce) &&
      sig.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    if (!valid) {
      this.failures.push(now)
      return this.reply(res, 401, { error: fresh ? 'Não pareado. Abra pelo QR code do CodingParty.' : 'O relógio do celular está diferente do PC.' })
    }
    this.nonces.set(nonce, now)
    for (const [n, at] of this.nonces) if (now - at > CLOCK_SKEW_MS * 2) this.nonces.delete(n)
    const client = String(req.headers['x-client'] ?? '').slice(0, 64)
    if (client) this.clients.set(client, now)

    let request: { op?: string; id?: string; text?: string; key?: string; lines?: number }
    try {
      request = JSON.parse(body)
    } catch {
      return this.reply(res, 400, { error: 'Pedido inválido.' })
    }
    const agents = this.deps.agents()
    const agent = request.id ? agents.find((a) => a.id === request.id) : undefined
    switch (request.op) {
      case 'list':
        return this.reply(res, 200, { agents })
      case 'screen':
        if (!agent) return this.reply(res, 404, { error: 'Esse agente não está rodando.' })
        return this.reply(res, 200, { agent, screen: this.deps.screen(agent.id, Math.min(150, Math.max(10, Number(request.lines) || 80))) ?? '' })
      case 'send': {
        const text = String(request.text ?? '').slice(0, 8000).trim()
        if (!agent || !text) return this.reply(res, 400, { error: 'Escolha um agente e escreva a mensagem.' })
        this.deps.send(agent.id, text)
        return this.reply(res, 200, { ok: true })
      }
      case 'key': {
        const data = KEYS[String(request.key)]
        if (!agent || !data) return this.reply(res, 400, { error: 'Tecla inválida.' })
        this.deps.write(agent.id, data)
        return this.reply(res, 200, { ok: true })
      }
      default:
        return this.reply(res, 400, { error: 'Pedido desconhecido.' })
    }
  }

  private reply(res: http.ServerResponse, code: number, data: unknown): void {
    res.statusCode = code
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(data))
  }
}
