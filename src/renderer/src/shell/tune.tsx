import { AGENT_LABELS, CLAUDE_MODELS, type AgentKind, type AgentMode, type TerminalNodeData } from '@shared/ipc'
import { t, type Key } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { hasConversation, relaunch, send } from './agents'
import { choose, say, useShell, type Option } from './state'
import { findTalk, patchTalk } from './talks'
import { work } from './work'

// Embaixo da linha: modelo, esforço, modo e quanto da conversa já está cheio. Trocar reabre o
// agente continuando a mesma conversa (se ele estiver trabalhando, só quando terminar).

const EFFORTS: Partial<Record<AgentKind, string[]>> = { claude: ['low', 'medium', 'high', 'xhigh', 'max'], codex: ['low', 'medium', 'high', 'xhigh'] }
const MODES: Partial<Record<AgentKind, AgentMode[]>> = { claude: ['pergunta', 'edita', 'plano', 'auto'], codex: ['pergunta', 'edita'], opencode: ['plano'] }
const FULL = 70

export async function change(id: string, workspaceId: string, patch: Partial<TerminalNodeData>): Promise<void> {
  await patchTalk({ id, workspaceId }, patch)
  relaunch(id)
}

export async function pickModel({ id, data }: TerminalFlowNode, workspaceId: string): Promise<void> {
  if (data.kind === 'claude') {
    const picked = await choose(t('con.tune.model'), CLAUDE_MODELS.map((one) => ({ label: one.label, hint: one.id === data.model ? t('con.tune.now') : one.hint, value: { model: one.id } })))
    return picked ? change(id, workspaceId, picked) : undefined
  }
  const list = await work.models(data.kind)
  const picked = await choose(t('con.tune.model'), [
    { label: t('con.tune.default'), hint: t('con.tune.defaultHint', { name: AGENT_LABELS[data.kind] }), value: { modelName: undefined as string | undefined } },
    ...list.map((one) => ({ label: one.label, hint: one.id === data.modelName ? t('con.tune.now') : '', value: { modelName: one.id as string | undefined } }))
  ])
  if (picked) await change(id, workspaceId, picked)
}

export async function pickEffort({ id, data }: TerminalFlowNode, workspaceId: string): Promise<void> {
  const option = (effort?: string): Option<{ effort?: string }> => ({ label: t(`con.effort.${effort ?? 'none'}` as Key), hint: effort === data.effort ? t('con.tune.now') : effort ? t(`con.effort.${effort}Hint` as Key) : '', value: { effort } })
  const picked = await choose(t('con.tune.effort'), [option(), ...EFFORTS[data.kind]!.map(option)])
  if (picked) await change(id, workspaceId, picked)
}

export async function pickMode({ id, data }: TerminalFlowNode, workspaceId: string): Promise<void> {
  const picked = await choose<{ mode?: AgentMode }>(t('con.tune.mode'), [undefined, ...MODES[data.kind]!].map((mode) => ({
    label: t(`con.mode.${mode ?? 'none'}` as Key), value: { mode },
    hint: mode === data.mode ? t('con.tune.now') : mode ? t(`con.mode.${mode}Hint` as Key) : t('con.tune.defaultHint', { name: AGENT_LABELS[data.kind] })
  })))
  if (picked) await change(id, workspaceId, picked)
}

// /modelo, /esforco e /modo
export function tune(id: string, what: 'model' | 'effort' | 'mode'): unknown {
  const talk = findTalk(id)
  if (!talk) return
  const { kind } = talk.agent.data
  if (!hasConversation(kind) || (what === 'effort' && !EFFORTS[kind])) return say(t('con.tune.cannot', { name: AGENT_LABELS[kind] }))
  return (what === 'model' ? pickModel : what === 'effort' ? pickEffort : pickMode)(talk.agent, talk.workspaceId)
}

export function Tuning({ agent, workspaceId }: { agent: TerminalFlowNode; workspaceId: string }): React.JSX.Element | null {
  const { t: tr } = useT()
  const usage = useWorkspace((s) => s.usage[agent.id])
  const open = useWorkspace((s) => s.workspaceId)
  const all = useShell((s) => s.allow.mode)
  const { kind, model, modelName, effort, mode, host, bypass } = agent.data
  if (!hasConversation(kind)) return null
  const local = !host || host.type === 'local'
  // /all e "faz tudo sem perguntar" passam por cima do modo
  const free = (all && open === workspaceId) || bypass
  const name = kind === 'claude' ? CLAUDE_MODELS.find((one) => one.id === model)?.label ?? '' : modelName ?? tr('con.tune.default')
  const chip = (id: string, label: string, title: string, run: () => void): React.JSX.Element => <button key={id} type="button" className="cp-chip" data-chip={id} title={title} onClick={run}>{label}</button>
  return (
    <div className="cp-tune">
      {local && chip('model', name, tr('con.tune.model'), () => void pickModel(agent, workspaceId))}
      {local && EFFORTS[kind] && chip('effort', tr('con.tune.effortNow', { effort: tr(`con.effort.${effort ?? 'none'}` as Key) }), tr('con.tune.effort'), () => void pickEffort(agent, workspaceId))}
      {local && (free ? <span className="cp-warn" title={tr('con.tune.freeHint')}>{tr('con.new.free')}</span>
        : MODES[kind] && chip('mode', tr(`con.mode.${mode ?? 'none'}` as Key), tr('con.tune.mode'), () => void pickMode(agent, workspaceId)))}
      {usage && usage.percent > 0 && (
        <button type="button" className={`cp-chip${usage.percent >= FULL ? ' cp-warn' : ''}`} data-chip="context" title={tr('con.tune.contextHint')} onClick={() => void choose(tr('con.tune.contextTitle', { n: Math.round(usage.percent) }), [
          { label: tr('con.tune.compact'), hint: tr('con.tune.compactHint'), value: true }, { label: tr('con.leave'), value: false }
        ]).then((yes) => yes && send([agent], '/compact'))}>{tr('con.tune.context', { n: Math.round(usage.percent) })}</button>
      )}
    </div>
  )
}
