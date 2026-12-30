import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n'
import { shake, useArrive } from './feel'
import { MAIN, usePanes } from './panes'
import { useShell, type Question } from './state'

// A pergunta em linha: setas e Enter, número, ou clique. Esc desiste.
export function QuestionBox({ at }: { at: string }): React.JSX.Element | null {
  const question = useShell((s) => s.question)
  // O painel da pergunta fechou: ela aparece na coluna principal
  const lost = usePanes((s) => at === MAIN && !s.panes.some((pane) => pane.id === question?.at))
  return question && (question.at === at || lost) ? <Box key={question.title + String(question.options?.length)} question={question} /> : null
}

function Box({ question }: { question: Question }): React.JSX.Element {
  const { t } = useT()
  const { title, detail, options, field, foot, answer } = question
  const box = useArrive<HTMLDivElement>()
  const input = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const [text, setText] = useState(field?.value ?? '')

  useEffect(() => {
    if (!options) {
      input.current?.focus()
      // Num texto longo, uma tecla sem querer apagaria tudo
      const field = input.current
      if (field?.tagName === 'TEXTAREA') field.setSelectionRange(field.value.length, field.value.length)
      else field?.select()
    } else box.current?.querySelector('button')?.focus()
  }, [box, options])

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      return answer(null)
    }
    if (options) {
      const buttons = [...box.current!.querySelectorAll('button')]
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (step) {
        e.preventDefault()
        buttons[(buttons.indexOf(document.activeElement as HTMLButtonElement) + step + buttons.length) % buttons.length].focus()
      } else if (/^[1-9]$/.test(e.key)) buttons[Number(e.key) - 1]?.click()
    } else if (e.key === 'Enter' && !(field?.long && e.shiftKey)) {
      e.preventDefault()
      if (text.trim() || field?.empty) answer(text.trim())
      else shake(input.current)
    }
  }

  const props = { ref: input, className: 'cp-question__field', 'aria-label': title, placeholder: field?.placeholder, value: text, spellCheck: false }
  return (
    <div className="cp-question" ref={box} role="group" aria-label={title} onKeyDown={onKeyDown}>
      <p className="cp-question__title">{title}</p>
      {detail && <p className="cp-question__detail">{detail}</p>}
      {options?.map((option, i) => (
        <button key={i} type="button" className="cp-option" data-danger={option.danger || undefined} onClick={() => answer(option.value)} onMouseMove={(e) => e.currentTarget.focus()}>
          <b>{option.label}</b>
          <span>{option.hint}</span>
        </button>
      ))}
      {field && (field.long
        ? <textarea rows={Math.min(14, Math.max(4, text.split('\n').length))} {...props} onChange={(e) => setText(e.target.value)} />
        : <input maxLength={200} {...props} onChange={(e) => setText(e.target.value)} />)}
      <p className="cp-question__foot">{foot ?? t(options ? 'con.question.options' : 'con.question.field')}</p>
    </div>
  )
}
