import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { normalizePrefs, type Prefs } from '@shared/ipc'
import { isLang, languageFromLocale, setLanguage } from '@shared/i18n'

// Configurações do app em %APPDATA%\CodingParty\settings.json:
// workspace aberto por último, posição da janela e preferências.

export interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

interface AppSettings {
  closeChoiceSeen?: boolean
  currentWorkspace?: string
  window?: WindowState
  prefs?: Partial<Prefs>
}

const file = (): string => join(app.getPath('userData'), 'settings.json')

let cache: AppSettings | null = null

function read(): AppSettings {
  if (cache) return cache
  try {
    if (existsSync(file())) cache = JSON.parse(readFileSync(file(), 'utf8').replace(/^﻿/, '')) as AppSettings
  } catch (err) {
    console.error('settings.json ilegível, usando o padrão:', err)
  }
  return (cache ??= {})
}

function update(patch: Partial<AppSettings>): void {
  cache = { ...read(), ...patch }
  const tmp = file() + '.tmp'
  writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8')
  renameSync(tmp, file())
}

export const getCurrentWorkspaceId = (): string | undefined => read().currentWorkspace
export const getCloseChoiceSeen = (): boolean => read().closeChoiceSeen === true
export const setCloseChoiceSeen = (): void => update({ closeChoiceSeen: true })
export const setCurrentWorkspaceId = (id: string): void => update({ currentWorkspace: id })

export const getWindowState = (): WindowState | undefined => read().window
export const setWindowState = (window: WindowState): void => update({ window })

export const getPrefs = (): Prefs => normalizePrefs(read().prefs)
export function setPrefs(patch: Partial<Prefs>): Prefs {
  const prefs = { ...getPrefs(), ...patch }
  update({ prefs })
  if (patch.language) setLanguage(prefs.language)
  return prefs
}

// Idioma do processo principal (carregamento, bandeja, janelas de aviso). Chamar com o app pronto.
// Na primeira vez que o app abre, segue o idioma do Windows. Quem já usava o app antes de existir
// a escolha (preferências salvas sem idioma) continua em português.
export function initLanguage(): void {
  const saved = read().prefs
  if (!isLang(saved?.language)) setPrefs({ language: saved ? 'pt' : languageFromLocale(app.getLocale()) })
  setLanguage(getPrefs().language)
}
