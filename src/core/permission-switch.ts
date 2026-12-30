import type { AgentKind, AllowAll, PermissionSwitch } from '@shared/ipc'
import { BYPASS_FLAGS } from '@shared/ipc'

// "/all on" e "/all off" com os agentes já ligados. A opção de não perguntar só vale quando o agente
// abre, então quem guarda a própria conversa (Claude Code, OpenCode) reabre continuando de onde
// estava: assim que terminar o que faz, ou na hora se estava parado numa pergunta. Os outros valem
// a partir da próxima abertura, e a interface avisa quais são.

export interface RunningAgent {
  id: string
  kind: AgentKind
  // Roda no Windows (WSL, SSH e Docker continuam pedindo)
  local: boolean
  // Como ele abriu
  bypass: boolean
  unguarded: boolean
  // Reabrir volta para a mesma conversa
  resumes: boolean
}

export interface SwitchDeps {
  running(workspaceId: string): RunningAgent[]
  // O bypass ligado só neste agente, que vale mesmo com o /all desligado
  ownBypass(workspaceId: string, id: string): boolean
  // Parado, sem nada digitado pela metade
  isFree(id: string): boolean
  isWaiting(id: string): boolean
  // Abre de novo com as opções de agora; "resumes": estava numa pergunta e precisa seguir sozinho
  relaunch(workspaceId: string, id: string, resumes: boolean): Promise<void>
}

const POLL_MS = 700

export class PermissionSwitcher {
  private waiting = new Map<string, { workspaceId: string; mode: AllowAll | undefined }>()
  private timer?: ReturnType<typeof setInterval>

  constructor(private deps: SwitchDeps) {}

  apply(workspaceId: string, mode: AllowAll | undefined): PermissionSwitch {
    const result: PermissionSwitch = { now: [], later: [], manual: [], unsupported: [] }
    for (const agent of this.deps.running(workspaceId)) {
      this.waiting.delete(agent.id)
      if (agent.kind === 'shell') continue
      if (!agent.local || !BYPASS_FLAGS[agent.kind]) {
        if (mode) result.unsupported.push(agent.id)
        continue
      }
      if (this.isRight(workspaceId, agent, mode)) continue
      if (!agent.resumes) {
        result.manual.push(agent.id)
        continue
      }
      this.waiting.set(agent.id, { workspaceId, mode })
      result[this.canRelaunch(agent.id, mode) ? 'now' : 'later'].push(agent.id)
    }
    this.tick()
    return result
  }

  stop(): void {
    this.waiting.clear()
    this.tick()
  }

  private isRight(workspaceId: string, agent: RunningAgent, mode: AllowAll | undefined): boolean {
    const bypass = mode !== undefined || this.deps.ownBypass(workspaceId, agent.id)
    // Com tudo liberado o bus já deixa a trava passar; reabrir só é preciso para ligar a trava de volta
    return agent.bypass === bypass && !(agent.unguarded && mode !== 'total')
  }

  private canRelaunch(id: string, mode: AllowAll | undefined): boolean {
    return this.deps.isFree(id) || (mode !== undefined && this.deps.isWaiting(id))
  }

  private tick(): void {
    for (const [id, { workspaceId, mode }] of this.waiting) {
      if (!this.deps.running(workspaceId).some((agent) => agent.id === id)) {
        this.waiting.delete(id)
      } else if (this.canRelaunch(id, mode)) {
        this.waiting.delete(id)
        this.deps.relaunch(workspaceId, id, this.deps.isWaiting(id)).catch((err) => console.error('O agente não reabriu com a permissão nova:', id, err))
      }
    }
    if (this.waiting.size) this.timer ??= setInterval(() => this.tick(), POLL_MS)
    else {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }
}
