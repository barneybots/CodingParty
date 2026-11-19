import { existsSync, readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { ROUTINE_MAX_INTERVAL, ROUTINE_MIN_INTERVAL, routineSteps, type Routine, type RoutineFired } from '@shared/ipc'
import { t } from '@shared/i18n'

// Rotinas: prompts mandados a um agente de tempos em tempos, em %APPDATA%\CodingParty\rotinas.json.
// Só rodam com o app aberto e com o agente rodando; um agente ocupado não é interrompido.

const TICK_MS = 15_000
const MINUTE = 60_000
// O agente não reagiu ao passo: segue para o próximo em vez de ficar parado para sempre
const STEP_NO_REACTION_MS = 2 * MINUTE
// Um passo que nunca termina encerra a cadeia
const STEP_LIMIT_MS = 30 * MINUTE

interface Deps {
  isRunning(id: string): boolean
  isWorking(id: string): boolean
  submit(id: string, text: string): Promise<void>
  changed(list: Routine[]): void
  fired(event: RoutineFired): void
}

// Passos que ainda faltam de uma rotina que está rodando num agente
interface Chain {
  routineId: string
  rest: string[]
  sawWork: boolean
  stepAt: number
}

const file = (): string => join(app.getPath('userData'), 'rotinas.json')

function clean(routine: Routine): Routine {
  const interval = Math.round(Number(routine.intervalMin)) || ROUTINE_MIN_INTERVAL
  return { ...routine, intervalMin: Math.min(ROUTINE_MAX_INTERVAL, Math.max(ROUTINE_MIN_INTERVAL, interval)), paused: routine.paused === true }
}

export class RoutineRunner {
  private list: Routine[] = []
  private chains = new Map<string, Chain>()
  private timer?: ReturnType<typeof setInterval>
  private saveSeq = 0
  private writing: Promise<void> = Promise.resolve()

  constructor(private readonly deps: Deps) {}

  start(): void {
    this.list = this.load()
    this.timer = setInterval(() => this.tick(), TICK_MS)
  }

  stop(): void {
    clearInterval(this.timer)
    this.chains.clear()
  }

  all(): Routine[] {
    return this.list
  }

  save(routine: Routine): Routine[] {
    const next = clean(routine)
    const at = this.list.findIndex((r) => r.id === next.id)
    this.list = at < 0 ? [...this.list, next] : this.list.map((r) => (r.id === next.id ? next : r))
    this.publish()
    return this.list
  }

  remove(id: string): Routine[] {
    this.list = this.list.filter((r) => r.id !== id)
    for (const [target, chain] of this.chains) if (chain.routineId === id) this.chains.delete(target)
    this.publish()
    return this.list
  }

  forgetWorkspace(workspaceId: string): void {
    const gone = this.list.filter((r) => r.workspaceId === workspaceId)
    for (const r of gone) this.remove(r.id)
  }

  runNow(id: string): void {
    const routine = this.list.find((r) => r.id === id)
    if (routine) this.attempt(routine, Date.now(), true)
  }

  // O agente mudou de estado: quando termina um passo, manda o próximo
  onStatus(id: string, state: 'working' | 'idle'): void {
    const chain = this.chains.get(id)
    if (!chain) return
    if (state === 'working') chain.sawWork = true
    else if (chain.sawWork) void this.nextStep(id, chain)
  }

  private load(): Routine[] {
    if (!existsSync(file())) return []
    try {
      const list = JSON.parse(readFileSync(file(), 'utf8').replace(/^﻿/, ''))
      return Array.isArray(list) ? list.map(clean) : []
    } catch {
      return []
    }
  }

  private publish(): void {
    this.deps.changed(this.list)
    const json = JSON.stringify(this.list, null, 2)
    const tmp = `${file()}.${++this.saveSeq}.tmp`
    this.writing = this.writing
      .then(async () => {
        await writeFile(tmp, json, 'utf8')
        await rename(tmp, file())
      })
      .catch((err: unknown) => console.error('Falha ao salvar as rotinas:', err))
  }

  private patch(id: string, patch: Partial<Routine>): void {
    this.list = this.list.map((r) => (r.id === id ? { ...r, ...patch } : r))
    this.publish()
  }

  private tick(): void {
    const now = Date.now()
    for (const [target, chain] of this.chains) {
      const age = now - chain.stepAt
      if (age > STEP_LIMIT_MS) {
        this.chains.delete(target)
        this.patch(chain.routineId, { lastResult: t('backend.routine.stepTooLong') })
      } else if (!chain.sawWork && age > STEP_NO_REACTION_MS && !this.deps.isWorking(target)) {
        void this.nextStep(target, chain)
      }
    }
    for (const routine of this.list) if (!routine.paused && now >= routine.nextRunAt) this.attempt(routine, now, false)
  }

  private attempt(routine: Routine, now: number, manual: boolean): void {
    const next = now + routine.intervalMin * MINUTE
    const steps = routineSteps(routine.text)
    if (!steps.length) return this.patch(routine.id, { nextRunAt: next, lastResult: t('backend.routine.noText') })
    if (!this.deps.isRunning(routine.targetId)) {
      return this.patch(routine.id, { nextRunAt: next, lastResult: t('backend.routine.notRunning', { name: routine.targetTitle }) })
    }
    // Ocupado: não interrompe. A rotina continua vencida e tenta no próximo ciclo do relógio
    if (this.deps.isWorking(routine.targetId) || this.chains.has(routine.targetId)) {
      const waiting = t('backend.routine.waiting', { name: routine.targetTitle })
      if (routine.lastResult !== waiting) this.patch(routine.id, { lastResult: waiting })
      if (manual) this.patch(routine.id, { nextRunAt: now })
      return
    }
    const [first, ...rest] = steps
    if (rest.length) this.chains.set(routine.targetId, { routineId: routine.id, rest, sawWork: false, stepAt: now })
    this.patch(routine.id, { nextRunAt: next, lastRunAt: now, lastResult: t('backend.routine.sent') })
    void this.send(routine, first)
  }

  private async nextStep(target: string, chain: Chain): Promise<void> {
    const routine = this.list.find((r) => r.id === chain.routineId)
    const [step, ...rest] = chain.rest
    if (!routine || !step || !this.deps.isRunning(target)) {
      this.chains.delete(target)
      return
    }
    if (rest.length) {
      chain.rest = rest
      chain.sawWork = false
      chain.stepAt = Date.now()
    } else this.chains.delete(target)
    await this.send(routine, step)
  }

  private async send(routine: Routine, text: string): Promise<void> {
    try {
      await this.deps.submit(routine.targetId, text)
      this.deps.fired({ workspaceId: routine.workspaceId, targetId: routine.targetId, name: routine.name, text })
    } catch (err) {
      this.chains.delete(routine.targetId)
      this.patch(routine.id, { lastResult: t('backend.routine.sendFailed', { error: (err as Error).message }) })
    }
  }
}
