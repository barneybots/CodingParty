import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { format } from 'node:util'
import { app } from 'electron'

// Registro de erros em %APPDATA%\CodingParty\logs\spacepart.log, para investigar problemas
// depois. Guarda também a versão anterior (spacepart.old.log) quando passa de 1 MB.

const MAX_BYTES = 1024 * 1024

export const logDir = (): string => join(app.getPath('userData'), 'logs')
const logFile = (): string => join(logDir(), 'spacepart.log')

export function writeLog(level: 'ERRO' | 'AVISO' | 'INFO', ...args: unknown[]): void {
  try {
    mkdirSync(logDir(), { recursive: true })
    if (existsSync(logFile()) && statSync(logFile()).size > MAX_BYTES) {
      renameSync(logFile(), join(logDir(), 'spacepart.old.log'))
    }
    appendFileSync(logFile(), `${new Date().toISOString()} [${level}] ${format(...args)}\n`, 'utf8')
  } catch {
    // Sem log não é motivo para derrubar o app
  }
}

// Passa console.error/warn e falhas não tratadas do processo principal para o log.
export function installLogging(): void {
  const original = { error: console.error, warn: console.warn }
  console.error = (...args: unknown[]) => {
    writeLog('ERRO', ...args)
    original.error(...args)
  }
  console.warn = (...args: unknown[]) => {
    writeLog('AVISO', ...args)
    original.warn(...args)
  }
  process.on('uncaughtException', (err) => writeLog('ERRO', 'Exceção não tratada:', err))
  process.on('unhandledRejection', (reason) => writeLog('ERRO', 'Promise rejeitada sem tratamento:', reason))
  app.on('render-process-gone', (_e, _wc, details) => writeLog('ERRO', 'A interface caiu:', details))
  app.on('child-process-gone', (_e, details) => writeLog('ERRO', 'Um processo do app caiu:', details))
  writeLog('INFO', `CodingParty ${app.getVersion()} iniciado`)
}
