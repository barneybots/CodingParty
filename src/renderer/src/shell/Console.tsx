import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ActivityEntry, ChatEntry, GuardRequest } from '@shared/ipc'
import { t, tn, type Key, type PluralKey } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { renderMarkdown } from '../terminal/markdown'
import { agentOf, goTo, hasConversation, reopen, targets, useAgents, type AgentState } from './agents'
import { chatOf, useChats } from './chats'
import { useArrive, useTyped } from './feel'
import { openSide, useShell, type Action, type LogEntry } from './state'
import { AgentPanel } from './TeamView'
import { Btn } from './ui'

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

const Tools = memo(function Tools({ tools }: { tools: ChatEntry[] }): React.JSX.Element {
  const failed = tools.some((tool) => tool.error)
  return (
    <details className="cp-did">
      <summary>{headline(tools)}<Counts tools={tools} />{failed && <span className="cp-error">  ✕</span>}</summary>
      {tools.map((tool, i) => (
        <div key={i} className="cp-did__one">
          <div className={tool.error ? 'cp-error' : ''}>{tool.tool}  <span className="cp-dim">{tool.text}</span></div>
          {tool.change ? <Diff lines={tool.change.lines} /> : tool.result && <pre className="cp-did__result">{tool.result}</pre>}
        </div>
      ))}
    </details>
  )
})

// ---------- Falas ----------

const Row = ({ who, tone, again, children }: { who: string; tone: 'you' | 'app' | 'agent'; again?: boolean; children: React.ReactNode }): React.JSX.Element => {
  const ref = useArrive<HTMLDivElement>()
  return (
    <div className={`cp-says cp-says--${tone}`} ref={ref}>
      <div className={`cp-says__who${again ? ' is-again' : ''}`} title={who}>{who}</div>
      <div className="cp-says__body">{children}</div>
    </div>
  )
}

const Answer = memo(function Answer({ text }: { text: string }): React.JSX.Element {
  const html = useMemo(() => renderMarkdown(text), [text])
  return <div className="cp-md" dangerouslySetInnerHTML={{ __html: html }} />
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

const ItemRow = memo(function ItemRow({ item, many, again }: { item: Item; many: boolean; again: boolean }): React.JSX.Element {
  const you = (to: string): string => (many ? t('con.says.youTo', { name: to }) : t('con.says.you'))
  if (item.kind === 'answer') return <Row who={item.agent.data.title} tone="agent" again={again}><Answer text={item.text} /></Row>
  if (item.kind === 'tools') return <Row who={item.agent.data.title} tone="agent" again={again}><Tools tools={item.tools} /></Row>
  if (item.kind === 'user') return <Row who={you(item.agent.data.title)} tone="you"><p>{item.text}</p></Row>
  if (item.kind === 'activity') {
    const { entry } = item
    return <Row who={entry.fromTitle} tone="app"><p>→ {entry.toTitle}  “{entry.summary.length > 400 ? `${entry.summary.slice(0, 400)}…` : entry.summary}”</p></Row>
  }
  const { entry } = item
  if (entry.kind === 'you') return <Row who={you(agentOf(entry.to)?.data.title ?? '?')} tone="you"><p>{entry.text}</p></Row>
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
  const screen = useScreen(agent.id, 16)
  return (
    <div className={`cp-call cp-call--${tone}`} ref={ref} role="group" aria-label={title}>
      <div className="cp-call__title">{title}</div>
      {screen && <pre className="cp-call__screen">{screen}</pre>}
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
  for (const agent of agents) {
    chatOf(agent.id).forEach((entry, i) => {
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
  const [target] = targets()
  if (terminal && target) return <div className="cp-solo"><AgentPanel key={target.id} id={target.id} solo /></div>
  return <Flow agents={agents} />
}

function Flow({ agents }: { agents: { agent: TerminalFlowNode; state: AgentState }[] }): React.JSX.Element {
  useT()
  const version = useChats()
  const nodes = useWorkspace((s) => s.nodes)
  const activity = useWorkspace((s) => s.activity)
  const log = useShell((s) => s.log)
  const [pages, setPages] = useState(1)
  const [now, setNow] = useState(Date.now)
  const end = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 4000)
    return () => clearInterval(timer)
  }, [])

  const items = useMemo(() => build(agents.map(({ agent }) => agent), log, activity), [nodes, log, activity, version])
  const shown = items.slice(-PAGE * pages)
  const waiting = agents.filter(({ state }) => state === 'waiting')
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
  }, [items, waiting.length, quiet.length])

  return (
    <div className="cp-flow" role="log" aria-label={t('con.console')}>
      {items.length > shown.length && <Btn className="cp-flow__more" onClick={() => setPages(pages + 1)}>{t('con.older')}</Btn>}
      {!items.length && <p className="cp-dim cp-says">{t('con.consoleEmpty')}</p>}
      {shown.map((item, i) => <ItemRow key={item.key} item={item} many={agents.length > 1} again={sameVoice(shown[i - 1], item)} />)}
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
      {quiet.map((agent) => <ScreenCard key={agent.id} agent={agent} tone="dim" title={t('con.quiet', { name: agent.data.title })} />)}
      {waiting.map(({ agent }) => <ScreenCard key={agent.id} agent={agent} tone="warn" title={`! ${t('con.needsYou', { name: agent.data.title })}`} />)}
      <div ref={end} />
    </div>
  )
}
