import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ActivityEntry, ChatEntry, GuardRequest } from '@shared/ipc'
import { t, tn, type Key, type PluralKey } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { renderMarkdown } from '../terminal/markdown'
import { goTo, hasConversation, reopen, mainTargets, useAgents, type AgentState } from './agents'
import { AskCard, OptionButtons } from './AskCard'
import { chatOf, planOf, useChats } from './chats'
import { useArrive, useTyped } from './feel'
import { attachmentsIn } from './attachments'
import { openPath } from './files'
import { usePanes } from './panes'
import { LimitCard } from './handoff'
import { rewind, shotFor } from './rewind'
import { openSide, useShell, type Action, type LogEntry } from './state'
import { findTalk } from './talks'
import { AgentPanel } from './TeamView'
import { useImage } from './useImage'
import { Btn } from './ui'
import { loadShots, useWork } from './work'

// O console do projeto: o que você pediu, o que cada agente respondeu e fez, as mensagens entre
// eles e o que precisa de você, na ordem em que aconteceu.

const PAGE = 160
// Um pedido sem resposta por este tempo: mostra a tela do agente (pode ser um login, uma pergunta
// que ele não avisa, um erro)
const QUIET_MS = 12_000

type Item =
  | { key: string; at: number; kind: 'user'; agent: TerminalFlowNode; text: string }
  | { key: string; at: number; kind: 'answer'; agent: TerminalFlowNode; text: string }
  | { key: string; at: number; kind: 'tools'; agent: TerminalFlowNode; tools: ChatEntry[] }
  | { key: string; at: number; kind: 'log'; entry: LogEntry }
  | { key: string; at: number; kind: 'activity'; entry: ActivityEntry }

// ---------- O que ele fez ----------

const VERBS: Record<string, string[]> = {
  read: ['read', 'view', 'notebookread', 'read_file', 'view_image', 'list', 'ls', 'list_dir'],
  edit: ['edit', 'write', 'multiedit', 'notebookedit', 'apply_patch', 'patch'],
  run: ['bash', 'powershell', 'shell', 'shell_command', 'exec', 'exec_command', 'local_shell', 'execute', 'bashoutput', 'write_stdin'],
  search: ['grep', 'glob', 'search', 'codesearch', 'toolsearch'],
  web: ['webfetch', 'websearch', 'web_search', 'fetch'],
  plan: ['todowrite', 'update_plan', 'taskcreate', 'taskupdate', 'todoread']
}
const verbOf = (tool = ''): string => Object.keys(VERBS).find((verb) => VERBS[verb].includes(tool.toLowerCase())) ?? 'other'
const short = (text: string): string => (/^[^\s]*[\\/][^\s]*$/.test(text) ? text.split(/[\\/]/).pop()! : text.replace(/\s+/g, ' ').slice(0, 90))

function Counts({ tools }: { tools: ChatEntry[] }): React.JSX.Element | null {
  const added = tools.reduce((n, tool) => n + (tool.change?.added ?? 0), 0)
  const removed = tools.reduce((n, tool) => n + (tool.change?.removed ?? 0), 0)
  if (!added && !removed) return null
  return <>  {added > 0 && <span className="cp-ok">+{added}</span>}{removed > 0 && <span className="cp-error">{added > 0 && ' '}−{removed}</span>}</>
}

function headline(tools: ChatEntry[]): string {
  const groups = new Map<string, ChatEntry[]>()
  for (const tool of tools) groups.set(verbOf(tool.tool), [...(groups.get(verbOf(tool.tool)) ?? []), tool])
  return [...groups].map(([verb, list]) => {
    if (verb === 'other') return list.length === 1 ? list[0].tool ?? '' : tn('con.did.other', list.length)
    if (verb === 'plan') return t('con.did.plan')
    const names = new Set(list.map((tool) => tool.text))
    return names.size === 1 ? t(`con.did.${verb}` as Key, { what: short(list[0].text) }) : tn(`con.did.${verb}Many` as PluralKey, names.size)
  }).join(', ')
}

export const Diff = ({ lines }: { lines: string[] }): React.JSX.Element => (
  <div className="cp-diff">
    {lines.map((line, i) => <div key={i} className={line[0] === '+' ? 'is-added' : line[0] === '-' ? 'is-removed' : ''}>{line}</div>)}
  </div>
)

const FILE_TOOL = /^(read|view|edit|write|multiedit|notebookedit|apply_patch|patch|read_file)$/i

const Tools = memo(function Tools({ tools, agent }: { tools: ChatEntry[]; agent: TerminalFlowNode }): React.JSX.Element {
  const failed = tools.some((tool) => tool.error)
  return (
    <details className="cp-did">
      <summary>{headline(tools)}<Counts tools={tools} />{failed && <span className="cp-error">  ✕</span>}</summary>
      {tools.map((tool, i) => (
        <div key={i} className="cp-did__one">
          <div className={tool.error ? 'cp-error' : ''}>{tool.tool}  {FILE_TOOL.test(tool.tool ?? '')
            ? tool.text.split(', ').map((path) => <button key={path} type="button" className="cp-link" title={t('con.files.openHere')} onClick={() => openPath(path, agent.id)}>{path}</button>)
            : <span className="cp-dim">{tool.text}</span>}</div>
          {tool.change ? <Diff lines={tool.change.lines} /> : tool.result && <pre className="cp-did__result">{tool.result}</pre>}
        </div>
      ))}
    </details>
  )
})

// ---------- Falas ----------

const Row = ({ who, tone, again, back, children }: { who: string; tone: 'you' | 'app' | 'agent'; again?: boolean; back?: () => void; children: React.ReactNode }): React.JSX.Element => {
  const ref = useArrive<HTMLDivElement>()
  return (
    <div className={`cp-says cp-says--${tone}`} ref={ref}>
      <div className={`cp-says__who${again ? ' is-again' : ''}`} title={who}>{who}</div>
      <div className="cp-says__body">{children}{back && <button type="button" className="cp-says__back" title={t('con.back.hint')} onClick={back}>↶ {t('con.back.button')}</button>}</div>
    </div>
  )
}

function Picture({ path }: { path: string }): React.JSX.Element | null {
  const src = useImage(path, 360)
  return src ? <button type="button" className="cp-shot" title={path} onClick={() => window.spacepart.files.open(path)}><img src={src} alt="" /></button> : null
}

// O que a pessoa mandou: as imagens aparecem, em vez do caminho delas
function Asked({ text }: { text: string }): React.JSX.Element {
  const { words, images } = attachmentsIn(text)
  return <>{words && <p>{words}</p>}{images.map((path) => <Picture key={path} path={path} />)}</>
}

// Um arquivo citado na resposta abre com um clique
const CITED = /^(?:[A-Za-z]:[\\/])?[\w.@()[\] -]+(?:[\\/][\w.@()[\] -]+)*\.\w{1,8}(?::\d+)?$/

const Answer = memo(function Answer({ text, id }: { text: string; id: string }): React.JSX.Element {
  const html = useMemo(() => renderMarkdown(text), [text])
  return <div className="cp-md" dangerouslySetInnerHTML={{ __html: html }} onClick={(e) => {
    const code = (e.target as Element).closest('code')
    if (code && !code.closest('pre') && CITED.test(code.textContent ?? '')) openPath(code.textContent!, id)
  }} />
})

export function AppSays({ text, actions, fresh = true }: { text: string; actions?: Action[]; fresh?: boolean }): React.JSX.Element {
  const ref = useTyped(text, fresh)
  return (
    <>
      <p><span className="cp-hear">{text}</span><span ref={ref} aria-hidden="true" /></p>
      {Boolean(actions?.length) && <div className="cp-btns">{actions!.map((action) => <Btn key={action.label} onClick={action.run}>{action.label}</Btn>)}</div>}
    </>
  )
}

const FRESH_MS = 1500

const ItemRow = memo(function ItemRow({ item, many, again, shot }: { item: Item; many: boolean; again: boolean; shot?: string }): React.JSX.Element {
  const you = (to: string): string => (many ? t('con.says.youTo', { name: to }) : t('con.says.you'))
  if (item.kind === 'answer') return <Row who={item.agent.data.title} tone="agent" again={again}><Answer text={item.text} id={item.agent.id} /></Row>
  if (item.kind === 'tools') return <Row who={item.agent.data.title} tone="agent" again={again}><Tools tools={item.tools} agent={item.agent} /></Row>
  if (item.kind === 'user') return <Row who={you(item.agent.data.title)} tone="you" back={shot ? () => void rewind(item.agent.id, shot, item) : undefined}><Asked text={item.text} /></Row>
  if (item.kind === 'activity') {
    const { entry } = item
    return <Row who={entry.fromTitle} tone="app"><p>→ {entry.toTitle}  “{entry.summary.length > 400 ? `${entry.summary.slice(0, 400)}…` : entry.summary}”</p></Row>
  }
  const { entry } = item
  if (entry.kind === 'you') return <Row who={you(findTalk(entry.to)?.agent.data.title ?? '?')} tone="you"><Asked text={entry.text} /></Row>
  return <Row who="app" tone="app"><AppSays text={entry.text} actions={entry.actions} fresh={Date.now() - entry.at < FRESH_MS} /></Row>
})

// ---------- Precisa de você ----------

function useScreen(id: string, lines: number): string {
  const [screen, setScreen] = useState('')
  useEffect(() => {
    let alive = true
    const look = (): void => void window.spacepart.pty.screen(id, lines).then((text) => alive && setScreen(text))
    look()
    const timer = setInterval(look, 1200)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [id, lines])
  return screen
}

function ScreenCard({ agent, title, tone, children }: { agent: TerminalFlowNode; title: string; tone: 'warn' | 'dim' | 'error'; children?: React.ReactNode }): React.JSX.Element {
  const ref = useArrive<HTMLDivElement>()
  const screen = useScreen(agent.id, 20)
  return (
    <div className={`cp-call cp-call--${tone}`} ref={ref} role="group" aria-label={title}>
      <div className="cp-call__title">{title}</div>
      {screen && <pre className="cp-call__screen">{screen}</pre>}
      {tone !== 'error' && <OptionButtons id={agent.id} screen={screen} />}
      <div className="cp-btns cp-btns--end">{children ?? <Btn strong onClick={() => goTo(agent.id)}>{t('con.seeAndAnswer')}</Btn>}</div>
    </div>
  )
}

// Pedido da trava do próprio CodingParty. Fica acima da linha, em qualquer tela, porque o agente
// está parado esperando; um pedido por vez.
export function Guards(): React.JSX.Element | null {
  const request = useWorkspace((s) => s.guardQueue[0])
  return request ? <GuardCard key={request.id} request={request} /> : null
}

function GuardCard({ request }: { request: GuardRequest }): React.JSX.Element {
  const ref = useArrive<HTMLDivElement>()
  const answer = (allow: boolean): void => {
    window.spacepart.bus.answerGuard(request.id, allow)
    useWorkspace.getState().resolveGuard(request.id)
  }
  return (
    <div className="cp-call cp-guard" ref={ref} role="alertdialog" aria-label={t('con.guard.title')}>
      <div className="cp-call__title">! {t('con.guard.title')}</div>
      <p>{t('con.guard.tried', { name: request.title })} <code>{request.command}</code></p>
      <p className="cp-dim">{request.reason}</p>
      <div className="cp-btns cp-btns--end">
        <Btn onClick={() => answer(true)}>{t('con.guard.allow')}</Btn>
        <Btn strong onClick={() => answer(false)}>{t('con.guard.deny')}</Btn>
      </div>
    </div>
  )
}

// ---------- Montagem ----------

function build(agents: TerminalFlowNode[], log: LogEntry[], activity: ActivityEntry[]): Item[] {
  const items: Item[] = []
  const asked = new Map<string, { text: string; at: number }[]>()
  const ids = new Set(agents.map((agent) => agent.id))
  // Uma conversa copiada traz a original dentro: junto com ela, só o que é novo
  const seen = new Set<string>()
  for (const agent of agents) {
    chatOf(agent.id).forEach((entry, i) => {
      const mark = `${entry.role}:${entry.at}:${entry.text.slice(0, 60)}`
      if (agent.data.forkOf && seen.has(mark)) return
      seen.add(mark)
      const key = `${agent.id}:${entry.at}:${i}`
      // As mensagens do app entre agentes já aparecem como atividade
      if (entry.role === 'spacepart') return
      if (entry.role === 'user') {
        asked.set(agent.id, [...(asked.get(agent.id) ?? []), entry])
        items.push({ key, at: entry.at, kind: 'user', agent, text: entry.text })
      } else if (entry.role === 'assistant') items.push({ key, at: entry.at, kind: 'answer', agent, text: entry.text })
      else items.push({ key, at: entry.at, kind: 'tools', agent, tools: [entry] })
    })
  }
  for (const entry of log) {
    // O que você escreveu aparece na hora e dá lugar ao registro do próprio agente
    if (entry.kind === 'you' && asked.get(entry.to)?.some((known) => known.at > entry.at - 10_000 && known.text.startsWith(entry.text.trim().slice(0, 200)))) continue
    items.push({ key: `log:${entry.id}`, at: entry.at, kind: 'log', entry })
  }
  for (const entry of activity) {
    if (entry.kind === 'composer' || entry.from === 'voce' || !(ids.has(entry.from) || ids.has(entry.to))) continue
    items.push({ key: `act:${entry.id}`, at: entry.at, kind: 'activity', entry })
  }
  items.sort((a, b) => a.at - b.at)
  // Várias ações seguidas do mesmo agente viram uma linha só
  const merged: Item[] = []
  for (const item of items) {
    const last = merged.at(-1)
    if (item.kind === 'tools' && last?.kind === 'tools' && last.agent.id === item.agent.id) merged[merged.length - 1] = { ...last, tools: [...last.tools, ...item.tools] }
    else merged.push(item)
  }
  return merged
}

function quietAgents(agents: { agent: TerminalFlowNode; state: AgentState }[], log: LogEntry[], now: number): TerminalFlowNode[] {
  return agents.filter(({ agent, state }) => {
    if (state !== 'idle' && state !== 'done') return false
    const last = log.findLast((entry) => entry.kind === 'you' && entry.to === agent.id)
    if (!last || now - last.at < QUIET_MS) return false
    return !chatOf(agent.id).some((entry) => entry.at > last.at - 10_000)
  }).map(({ agent }) => agent)
}

// O mesmo agente falando em seguida: o nome não se repete
const voiceOf = (item?: Item): string => (item?.kind === 'answer' || item?.kind === 'tools' ? item.agent.id : '')
const sameVoice = (before: Item | undefined, item: Item): boolean => Boolean(voiceOf(item)) && voiceOf(before) === voiceOf(item)

export function Console(): React.JSX.Element {
  const agents = useAgents()
  const terminal = useWorkspace((s) => s.view.terminal)
  useWorkspace((s) => s.view.target)
  const solo = useWorkspace((s) => s.view.solo)
  const [target] = mainTargets()
  const beside = usePanes((s) => s.panes.some((pane) => pane.talk?.id === target?.id && pane.view === 'terminal'))
  if (terminal && target && !beside) return <div className="cp-solo"><AgentPanel key={target.id} id={target.id} solo /></div>
  const one = agents.filter(({ agent }) => agent.id === solo)
  return <Flow key={solo} agents={one.length ? one : agents} solo={one.length && agents.length > 1 ? solo : undefined} />
}

// O que ele está escrevendo neste instante, até o registro dele trazer o trecho inteiro
function Live({ agent, again }: { agent: TerminalFlowNode; again: boolean }): React.JSX.Element | null {
  const text = useWork((s) => s.live[agent.id])
  if (!text?.trim()) return null
  const start = text.trim().slice(0, 160)
  if (chatOf(agent.id).slice(-12).some((entry) => entry.role === 'assistant' && entry.text.includes(start))) return null
  return <div className="cp-live"><Row who={agent.data.title} tone="agent" again={again}><Answer text={text} id={agent.id} /></Row></div>
}

function Steps({ agent, working }: { agent: TerminalFlowNode; working: boolean }): React.JSX.Element | null {
  const steps = planOf(agent.id)
  const done = steps.filter((step) => step.state === 'done').length
  if (!steps.length || (done === steps.length && !working)) return null
  const now = steps.find((step) => step.state === 'doing')
  return (
    <details className="cp-steps">
      <summary>{t('con.steps', { done, total: steps.length })}{now && <span className="cp-dim">  {now.text}</span>}</summary>
      {steps.map((step, i) => <div key={i} className={step.state === 'done' ? 'cp-card__done' : step.state === 'doing' ? '' : 'cp-dim'}>{step.state === 'done' ? '✓' : step.state === 'doing' ? '●' : '○'} {step.text}</div>)}
    </details>
  )
}

// solo: a conversa de um agente só (num painel, ou escolhida na barra)
export function Flow({ agents, solo }: { agents: { agent: TerminalFlowNode; state: AgentState }[]; solo?: string }): React.JSX.Element {
  useT()
  const version = useChats(agents.map(({ agent }) => agent))
  const asks = useWork((s) => s.asks)
  const shots = useWork((s) => s.shots)
  const limits = useWork((s) => s.limits)
  const live = useWork((s) => agents.map(({ agent }) => s.live[agent.id]?.length ?? 0).join())
  const ids = agents.map(({ agent }) => agent.id).join()
  useEffect(() => {
    for (const { agent } of agents) void loadShots(agent.id)
  }, [ids])
  const nodes = useWorkspace((s) => s.nodes)
  const activity = useWorkspace((s) => s.activity)
  const everything = useShell((s) => s.log)
  const project = findTalk(agents[0]?.agent.id)?.workspaceId ?? useWorkspace.getState().workspaceId
  const log = useMemo(() => everything.filter((entry) => entry.project === project && (!solo || !entry.agent || entry.agent === solo) && !(solo && entry.kind === 'you' && entry.to !== solo)), [everything, project, solo])
  const [pages, setPages] = useState(1)
  const [now, setNow] = useState(Date.now)
  const end = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 4000)
    return () => clearInterval(timer)
  }, [])

  const items = useMemo(() => build(agents.map(({ agent }) => agent), log, activity), [nodes, log, activity, version, ids])
  const shown = items.slice(-PAGE * pages)
  const mine = asks.filter((ask) => agents.some(({ agent }) => agent.id === ask.agentId))
  const waiting = agents.filter(({ agent, state }) => state === 'waiting' && !mine.some((ask) => ask.agentId === agent.id))
  const quiet = quietAgents(agents, log, now)
  const mute = agents.filter(({ agent }) => !hasConversation(agent.data.kind))
  const failed = agents.filter(({ state }) => state === 'error')
  const working = agents.filter(({ state }) => state === 'working')

  // Fica no fim quando chega coisa nova, se a pessoa já estava lá
  useEffect(() => {
    const stage = end.current!.closest<HTMLElement>('.cp-stage')!
    const onScroll = (): void => void (stick.current = stage.scrollHeight - stage.scrollTop - stage.clientHeight < 60)
    // Um cartão que cresce (a tela do agente chega depois) também empurra para o fim
    const grown = new ResizeObserver(() => stick.current && (stage.scrollTop = stage.scrollHeight))
    grown.observe(end.current!.parentElement!)
    stage.addEventListener('scroll', onScroll)
    return () => {
      grown.disconnect()
      stage.removeEventListener('scroll', onScroll)
    }
  }, [])
  const lastItem = shown.at(-1)
  useLayoutEffect(() => {
    // Uma coisa que a própria pessoa mandou leva a tela ao fim
    if (stick.current || (lastItem?.kind === 'log' && lastItem.entry.kind === 'you')) {
      const stage = end.current!.closest('.cp-stage')!
      stage.scrollTop = stage.scrollHeight
    }
  }, [items, waiting.length, quiet.length, mine.length, live])

  return (
    <div className="cp-flow" role="log" aria-label={t('con.console')}>
      {items.length > shown.length && <Btn className="cp-flow__more" onClick={() => setPages(pages + 1)}>{t('con.older')}</Btn>}
      {!items.length && <p className="cp-dim cp-says">{t('con.consoleEmpty')}</p>}
      {shown.map((item, i) => <ItemRow key={item.key} item={item} many={agents.length > 1} again={sameVoice(shown[i - 1], item)} shot={item.kind === 'user' ? shotFor(shots[item.agent.id], item) : undefined} />)}
      {working.map(({ agent }) => <Live key={agent.id} agent={agent} again={voiceOf(lastItem) === agent.id} />)}
      {mute.map(({ agent }) => (
        <Row key={agent.id} who={agent.data.title} tone="app">
          <p>{t('con.muteAgent')}</p>
          <div className="cp-btns"><Btn onClick={() => goTo(agent.id)}>{t('con.line.seeTerminal')}</Btn></div>
        </Row>
      ))}
      {failed.map(({ agent }) => (
        <ScreenCard key={agent.id} agent={agent} tone="error" title={t('con.agent.fell', { name: agent.data.title })}>
          <Btn onClick={() => openSide('agent', agent.id)}>{t('con.options')}</Btn>
          <Btn strong onClick={() => void reopen(agent.id)}>{t('con.agent.turnOn')}</Btn>
        </ScreenCard>
      ))}
      {working.length > 0 && <p className="cp-dim cp-says cp-flow__working"><span className="cp-spin" aria-hidden="true">●</span> {tn('con.workingNames', working.length, { names: working.map(({ agent }) => agent.data.title).join(', ') })}</p>}
      {agents.map(({ agent, state }) => <Steps key={agent.id} agent={agent} working={state === 'working'} />)}
      {agents.filter(({ agent, state }) => limits[agent.id] !== undefined && state !== 'working').map(({ agent }) => <LimitCard key={agent.id} agent={agent} />)}
      {mine.map((ask) => <AskCard key={ask.id} ask={ask} />)}
      {quiet.map((agent) => <ScreenCard key={agent.id} agent={agent} tone="dim" title={t('con.quiet', { name: agent.data.title })} />)}
      {waiting.map(({ agent }) => <ScreenCard key={agent.id} agent={agent} tone="warn" title={`! ${t('con.needsYou', { name: agent.data.title })}`} />)}
      <div ref={end} />
    </div>
  )
}
