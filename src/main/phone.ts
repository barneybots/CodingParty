import crypto from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import QRCode from 'qrcode'
import type { AgentKind, AttentionItem, DeliveryDiff, GitDelivery, PhoneDeviceAction, PhonePermissions, PhoneStatus } from '@shared/ipc'
import type { Ask, AskAnswer } from '@shared/work'
import { t } from '@shared/i18n'
import { isBeta } from './beta'
import { phonePage } from './phone-page'

// Cada QR carrega uma credencial revogável para um celular. A rede local usa HTTP.
export interface PhoneAgent {
  id: string
  title: string
  kind: AgentKind
  workspace: string
  state: 'working' | 'idle'
  reason?: 'waiting' | 'done'
}

export interface PhoneReview {
  diff: DeliveryDiff
  test?: NonNullable<GitDelivery['test']>['state']
  requiresTest: boolean
}

export interface PhoneDeps {
  agents(): PhoneAgent[]
  items(): (AttentionItem & { project: string })[]
  screen(id: string, lines: number): string | undefined
  send(id: string, text: string): Promise<boolean>
  interrupt(id: string): void
  asks(): Ask[]
  answer(id: string, answer: AskAnswer): void
  review(id: string, receipt: string): Promise<PhoneReview>
  approve(id: string, receipt: string, device: string): Promise<void>
}

const PORT = isBeta ? 47822 : 47821
const MAX_BODY = 64 * 1024
const CLOCK_SKEW_MS = 120_000
const SEEN_MS = 30_000
const MAX_FAILURES = 20
const DEVICE_ID = /^[0-9a-f]{24}$/
const SECRET = /^[0-9a-f]{64}$/
const READ_ONLY: PhonePermissions = { answer: false, send: false, approve: false, interrupt: false }

interface Credential {
  id: string
  name: string
  secret: string
  permissions: PhonePermissions
}

interface Config {
  enabled: boolean
  devices: Credential[]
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
  // Lido na hora (no idioma atual) quando o status é pedido
  private error?: () => string
  private nonces = new Map<string, number>()
  private clients = new Map<string, number>()
  private failures: number[] = []
  private pairing?: string

  constructor(
    private file: string,
    private deps: PhoneDeps
  ) {
    this.config = { enabled: false, devices: [] }
    try {
      if (existsSync(file)) {
        const saved: Partial<Config> = JSON.parse(readFileSync(file, 'utf8'))
        this.config = { enabled: saved.enabled === true, devices: (Array.isArray(saved.devices) ? saved.devices : []).filter((item) =>
          item && DEVICE_ID.test(item.id) && SECRET.test(item.secret) && typeof item.name === 'string').map((item) => ({
            id: item.id, name: item.name, secret: item.secret, permissions: {
              answer: item.permissions?.answer === true, send: item.permissions?.send === true, approve: item.permissions?.approve === true, interrupt: item.permissions?.interrupt === true
            }
          })) }
      }
    } catch {
      // Mantém a configuração inicial se o arquivo estiver ilegível.
    }
  }

  private save(next: Config): void {
    const tmp = this.file + '.tmp'
    writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8')
    renameSync(tmp, this.file)
    this.config = next
  }

  async start(): Promise<void> {
    if (!this.config.enabled || this.server) return
    const host = lanAddress()
    if (!host) {
      this.error = () => t('backend.phone.noLan')
      return
    }
    const server = http.createServer((req, res) => {
      void this.handle(req, res).catch((error) => {
        if (!res.headersSent && !res.destroyed) this.reply(res, 409, { error: error instanceof Error ? error.message : t('backend.phone.actionFailed') })
      })
    })
    await new Promise<void>((resolve) => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        this.error = err.code === 'EADDRINUSE' ? () => t('backend.phone.portInUse', { port: PORT }) : () => err.message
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
    this.save({ ...this.config, enabled })
    if (enabled) await this.start()
    else {
      this.pairing = undefined
      this.clients.clear()
      this.stop()
    }
    return this.status()
  }

  async device(action: PhoneDeviceAction): Promise<PhoneStatus> {
    const devices = this.config.devices
    if (action.type === 'add') {
      if (!this.server || !this.config.enabled) throw new Error(t('backend.phone.enableFirst'))
      const name = typeof action.name === 'string' ? action.name.trim().slice(0, 80) : ''
      if (!name) throw new Error(t('backend.phone.needName'))
      const device = { id: crypto.randomBytes(12).toString('hex'), name, secret: crypto.randomBytes(32).toString('hex'), permissions: { ...READ_ONLY } }
      this.save({ ...this.config, devices: [...devices, device] })
      this.pairing = device.id
    } else if (action.type === 'permissions') {
      const permissions = action.permissions
      this.save({ ...this.config, devices: devices.map((item) => item.id === action.id ? { ...item, permissions: {
        answer: permissions?.answer === true, send: permissions?.send === true, approve: permissions?.approve === true, interrupt: permissions?.interrupt === true
      } } : item) })
    } else if (action.type === 'revoke') {
      this.save({ ...this.config, devices: devices.filter((item) => item.id !== action.id) })
      if (this.pairing === action.id) this.pairing = undefined
      this.clients.delete(action.id)
    } else throw new Error(t('backend.phone.badAction'))
    return this.status()
  }

  async status(): Promise<PhoneStatus> {
    const now = Date.now()
    const devices = this.config.devices.map(({ id, name, permissions }) => ({
      id, name, permissions, connected: this.config.enabled && now - (this.clients.get(id) ?? 0) < SEEN_MS
    }))
    const phones = devices.filter((device) => device.connected).length
    if (!this.config.enabled) return { enabled: false, phones: 0, devices }
    if (!this.server || !this.address) return { enabled: true, phones, devices, error: this.error?.() ?? t('backend.phone.couldNotStart') }
    const shownUrl = `http://${this.address}:${PORT}`
    const pending = this.config.devices.find((item) => item.id === this.pairing)
    if (!pending) return { enabled: true, shownUrl, phones, devices }
    const url = shownUrl + '/#' + pending.id + '.' + pending.secret
    const qr = await QRCode.toDataURL(url, { margin: 1, width: 240, errorCorrectionLevel: 'M' })
    return { enabled: true, url, shownUrl, qr, pairing: pending.id, phones, devices }
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (req.method === 'GET' && (req.url === '/' || req.url?.startsWith('/?'))) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:")
      res.end(phonePage())
      return
    }
    if (req.method !== 'POST' || req.url !== '/api') {
      res.statusCode = 404
      res.end()
      return
    }
    const now = Date.now()
    this.failures = this.failures.filter((t) => now - t < 60_000)
    req.setEncoding('utf8')
    let body = ''
    let size = 0
    for await (const chunk of req) {
      size += Buffer.byteLength(chunk)
      if (size > MAX_BODY) return this.reply(res, 413, { error: t('backend.phone.tooLarge') })
      body += chunk
    }
    const time = Number(req.headers['x-time'])
    const nonce = String(req.headers['x-nonce'] ?? '')
    const sig = String(req.headers['x-sig'] ?? '')
    const id = String(req.headers['x-device'] ?? '')
    const device = this.config.enabled && DEVICE_ID.test(id) ? this.config.devices.find((item) => item.id === id) : undefined
    const fresh = Number.isFinite(time) && Math.abs(now - time) < CLOCK_SKEW_MS
    const nonceKey = id + ':' + nonce
    const valid = device && fresh && /^[0-9a-f]{16,64}$/.test(nonce) && SECRET.test(sig) &&
      !this.nonces.has(nonceKey) && crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(sign(device.secret, `${id}.${time}.${nonce}.${body}`), 'hex'))
    if (!valid || !device) {
      if (this.failures.length >= MAX_FAILURES) return this.reply(res, 429, { error: t('backend.phone.tooMany') })
      this.failures.push(now)
      return this.reply(res, 401, { error: fresh ? t('backend.phone.noAccess') : t('backend.phone.clock') })
    }
    this.nonces.set(nonceKey, now)
    for (const [key, at] of this.nonces) if (now - at > CLOCK_SKEW_MS * 2) this.nonces.delete(key)
    this.clients.set(id, now)
    if (this.pairing === id) this.pairing = undefined

    let request: { op?: string; id?: string; text?: string; lines?: number; receipt?: string; allow?: boolean; reason?: string; answers?: Record<string, unknown> }
    try {
      request = JSON.parse(body)
      if (!request || typeof request !== 'object') throw new Error()
    } catch {
      return this.reply(res, 400, { error: t('backend.phone.invalid') })
    }
    const agents = this.deps.agents()
    const agent = request.id ? agents.find((a) => a.id === request.id) : undefined
    const allowed = device.permissions
    const denied = (): void => this.reply(res, 403, { error: t('backend.phone.denied') })
    switch (request.op) {
      case 'list':
        return this.reply(res, 200, { agents, items: this.deps.items(), asks: this.deps.asks(), permissions: allowed })
      case 'screen':
        if (!agent) return this.reply(res, 404, { error: t('backend.phone.notRunning') })
        return this.reply(res, 200, { agent, permissions: allowed, asks: this.deps.asks().filter((ask) => ask.agentId === agent.id), screen: this.deps.screen(agent.id, Math.min(150, Math.max(10, Number(request.lines) || 80))) ?? '' })
      case 'send': {
        if (!allowed.send) return denied()
        const text = typeof request.text === 'string' ? request.text.slice(0, 8000).trim() : ''
        if (!agent || !text) return this.reply(res, 400, { error: t('backend.phone.needAgentText') })
        if (!await this.deps.send(agent.id, text)) {
          return this.reply(res, 409, { error: t('backend.phone.busy') })
        }
        return this.reply(res, 200, { ok: true })
      }
      case 'answer': {
        if (!allowed.answer) return denied()
        const ask = this.deps.asks().find((one) => one.id === request.id)
        if (!ask || typeof request.allow !== 'boolean') return this.reply(res, 409, { error: t('backend.phone.answered') })
        // Do celular vale só esta vez: "sempre" fica no computador
        const answers = Object.fromEntries((ask.questions ?? []).map(({ key }) => {
          const given = request.answers?.[key]
          return [key, (Array.isArray(given) ? given : []).filter((one): one is string => typeof one === 'string').map((one) => one.slice(0, 2000)).slice(0, 20)]
        }))
        if (request.allow && ask.questions?.some(({ key }) => !answers[key].length)) return this.reply(res, 400, { error: t('backend.phone.needAnswer') })
        this.deps.answer(ask.id, { allow: request.allow, reason: typeof request.reason === 'string' ? request.reason.slice(0, 2000).trim() || undefined : undefined, answers: ask.questions ? answers : undefined })
        return this.reply(res, 200, { ok: true })
      }
      case 'interrupt':
        if (!allowed.interrupt) return denied()
        if (!agent) return this.reply(res, 404, { error: t('backend.phone.notRunning') })
        this.deps.interrupt(agent.id)
        return this.reply(res, 200, { ok: true })
      case 'review':
      case 'approve':
        if (request.op === 'approve' && !allowed.approve) return denied()
        if (typeof request.id !== 'string' || typeof request.receipt !== 'string') return this.reply(res, 400, { error: t('backend.phone.selectReview') })
        if (request.op === 'review') return this.reply(res, 200, await this.deps.review(request.id, request.receipt))
        await this.deps.approve(request.id, request.receipt, device.name)
        return this.reply(res, 200, { ok: true })
      default:
        return this.reply(res, 400, { error: t('backend.phone.unknown') })
    }
  }

  private reply(res: http.ServerResponse, code: number, data: unknown): void {
    res.statusCode = code
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(data))
  }
}
