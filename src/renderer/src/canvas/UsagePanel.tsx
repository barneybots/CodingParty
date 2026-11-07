import { useCallback, useEffect, useRef, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { AGENT_LABELS, type AgentKind, type AgentLimits, type LimitWindow, type TokenTotals, type UsageScan } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { AgentGlyph } from '../components/AgentGlyph'
import { Icon } from '../components/Icon'
import { useWorkspace, type AppNode, type TerminalFlowNode } from '../store/workspace'
import { focusTerminal } from './actions'

const LIMITS_POLL_MS = 30_000
const WARN_AT = 70
const DANGER_AT = 90
const MAX_CONTEXT_ROWS = 6
const RING_RADIUS = 7.5
const RING_LENGTH = 2 * Math.PI * RING_RADIUS
// Aviso em destaque quando um limite do plano passa disso (e de novo ao passar de DANGER_AT)
const ALERT_AT = 80
const ALERTS_SEEN_KEY = 'usage-alerts-seen'

interface LimitAlert {
  key: string
  kind: AgentKind
  window: LimitWindow
}

// Avisos já fechados (por agente, janela, faixa e renovação), para não repetir a cada leitura
function seenAlerts(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(ALERTS_SEEN_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

function markAlertSeen(key: string): void {
  try {
    const seen = [...seenAlerts(), key].slice(-50)
    localStorage.setItem(ALERTS_SEEN_KEY, JSON.stringify(seen))
  } catch {
    // sem armazenamento: o aviso só não fica lembrado
  }
}

function pendingAlert(limits: AgentLimits[]): LimitAlert | undefined {
  const seen = seenAlerts()
  const all = limits
    .flatMap((a) =>
      a.windows
        .filter((w) => w.usedPercent >= ALERT_AT)
        .map((w): LimitAlert => {
          const band = w.usedPercent >= DANGER_AT ? DANGER_AT : ALERT_AT
          // A renovação muda a cada ciclo: um ciclo novo pode avisar de novo
          const cycle = w.resetsAt ? Math.round(w.resetsAt / 3_600_000) : 0
          return { key: `${a.kind}:${w.label}:${band}:${cycle}`, kind: a.kind, window: w }
        })
    )
    .filter((x) => !seen.has(x.key))
  return all.sort((x, y) => y.window.usedPercent - x.window.usedPercent)[0]
}

const level = (percent: number): 'low' | 'warn' | 'danger' => (percent >= DANGER_AT ? 'danger' : percent >= WARN_AT ? 'warn' : 'low')

const tokens = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace('.', ',')} mi` : n >= 1000 ? `${Math.round(n / 1000)} mil` : String(n)

function resetsIn(at: number, now: number): string {
  const minutes = Math.max(1, Math.round((at - now) / 60_000))
  if (minutes < 60) return `renova em ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `renova em ${hours} h`
  return `renova em ${Math.round(hours / 24)} dias`
}

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

function readAgo(at: number, now: number): string {
  const minutes = Math.round((now - at) / 60_000)
  if (minutes < 1) return 'lido agora'
  if (minutes < 60) return `lido há ${minutes} min`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `lido há ${hours} h` : `lido há ${Math.round(hours / 24)} dias`
}

// Botão do canto inferior direito: um anel com o maior limite em uso, e o painel acima dele
export function UsageButton(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [limits, setLimits] = useState<AgentLimits[]>([])
  const wrap = useRef<HTMLDivElement>(null)

  const readLimits = useCallback(() => void window.spacepart.usage.limits().then(setLimits), [])
  useEffect(() => {
    readLimits()
    const timer = setInterval(readLimits, LIMITS_POLL_MS)
    return () => clearInterval(timer)
  }, [readLimits])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const highest = Math.max(-1, ...limits.flatMap((a) => a.windows.map((w) => w.usedPercent)))
  const [, setSeenTick] = useState(0)
  const alert = open ? undefined : pendingAlert(limits)
  const dismissAlert = (): void => {
    if (alert) markAlertSeen(alert.key)
    setSeenTick((n) => n + 1)
  }
  const tip = highest >= 0 ? `Uso dos agentes · maior limite em ${Math.round(highest)}%` : 'Uso dos agentes'

  return (
    <div className="usage-wrap" ref={wrap}>
      <button
        className={`toolbar__icon usage-button${open ? ' is-active' : ''}`}
        data-tip={open ? undefined : tip}
        data-tip-pos="top"
        aria-label={tip}
        aria-expanded={open}
        onClick={() => {
          if (!open) readLimits()
          setOpen(!open)
        }}
      >
        {highest >= 0 ? (
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" className={`usage-ring usage-ring--${level(highest)}`}>
            <circle className="usage-ring__track" cx="10" cy="10" r={RING_RADIUS} />
            <circle
              className="usage-ring__fill"
              cx="10"
              cy="10"
              r={RING_RADIUS}
              strokeDasharray={RING_LENGTH}
              strokeDashoffset={RING_LENGTH * (1 - highest / 100)}
              transform="rotate(-90 10 10)"
            />
          </svg>
        ) : (
          <Icon name="gauge" size={17} />
        )}
      </button>
      {open && <UsagePop limits={limits} refreshLimits={readLimits} close={() => setOpen(false)} />}
      {alert && (
        <div className={`usage-alert usage-alert--${level(alert.window.usedPercent)}`} role="status">
          <button
            className="usage-alert__body"
            onClick={() => {
              dismissAlert()
              setOpen(true)
            }}
          >
            <strong>
              {AGENT_LABELS[alert.kind]}: {alert.window.label} em {Math.round(alert.window.usedPercent)}%
            </strong>
            <span>
              {alert.window.usedPercent >= DANGER_AT ? 'Quase no fim do limite.' : 'Passou de 80% do limite do plano.'}
              {alert.window.resetsAt ? ` ${capitalize(resetsIn(alert.window.resetsAt, Date.now()))}.` : ''}
            </span>
          </button>
          <button className="usage-alert__close" aria-label="Fechar aviso" onClick={dismissAlert}>
            <Icon name="close" size={12} />
          </button>
        </div>
      )}
    </div>
  )
}

function UsagePop({ limits, refreshLimits, close }: { limits: AgentLimits[]; refreshLimits(): void; close(): void }): React.JSX.Element {
  const rf = useReactFlow<AppNode>()
  const [scan, setScan] = useState<UsageScan | null>(null)
  const [busy, setBusy] = useState(true)
  const now = Date.now()
  const terminals = useWorkspace(useShallow((s) => s.nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal')))
  const usage = useWorkspace((s) => s.usage)

  const load = useCallback((force: boolean) => {
    setBusy(true)
    void window.spacepart.usage.scan(force).then((result) => {
      setScan(result)
      setBusy(false)
    })
  }, [])
  useEffect(() => load(false), [load])

  const onCanvas = new Set(terminals.map((t) => t.data.kind))
  const limitOf = (kind: AgentKind): AgentLimits | undefined => limits.find((l) => l.kind === kind)
  const tokensOf = (kind: AgentKind): TokenTotals | null | undefined => (kind === 'claude' || kind === 'codex' || kind === 'opencode' ? scan?.[kind] : undefined)
  // Quem tem algum dado, ou está no canvas; o Claude Code sempre aparece
  const measurable: AgentKind[] = ['claude', 'codex', 'opencode'].filter((kind) => {
    const k = kind as AgentKind
    return k === 'claude' || onCanvas.has(k) || (limitOf(k)?.windows.length ?? 0) > 0 || (tokensOf(k)?.week ?? 0) > 0
  }) as AgentKind[]
  const silent = (['freebuff', 'zcode'] as AgentKind[]).filter((k) => onCanvas.has(k))
  const contexts = terminals
    .filter((t) => usage[t.id])
    .sort((a, b) => usage[b.id].percent - usage[a.id].percent)
    .slice(0, MAX_CONTEXT_ROWS)

  return (
    <div className="usage-pop nowheel" role="dialog" aria-label="Uso dos agentes">
      <header className="usage-pop__head">
        <span className="usage-pop__title">Uso dos agentes</span>
        <button
          className={`icon-button${busy ? ' usage-pop__refresh--busy' : ''}`}
          title="Ler de novo"
          aria-label="Ler de novo"
          disabled={busy}
          onClick={() => {
            refreshLimits()
            load(true)
          }}
        >
          <Icon name="restart" size={14} />
        </button>
      </header>

      <div className="usage-pop__body">
        {measurable.map((kind) => {
          const limit = limitOf(kind)
          const spent = tokensOf(kind)
          return (
            <section key={kind} className="usage-agent" style={{ '--agent-color': AGENT_STYLE[kind].color } as React.CSSProperties}>
              <h3 className="usage-agent__head">
                <AgentGlyph kind={kind} size={14} />
                <span className="usage-agent__name">{AGENT_LABELS[kind]}</span>
                {limit?.readAt && limit.windows.length > 0 && <span className="usage-agent__read">{readAgo(limit.readAt, now)}</span>}
              </h3>
              {limit?.windows.map((w) => <LimitRow key={w.label} window={w} now={now} />)}
              {limit?.note && <p className="usage-agent__note">{limit.note}</p>}
              {kind === 'opencode' && <p className="usage-agent__note">O OpenCode não informa limite: aqui só os tokens que ele gastou.</p>}
              <TokenRow spent={spent} loading={busy && !scan} />
            </section>
          )
        })}

        {silent.length > 0 && <p className="usage-agent__note usage-pop__silent">{silent.map((k) => AGENT_LABELS[k]).join(' e ')} não {silent.length > 1 ? 'informam' : 'informa'} consumo.</p>}

        {contexts.length > 0 && (
          <section className="usage-agent">
            <h3 className="usage-agent__head">
              <span className="usage-agent__name">Contexto neste workspace</span>
            </h3>
            {contexts.map((t) => (
              <button
                key={t.id}
                className="usage-context"
                title="Ir até o agente"
                onClick={() => {
                  close()
                  focusTerminal(rf, t.id)
                }}
              >
                <span className="usage-context__name">{t.data.title}</span>
                <span className="usage-bar usage-bar--thin">
                  <span className={`usage-bar__fill usage-bar__fill--${level(usage[t.id].percent)}`} style={{ width: `${Math.max(2, usage[t.id].percent)}%` }} />
                </span>
                <span className="usage-context__percent">{usage[t.id].percent}%</span>
              </button>
            ))}
          </section>
        )}
      </div>

      <footer className="usage-pop__foot">
        <span className="usage-pop__privacy">Lido só deste computador. Tokens sem contar a leitura de cache.</span>
        <button
          className="usage-pop__link"
          onClick={() => {
            close()
            useWorkspace.getState().setSidePanel('economy')
          }}
        >
          Economia
        </button>
      </footer>
    </div>
  )
}

function LimitRow({ window: w, now }: { window: LimitWindow; now: number }): React.JSX.Element {
  const percent = Math.round(w.usedPercent)
  return (
    <div className="usage-limit">
      <div className="usage-limit__line">
        <span>{w.label}</span>
        <strong className={`usage-limit__percent usage-limit__percent--${level(percent)}`}>{percent}%</strong>
      </div>
      <span className="usage-bar">
        <span className={`usage-bar__fill usage-bar__fill--${level(percent)}`} style={{ width: `${Math.max(1, percent)}%` }} />
      </span>
      {w.resetsAt && <span className="usage-limit__reset">{resetsIn(w.resetsAt, now)}</span>}
    </div>
  )
}

function TokenRow({ spent, loading }: { spent: TokenTotals | null | undefined; loading: boolean }): React.JSX.Element | null {
  if (loading) return <p className="usage-agent__note">Somando os tokens…</p>
  if (!spent) return null
  return (
    <>
      <dl className="usage-tokens">
        <div>
          <dt>Hoje</dt>
          <dd>{tokens(spent.today)}</dd>
        </div>
        <div>
          <dt>7 dias</dt>
          <dd>{tokens(spent.week)}</dd>
        </div>
      </dl>
      {spent.models.length > 0 && (
        <ul className="usage-models">
          {spent.models.map((m) => (
            <li key={m.name}>
              <span className="usage-models__name" title={m.name}>
                {m.name}
              </span>
              <span>{tokens(m.tokens)}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
