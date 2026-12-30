import { useState } from 'react'
import { AGENT_LABELS, AI_AGENTS, type AgentKind } from '@shared/ipc'
import { t } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { chatOf } from './chats'
import { createIn, nextName, openTalk } from './open'
import { trustFolder } from './projects'
import { askText, choose, say } from './state'
import { canFork, findTalk, inheritFrom, patchTalk } from './talks'
import { Btn, timeOf } from './ui'
import { loadResumes, useWork, work } from './work'

// Passar o trabalho para outro agente, pedir uma segunda opinião, perguntar sem atrapalhar

const LAST_ASKS = 6
const LAST_ANSWER = 2500

// O que o próximo agente precisa saber, tirado da conversa e das mudanças. A pessoa lê antes de ir
async function summaryOf(id: string): Promise<string> {
  const talk = findTalk(id)!
  const entries = chatOf(id).length ? chatOf(id) : ((await window.spacepart.pty.chat(id, talk.agent.data.kind, talk.agent.data.cwd))?.entries ?? [])
  const asks = entries.filter((entry) => entry.role === 'user').slice(-LAST_ASKS).map((entry) => `- ${entry.text.replace(/\s+/g, ' ').slice(0, 400)}`)
  const answer = entries.findLast((entry) => entry.role === 'assistant')?.text ?? ''
  const repo = talk.folder ? await work.repo(talk.folder, { kind: 'work' }).catch(() => undefined) : undefined
  const files = repo?.files.slice(0, 40).map((file) => `- ${file.path} (+${file.added} -${file.removed})`) ?? []
  return [
    t('con.hand.intro', { name: talk.agent.data.title }),
    ...(asks.length ? [`${t('con.hand.asks')}\n${asks.join('\n')}`] : []),
    ...(answer ? [`${t('con.hand.last')}\n${answer.length > LAST_ANSWER ? `…${answer.slice(-LAST_ANSWER)}` : answer}`] : []),
    ...(files.length ? [`${t('con.hand.files')}\n${files.join('\n')}`] : []),
    t('con.hand.goOn')
  ].join('\n\n')
}

async function pickKind(title: string, not?: AgentKind): Promise<AgentKind | null> {
  const { installed } = await window.spacepart.app.setupCheck()
  const ready = AI_AGENTS.filter((kind) => installed[kind])
  const order = [...ready.filter((kind) => kind !== not), ...ready.filter((kind) => kind === not)]
  if (!order.length) {
    say(t('con.hand.nobody'))
    return null
  }
  return choose(title, order.map((kind) => ({ label: AGENT_LABELS[kind], hint: kind === not ? t('con.hand.same') : '', value: kind })))
}

export async function handoff(id: string): Promise<void> {
  const talk = findTalk(id)
  if (!talk) return
  const { data } = talk.agent
  const kind = await pickKind(t('con.hand.who', { name: data.title }), data.kind)
  if (!kind) return
  const text = await askText(t('con.hand.read'), await summaryOf(id), { long: true, foot: t('con.hand.foot') })
  if (!text) return
  await trustFolder(data.cwd)
  const next = await createIn(talk.workspaceId, { title: nextName(talk.workspaceId, kind), kind, cwd: data.cwd, roleId: data.roleId, prompt: text, extra: data.label || talk.topic ? { label: data.label || talk.topic } : undefined })
  await openTalk({ id: next, workspaceId: talk.workspaceId }, true)
}

export async function secondOpinion(id: string): Promise<void> {
  const talk = findTalk(id)
  if (!talk) return
  const { data } = talk.agent
  const kind = await pickKind(t('con.second.who'), data.kind)
  if (!kind) return
  const asked = (chatOf(id).findLast((entry) => entry.role === 'user')?.text ?? talk.topic ?? '').slice(0, 1500)
  await trustFolder(data.cwd)
  const next = await createIn(talk.workspaceId, {
    title: nextName(talk.workspaceId, kind), kind, cwd: data.cwd,
    prompt: t('con.second.prompt', { name: data.title, asked }), extra: { label: t('con.second.label', { name: data.title }), mode: 'plano' }
  })
  await openTalk({ id: next, workspaceId: talk.workspaceId }, true)
}

// Uma cópia da conversa, para perguntar sem mexer na principal. question: só lê, não altera nada
export async function sideQuestion(id: string, question = true, text?: string): Promise<void> {
  const talk = findTalk(id)
  if (!talk) return
  const { data } = talk.agent
  const inherited = inheritFrom(data)
  const ref = canFork(data.kind) ? await work.refOf(id) : undefined
  const forks = Boolean(ref)
  const prompt = text ? (forks ? text : `${await summaryOf(id)}\n\n${text}`) : undefined
  const next = await createIn(talk.workspaceId, {
    ...inherited, title: nextName(talk.workspaceId, data.kind), prompt,
    ...(question ? { bypass: undefined } : {}),
    extra: { label: t(question ? 'con.side.label' : 'con.rail.forkLabel', { name: data.label || talk.topic || data.title }), modelName: data.modelName, effort: data.effort, mode: question ? 'plano' : data.mode, ...(ref ? { forkOf: ref } : {}) }
  })
  if (!forks && !text) say(t('con.rail.forkEmpty', { name: AGENT_LABELS[data.kind] }))
  await openTalk({ id: next, workspaceId: talk.workspaceId }, true)
}

// ---------- Limite de uso ----------

export function LimitCard({ agent }: { agent: TerminalFlowNode }): React.JSX.Element {
  const { t: tr } = useT()
  const at = useWork((s) => s.limits[agent.id]) ?? 0
  const resume = useWork((s) => s.resumes[agent.id])
  const language = useWorkspace((s) => s.prefs.language)
  const [busy, setBusy] = useState(false)
  const workspaceId = findTalk(agent.id)?.workspaceId ?? ''
  const drop = (): void => useWork.setState((s) => ({ limits: Object.fromEntries(Object.entries(s.limits).filter(([id]) => id !== agent.id)) }))
  const schedule = async (on: boolean): Promise<void> => {
    setBusy(true)
    await work.setResume(agent.id, workspaceId, on ? at : undefined)
    // Vale para os próximos limites desta conversa também
    await patchTalk({ id: agent.id, workspaceId }, { autoResume: on || undefined })
    await loadResumes()
    setBusy(false)
  }
  return (
    <div className="cp-call cp-limit" role="group" aria-label={tr('con.limit.title', { name: agent.data.title })}>
      <div className="cp-call__title">! {tr('con.limit.title', { name: agent.data.title })}</div>
      <p className="cp-dim">{at ? tr('con.limit.back', { time: timeOf(at, language) }) : tr('con.limit.unknown')}{resume && ` ${tr('con.limit.waiting')}`}</p>
      <div className="cp-btns cp-btns--end">
        <Btn onClick={drop}>{tr('con.close')}</Btn>
        {at > 0 && <Btn disabled={busy} onClick={() => void schedule(!resume)}>{tr(resume ? 'con.limit.cancel' : 'con.limit.auto')}</Btn>}
        <Btn strong onClick={() => void handoff(agent.id)}>{tr('con.limit.other')}</Btn>
      </div>
    </div>
  )
}
