import { useEffect, useMemo, useRef, useState } from 'react'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import type { ChatEntry } from '@shared/ipc'
import { useT } from '../i18n'

const POLL_MS = 1500

// Markdown das respostas vira HTML; o DOMPurify tira scripts e atributos perigosos antes de mostrar
export function renderMarkdown(text: string): string {
  const html = marked.parse(text, { async: false, gfm: true, breaks: true })
  return DOMPurify.sanitize(html, { ADD_ATTR: ['target'] })
}

const time = (at: number, locale: string): string =>
  at ? new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : ''

function Entry({ e }: { e: ChatEntry }): React.JSX.Element {
  const { t, locale } = useT()
  const html = useMemo(() => (e.role === 'assistant' ? renderMarkdown(e.text) : ''), [e.role, e.text])
  const [open, setOpen] = useState(false)
  if (e.role === 'tool') {
    return (
      <div className={`chat-tool${e.error ? ' chat-tool--error' : ''}`}>
        <button className="chat-tool__head" onClick={() => setOpen((o) => !o)} disabled={!e.result}>
          <span className="chat-tool__name">{e.tool}</span>
          <span className="chat-tool__summary">{e.text}</span>
          {e.result && <span className="chat-tool__toggle">{open ? '−' : '+'}</span>}
        </button>
        {open && e.result && <pre className="chat-tool__result">{e.result}</pre>}
      </div>
    )
  }
  return (
    <div className={`chat-msg chat-msg--${e.role}`}>
      <div className="chat-msg__meta">
        {e.role === 'user' ? t('canvas.chat.you') : e.role === 'spacepart' ? 'CodingParty' : 'Claude'} · {time(e.at, locale)}
      </div>
      {e.role === 'assistant' ? (
        // eslint-disable-next-line react/no-danger
        <div className="chat-msg__body chat-md" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <div className="chat-msg__body chat-msg__plain">{e.text}</div>
      )}
    </div>
  )
}

// Visão de conversa do Claude Code: as respostas formatadas (títulos, listas, tabelas, código),
// as ferramentas usadas (clique para ver o resultado) e um campo para escrever. É a mesma
// conversa do terminal, lida do arquivo que o Claude Code grava.
export function ChatView({ id, cwd, working }: { id: string; cwd: string; working: boolean }): React.JSX.Element {
  const { t } = useT()
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [draft, setDraft] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    let alive = true
    const load = (): void => {
      window.spacepart.pty.chat(id, cwd).then((list) => {
        if (!alive) return
        setEntries((prev) => (prev.length === list.length && prev.at(-1)?.text === list.at(-1)?.text && prev.at(-1)?.result === list.at(-1)?.result ? prev : list))
      })
    }
    load()
    const timer = setInterval(load, POLL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [id, cwd])

  // Rola até o fim quando chega coisa nova, se a pessoa já estava no fim
  useEffect(() => {
    const el = listRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [entries])

  const send = (): void => {
    const text = draft.trim()
    if (!text) return
    window.spacepart.pty.submit(id, text)
    setDraft('')
    stick.current = true
  }

  return (
    <div className="chat-view nodrag nowheel" data-chat-id={id}>
      <div
        className="chat-view__list"
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
        }}
      >
        {entries.length === 0 && (
          <p className="chat-view__empty">{t('canvas.chat.empty')}</p>
        )}
        {entries.map((e, i) => (
          <Entry key={i} e={e} />
        ))}
        {working && <div className="chat-view__working">{t('canvas.chat.working')}</div>}
      </div>
      <div className="chat-view__compose">
        <textarea
          className="input chat-view__input"
          rows={2}
          value={draft}
          placeholder={t('canvas.chat.placeholder')}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
        />
        <button className="button button--primary" disabled={!draft.trim()} onClick={send}>
          {t('canvas.chat.send')}
        </button>
      </div>
    </div>
  )
}
