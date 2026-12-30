import { useEffect } from 'react'
import { create } from 'zustand'
import { AGENT_LABELS, type AgentLimits } from '@shared/ipc'
import { t, localeOf } from '@shared/i18n'
import { notify, openSide, useShell } from './state'

// Limites dos planos: a leitura (só neste computador) e o aviso quando um deles está no fim

const POLL_MS = 30_000
const WARN = 80
const DANGER = 90
const SEEN = 'usage-alerts-seen'

export const toneOf = (percent: number): '' | 'cp-warn' | 'cp-error' => (percent >= DANGER ? 'cp-error' : percent >= WARN ? 'cp-warn' : '')

export function tokens(n: number): string {
  if (n >= 1_000_000) return t('panels.tokensMillion', { n: (n / 1_000_000).toLocaleString(localeOf(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
  return n >= 1000 ? t('panels.tokensThousand', { n: Math.round(n / 1000) }) : String(n)
}

export function resetsIn(at: number): string {
  const minutes = Math.max(1, Math.round((at - Date.now()) / 60_000))
  if (minutes < 60) return t('panels.resetsMin', { n: minutes })
  const hours = Math.round(minutes / 60)
  return hours < 48 ? t('panels.resetsHours', { n: hours }) : t('panels.resetsDays', { n: Math.round(hours / 24) })
}

// Cada janela avisa uma vez ao passar de 80% e outra de 90%, e de novo quando renova
function warn(limits: AgentLimits[]): void {
  let seen: string[] = []
  try {
    seen = JSON.parse(localStorage.getItem(SEEN) ?? '[]')
  } catch { /* começa de novo */ }
  for (const { kind, windows } of limits) {
    for (const { label, usedPercent, resetsAt } of windows) {
      if (usedPercent < WARN) continue
      const key = `${kind}:${label}:${usedPercent >= DANGER ? DANGER : WARN}:${resetsAt ? Math.round(resetsAt / 3_600_000) : 0}`
      if (seen.includes(key)) continue
      seen = [...seen, key].slice(-50)
      localStorage.setItem(SEEN, JSON.stringify(seen))
      if (useShell.getState().side === 'usage') continue
      const text = t('panels.limitAlert', { agent: AGENT_LABELS[kind], limit: label, n: Math.round(usedPercent) })
      notify({ from: 'app', text: resetsAt ? `${text}, ${resetsIn(resetsAt)}` : text, actions: [{ label: t('con.usage.see'), run: () => openSide('usage') }] })
    }
  }
}

export const useLimitList = create<{ list: AgentLimits[] }>(() => ({ list: [] }))

export function useLimits(): AgentLimits[] {
  const limits = useLimitList((s) => s.list)
  useEffect(() => {
    let alive = true
    const read = (): void => void window.spacepart.usage.limits().then((list) => {
      if (!alive) return
      useLimitList.setState({ list })
      warn(list)
    }, () => undefined)
    read()
    const timer = setInterval(read, POLL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])
  return limits
}
