import { screenOptions, type ScreenOption } from './reading'
import { useEffect, useState } from 'react'
import type { Ask, AskAnswer } from '@shared/work'
import { useT } from '../i18n'
import { renderMarkdown } from '../terminal/markdown'
import { goTo, nameOf } from './agents'
import { Diff } from './Console'
import { useArrive } from './feel'
import { Btn } from './ui'
import { useWork, work } from './work'

// O que o agente pergunta, respondido aqui mesmo: permissão, pergunta com opções ou plano. O
// terminal dele mostra a mesma pergunta; quem responder primeiro vale.

function answer(ask: Ask, value: AskAnswer): void {
  useWork.setState((s) => ({ asks: s.asks.filter((one) => one.id !== ask.id) }))
  void work.answerAsk(ask.id, value)
}

export function AskCard({ ask, brief }: { ask: Ask; brief?: boolean }): React.JSX.Element {
  const { t } = useT()
  const ref = useArrive<HTMLDivElement>()
  const [why, setWhy] = useState<string | null>(null)
  const name = nameOf(ask.agentId)
  const title = t(ask.kind === 'plan' ? 'con.ask.plan' : ask.kind === 'question' ? 'con.ask.question' : 'con.ask.permission', { name })
  const deny = (): void => (why === null ? setWhy('') : answer(ask, { allow: false, reason: why.trim() || undefined }))
  return (
    <div className={`cp-call cp-ask${brief ? ' cp-guard' : ''}`} ref={ref} role="group" aria-label={title} data-ask={ask.kind}>
      <div className="cp-call__title">! {title}</div>
      {ask.kind === 'question' ? <Questions ask={ask} /> : (
        <>
          {ask.kind === 'plan' ? <div className="cp-md cp-ask__plan" dangerouslySetInnerHTML={{ __html: renderMarkdown(ask.plan ?? '') }} /> : (
            <>
              <p className="cp-dim">{t('con.ask.wants', { tool: ask.tool })}{ask.why && ` · ${ask.why}`}</p>
              <pre className="cp-ask__what">{ask.what}</pre>
              {ask.change && <Diff lines={ask.change.lines} />}
            </>
          )}
          {why !== null && <input className="cp-question__field" autoFocus value={why} placeholder={t(ask.kind === 'plan' ? 'con.ask.planChange' : 'con.ask.why')} aria-label={t('con.ask.why')} spellCheck={false}
            onChange={(e) => setWhy(e.target.value)} onKeyDown={(e) => {
              if (e.key === 'Enter') deny()
              if (e.key === 'Escape') setWhy(null)
            }} />}
          <div className="cp-btns cp-btns--end">
            <Btn onClick={() => goTo(ask.agentId)}>{t('con.line.seeTerminal')}</Btn>
            <Btn onClick={deny}>{t(ask.kind === 'plan' ? 'con.ask.change' : why === null ? 'con.ask.deny' : 'con.ask.denySend')}</Btn>
            {ask.always && <Btn title={t('con.ask.alwaysHint', { rule: ask.always })} onClick={() => answer(ask, { allow: true, always: true })}>{t('con.ask.always')}</Btn>}
            <Btn strong onClick={() => answer(ask, { allow: true })}>{t(ask.kind === 'plan' ? 'con.ask.approve' : 'con.ask.allow')}</Btn>
          </div>
        </>
      )}
    </div>
  )
}

function Questions({ ask }: { ask: Ask }): React.JSX.Element {
  const { t } = useT()
  const questions = ask.questions ?? []
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [other, setOther] = useState<Record<string, string>>({})
  const valueOf = (key: string): string[] => [...(picked[key] ?? []), ...(other[key]?.trim() ? [other[key].trim()] : [])]
  const send = (now = picked): void => answer(ask, { allow: true, answers: Object.fromEntries(questions.map(({ key }) => [key, [...(now[key] ?? []), ...(other[key]?.trim() ? [other[key].trim()] : [])]])) })
  // Uma pergunta de uma resposta só: o clique já responde
  const quick = questions.length === 1 && !questions[0].many
  const ready = questions.every(({ key }) => valueOf(key).length)
  return (
    <>
      {questions.map((question) => (
        <div key={question.key} className="cp-ask__question" role="group" aria-label={question.text}>
          <p>{question.text}</p>
          {question.options.map((option) => {
            const on = picked[question.key]?.includes(option.value) ?? false
            return (
              <button key={option.value} type="button" className="cp-option" aria-pressed={on} onClick={() => {
                const now = picked[question.key] ?? []
                const next = { ...picked, [question.key]: question.many ? (on ? now.filter((one) => one !== option.value) : [...now, option.value]) : [option.value] }
                setPicked(next)
                if (quick) send(next)
              }}>
                <b>{on ? '● ' : '○ '}{option.label}</b><span>{option.hint}</span>
              </button>
            )
          })}
          {question.open && <input className="cp-question__field" value={other[question.key] ?? ''} placeholder={t('con.ask.other')} aria-label={t('con.ask.other')} spellCheck={false}
            onChange={(e) => setOther({ ...other, [question.key]: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && ready && send()} />}
        </div>
      ))}
      <div className="cp-btns cp-btns--end">
        <Btn onClick={() => goTo(ask.agentId)}>{t('con.line.seeTerminal')}</Btn>
        <Btn onClick={() => answer(ask, { allow: false })}>{t('con.ask.skip')}</Btn>
        {(!quick || questions[0].open) && <Btn strong disabled={!ready} onClick={() => send()}>{t('con.ask.send')}</Btn>}
      </div>
    </>
  )
}

// ---------- Opções na tela do agente ----------

export function OptionButtons({ id, screen }: { id: string; screen: string }): React.JSX.Element | null {
  const [sent, setSent] = useState('')
  useEffect(() => setSent(''), [screen])
  const options = screenOptions(screen)
  if (!options.length) return null
  const press = async ({ key }: ScreenOption): Promise<void> => {
    setSent(key)
    await work.pressKeys(id, key)
    await new Promise((resolve) => setTimeout(resolve, 450))
    // Em alguns programas o número só escolhe; o Enter confirma, se ele ficou marcado
    const now = screenOptions(await window.spacepart.pty.screen(id, 30))
    if (now.length === options.length && now.find((option) => option.key === key)?.marked) await work.pressKeys(id, '\r')
  }
  return (
    <div className="cp-ask__screen">
      {options.map((option) => <Btn key={option.key} disabled={Boolean(sent)} onClick={() => void press(option)}>{option.key}. {option.label}</Btn>)}
    </div>
  )
}
