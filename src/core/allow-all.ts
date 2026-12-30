import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { AllowAll, AllowAllState } from '@shared/ipc'

export type { AllowAll } from '@shared/ipc'

// "/all on": os agentes do projeto não pedem permissão. "trava" ainda pergunta o que a trava de
// segurança segura (administrador, registro, apagar fora da pasta); "total" não pergunta nada.
// Fica num arquivo próprio, e não no do projeto: uma versão 1.x que abrisse o projeto apagaria a
// opção ao salvar. Ao desligar, a escolha continua anotada ("-total"), para a pergunta aparecer
// uma vez só em cada projeto.

const isMode = (value: unknown): value is AllowAll => value === 'trava' || value === 'total'

function parse(value: unknown): AllowAllState | undefined {
  if (isMode(value)) return { mode: value, choice: value }
  const choice = typeof value === 'string' && value.startsWith('-') ? value.slice(1) : undefined
  return isMode(choice) ? { choice } : undefined
}

const format = ({ mode, choice }: AllowAllState): string => mode ?? `-${choice}`

export class AllowAllStore {
  private states: Map<string, AllowAllState>

  constructor(private file: string) {
    let saved: Record<string, unknown> = {}
    try {
      if (existsSync(file)) saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    } catch (err) {
      // Na dúvida, os agentes voltam a pedir permissão
      console.error('Lista de projetos liberados ilegível, todos voltam a pedir permissão:', err)
    }
    this.states = new Map(Object.entries(saved ?? {}).flatMap(([id, value]): [string, AllowAllState][] => {
      const state = parse(value)
      return state ? [[id, state]] : []
    }))
  }

  get(workspaceId: string): AllowAll | undefined {
    return this.states.get(workspaceId)?.mode
  }

  state(workspaceId: string): AllowAllState {
    return this.states.get(workspaceId) ?? {}
  }

  // Sem modo, os agentes voltam a pedir permissão. Só muda na memória depois de gravar: o que a
  // tela mostra é o que vale ao reabrir o app
  set(workspaceId: string, mode: AllowAll | undefined): AllowAllState {
    const old = this.state(workspaceId)
    if (old.mode === mode) return old
    return this.save(workspaceId, { mode, choice: mode ?? old.choice })
  }

  forget(workspaceId: string): void {
    if (this.states.has(workspaceId)) this.save(workspaceId, {})
  }

  private save(workspaceId: string, state: AllowAllState): AllowAllState {
    const next = new Map(this.states)
    if (state.choice) next.set(workspaceId, state)
    else next.delete(workspaceId)
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(Object.fromEntries([...next].map(([id, value]) => [id, format(value)])), null, 2), 'utf8')
    renameSync(tmp, this.file)
    this.states = next
    return state
  }
}
