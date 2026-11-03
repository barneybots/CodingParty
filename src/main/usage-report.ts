import { execFile } from 'node:child_process'
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import type { AgentLimits, LimitWindow, TokenTotals, UsageScan } from '@shared/ipc'

// Painel de uso: limites do plano e tokens gastos por agente. Lê só o que os agentes guardam neste
// computador: nunca credenciais, e nada sai daqui.
//
// Claude Code: a barra de status dele entrega os limites a `spacepart status-line`, que grava o
// último valor num arquivo (ver cli-setup). Codex: cada sessão registra os limites dele.
// OpenCode, Freebuff e ZCode não informam limite.

const SCAN_FRESH_MS = 60_000
const SCAN_TIMEOUT_MS = 60_000
const TAIL_BYTES = 256 * 1024

const WINDOW_NAMES: Record<number, string> = { 300: 'Sessão de 5 horas', 10080: 'Semana' }

export const limitsFile = (): string => join(app.getPath('userData'), 'limites-claude.json')

function usableWindow(label: string, used: unknown, resetsAtSeconds: unknown, now: number): LimitWindow | null {
  if (typeof used !== 'number') return null
  const resetsAt = typeof resetsAtSeconds === 'number' ? resetsAtSeconds * 1000 : undefined
  // Já renovou depois da última leitura: o valor antigo não vale mais
  if (resetsAt && resetsAt <= now) return null
  return { label, usedPercent: Math.max(0, Math.min(100, used)), resetsAt }
}

// A barra de status da pessoa, se ela já tiver uma: a dela é mantida, e aí não há como medir
export function hasOwnStatusLine(): boolean {
  try {
    const file = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json')
    return Boolean(JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')).statusLine)
  } catch {
    return false
  }
}

function claudeLimits(now: number): AgentLimits {
  const result: AgentLimits = { kind: 'claude', windows: [] }
  if (hasOwnStatusLine()) {
    result.note = 'Você usa uma barra de status própria no Claude Code, então o limite do plano não é medido aqui.'
    return result
  }
  try {
    const saved = JSON.parse(readFileSync(limitsFile(), 'utf8'))
    result.readAt = typeof saved.at === 'number' ? saved.at : undefined
    const windows = [
      usableWindow(WINDOW_NAMES[300], saved.five_hour?.used_percentage, saved.five_hour?.resets_at, now),
      usableWindow(WINDOW_NAMES[10080], saved.seven_day?.used_percentage, saved.seven_day?.resets_at, now)
    ]
    result.windows = windows.filter((w): w is LimitWindow => w !== null)
  } catch {
    // Ainda não houve leitura
  }
  if (!result.windows.length) result.note = 'O limite aparece depois da primeira resposta de um Claude Code aberto aqui.'
  return result
}

// Sessão mais nova do Codex: as pastas são ano/mês/dia, então basta descer pela maior
function newestCodexSession(dir: string): string | null {
  let current = dir
  for (let depth = 0; depth < 4; depth++) {
    const entries = readdirSync(current, { withFileTypes: true })
    const file = entries
      .filter((e) => e.isFile() && e.name.endsWith('.jsonl'))
      .map((e) => join(current, e.name))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
    if (file) return file
    const next = entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort()
      .at(-1)
    if (!next) return null
    current = join(current, next)
  }
  return null
}

function readTail(path: string): string {
  const size = statSync(path).size
  const start = Math.max(0, size - TAIL_BYTES)
  const fd = openSync(path, 'r')
  try {
    const buffer = Buffer.alloc(size - start)
    readSync(fd, buffer, 0, buffer.length, start)
    return buffer.toString('utf8')
  } finally {
    closeSync(fd)
  }
}

function codexLimits(now: number): AgentLimits {
  const result: AgentLimits = { kind: 'codex', windows: [] }
  try {
    const dir = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions')
    if (!existsSync(dir)) return result
    const session = newestCodexSession(dir)
    if (!session) return result
    const line = readTail(session)
      .split('\n')
      .reverse()
      .find((l) => l.includes('"rate_limits"') && l.includes('"used_percent"'))
    if (!line) return result
    const entry = JSON.parse(line)
    const limits = entry.payload?.rate_limits
    result.readAt = Date.parse(entry.timestamp) || undefined
    const name = (w?: { window_minutes?: number }): string => WINDOW_NAMES[w?.window_minutes ?? 0] ?? `Janela de ${w?.window_minutes ?? '?'} min`
    const windows = [limits?.primary, limits?.secondary].map((w) => usableWindow(name(w), w?.used_percent, w?.resets_at, now))
    result.windows = windows.filter((w): w is LimitWindow => w !== null)
    if (!result.windows.length) result.note = 'Os limites renovaram desde a última sessão; o valor novo aparece na próxima resposta do Codex.'
  } catch {
    // Formato desconhecido ou arquivo em uso: aparece sem limite
  }
  return result
}

export function readLimits(now = Date.now()): AgentLimits[] {
  return [claudeLimits(now), codexLimits(now)]
}

let lastScan: { at: number; result: UsageScan } | null = null
let scanning: Promise<UsageScan> | null = null

const validTotals = (value: unknown): TokenTotals | null => {
  const t = value as TokenTotals | null
  return t && typeof t.today === 'number' && typeof t.week === 'number' ? t : null
}

// Tokens por agente, num processo à parte: com históricos grandes a leitura demora, e aqui
// travaria o app inteiro. O resultado vale por um minuto; pedidos juntos fazem uma leitura só.
export function scanTokens(script: string, force = false): Promise<UsageScan> {
  if (scanning) return scanning
  if (!force && lastScan && Date.now() - lastScan.at < SCAN_FRESH_MS) return Promise.resolve(lastScan.result)
  scanning = new Promise<UsageScan>((resolve) => {
    execFile(
      process.execPath,
      [script],
      { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, timeout: SCAN_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        let result: UsageScan = {}
        try {
          if (error) throw error
          const parsed = JSON.parse(stdout)
          result = { claude: validTotals(parsed.claude), codex: validTotals(parsed.codex), opencode: validTotals(parsed.opencode) }
          lastScan = { at: Date.now(), result }
        } catch (err) {
          console.error('Falha ao somar os tokens dos agentes:', err)
        }
        resolve(result)
      }
    )
  }).finally(() => {
    scanning = null
  })
  return scanning
}
