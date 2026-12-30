import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t as translate, type Key } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { sound } from '../chime'
import { agentOf, everyone, interrupt, mainTargets, nameOf, send, stateNow, terminals, toggleTerminal, useAgents, goTo } from './agents'
import { isPicture } from './attachments'
import { runCommand } from './commands'
import { draftOf, setDraft, useDraft } from './drafts'
import { anim, shake, TIME } from './feel'
import { focusPane, MAIN, type TalkRef } from './panes'
import { Queue } from './Queue'
import { fold } from './refs'
import { choose, currentTab, fillLine, focusLine, lineField, say, useShell } from './state'
import { useTalk, useTalkState } from './talks'
import { Tuning } from './tune'
import { useImage } from './useImage'
import { suggest, triggerAt, type Suggestion, type Trigger } from './suggest'
import { Btn } from './ui'
import { firstRequest } from './wizard'

const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
const HISTORY = 60
const NOBODY: TerminalFlowNode = { id: '', type: 'terminal', data: { title: '', kind: 'shell', cwd: '' } }
const history: string[] = []

// "@Nome texto": o maior nome que combina com o começo
function addressee(text: string): { agents: ReturnType<typeof terminals>; rest: string } | null {
  if (!text.startsWith('@')) return null
  const clean = fold(text.slice(1))
  const starts = (name: string): boolean => clean.startsWith(fold(name)) && /^(\s|,|:|$)/.test(clean.slice(fold(name).length))
  for (const word of ['todos', 'all']) if (starts(word)) return { agents: everyone(), rest: text.slice(word.length + 1).replace(/^[\s,:]+/, '') }
  const agent = [...terminals()].sort((a, b) => b.data.title.length - a.data.title.length).find((entry) => starts(entry.data.title))
  return agent ? { agents: [agent], rest: text.slice(agent.data.title.length + 1).replace(/^[\s,:]+/, '') } : null
}

export async function pickTarget(): Promise<void> {
  const options = terminals().map((agent) => ({ label: agent.data.title, hint: translate(`con.state.${stateNow(agent)}` as Key), value: agent.id }))
  if (everyone().length > 1) options.push({ label: translate('con.everyone'), hint: translate('con.everyoneHint'), value: 'all' })
  if (options.length < 2) return focusLine()
  const target = await choose(translate('con.line.pickTarget'), options)
  if (!target) return
  const { view, setView } = useWorkspace.getState()
  setView({ target, ...(view.solo ? { solo: target === 'all' ? undefined : target } : {}) })
}

const Thumb = ({ path, onDrop }: { path: string; onDrop(): void }): React.JSX.Element => {
  const { t } = useT()
  const src = useImage(path, 160)
  return <button type="button" className="cp-thumb" title={t('con.line.dropImage')} aria-label={t('con.line.dropImage')} onClick={onDrop}>{src && <img src={src} alt="" />}</button>
}

// talk: a linha de um painel, que fala sempre com a mesma conversa. Sem ela, é a da coluna principal
export function Line({ talk: ref, active }: { talk?: TalkRef; active?: boolean }): React.JSX.Element {
  const { t } = useT()
  const solo = useWorkspace((s) => s.view.solo)
  const project = useWorkspace((s) => (s.loaded ? s.workspaceId : ''))
  // O rascunho é da conversa: trocar de conversa troca o que está na linha
  const key = ref?.id ?? ((project && solo) || project || 'inicio')
  const { text, images } = useDraft(key)
  const setText = (value: string | ((now: string) => string)): void => setDraft(key, { text: typeof value === 'function' ? value(draftOf(key).text) : value })
  const [items, setItems] = useState<Suggestion[]>([])
  const [at, setAt] = useState(0)
  const trigger = useRef<Trigger | null>(null)
  const asked = useRef(0)
  const past = useRef(-1)
  const field = useRef<HTMLTextAreaElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLDivElement>(null)

  const loaded = useWorkspace((s) => s.loaded)
  const view = useWorkspace((s) => s.view)
  const projects = useShell((s) => s.projects)
  const keyboardIn = useShell((s) => s.keyboardIn)
  const everybody = useAgents()
  const talk = useTalk(ref?.id)
  const paneState = useTalkState(talk?.agent ?? NOBODY, talk?.workspaceId ?? '')
  const agents = talk ? [{ agent: talk.agent, state: paneState }] : ref ? [] : everybody
  const inProject = Boolean(ref) || (loaded && !projects)
  const receivers = (): TerminalFlowNode[] => (talk ? [talk.agent] : mainTargets())
  const [current] = receivers()
  const state = agents.find(({ agent }) => agent.id === current?.id)?.state
  const tab = currentTab()
  const waiting = agents.find((entry) => entry.state === 'waiting')?.agent

  // Cresce com o texto, até um limite
  useLayoutEffect(() => {
    const el = field.current!
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text])

  const closeMenu = (): void => {
    asked.current++
    trigger.current = null
    setItems([])
  }
  const lookUp = async (value: string, caret: number): Promise<void> => {
    const now = triggerAt(value.slice(0, caret))
    if (!now || (now.mark !== '/' && !inProject)) return closeMenu()
    const turn = ++asked.current
    trigger.current = now
    const found = await suggest(now)
    if (turn !== asked.current) return
    setItems(found)
    setAt(0)
  }
  const write = (value: string, caret = value.length): void => {
    setText(value)
    requestAnimationFrame(() => field.current?.setSelectionRange(caret, caret))
  }
  useEffect(closeMenu, [key])

  useEffect(() => {
    const fill = (e: Event): void => {
      // Só a linha do painel ativo
      if (lineField() !== field.current) return
      const value = (e as CustomEvent<string>).detail
      write(value)
      field.current?.focus()
      if (value === '/') void lookUp(value, 1)
    }
    window.addEventListener('cp-fill', fill)
    return () => window.removeEventListener('cp-fill', fill)
  })

  const open = items.length > 0
  useEffect(() => {
    if (!open) return
    ;[...(menu.current?.children ?? [])].slice(0, 12).forEach((el, i) => anim(el, [{ transform: 'translateY(6px)', opacity: 0 }, { transform: 'none', opacity: 1 }], TIME.quick, { delay: i * 14, fill: 'backwards' }))
  }, [open])
  useEffect(() => void menu.current?.children[at]?.scrollIntoView({ block: 'nearest' }), [at, items])

  const complete = (item: Suggestion): void => {
    const now = trigger.current
    if (!now) return
    const caret = field.current!.selectionStart
    // Pasta: continua procurando dentro dela
    const space = item.insert.endsWith('/') ? '' : ' '
    const start = now.start + item.insert.length + space.length
    const value = `${text.slice(0, now.start)}${item.insert}${space}${text.slice(caret).replace(/^\s/, '')}`
    closeMenu()
    write(value, start)
    field.current!.focus()
    if (!space) void lookUp(value, start)
  }
  const use = (item: Suggestion): void => {
    if (!item.command) return complete(item)
    closeMenu()
    setText('')
    void submit(`/${item.command}`)
  }

  // now: vai já, sem esperar o agente terminar
  const submit = async (value: string, now = false): Promise<void> => {
    const typed = value.trim()
    const pictures = typed.startsWith('/') ? [] : images
    if (!typed && !pictures.length) return
    const clean = pictures.map((path) => t('agenttext.composer.image', { path })).join('') + typed
    closeMenu()
    setDraft(key, { text: '', images: pictures.length ? [] : images })
    const refuse = (back: string): void => {
      setDraft(key, { text: back, images })
      shake(line.current)
    }
    past.current = -1
    if (typed && history[0] !== typed) history.unshift(typed)
    history.length = Math.min(history.length, HISTORY)
    if (typed.startsWith('/')) {
      if ((await runCommand(typed)) !== 'ok') refuse(typed)
      return
    }
    // O painel manda sempre para o agente dele, qualquer que seja o que está ativo agora
    if (ref) {
      if (!talk || !send([talk.agent], clean, now)) refuse(typed)
      return
    }
    if (!useWorkspace.getState().loaded || useShell.getState().projects) return refuse(typed)
    if (!terminals().length) {
      if (!(await firstRequest(clean))) refuse(typed)
      return
    }
    const to = addressee(typed)
    if (typed.startsWith('@') && !to) {
      say(t('con.line.nobody', { name: typed.slice(1).split(/\s/)[0] }))
      return refuse(typed)
    }
    if (to && !to.rest) return refuse(`${typed} `)
    const agentsTo = to?.agents ?? mainTargets()
    if (!send(agentsTo, to ? clean.slice(0, clean.length - typed.length) + to.rest : clean, now)) refuse(typed)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.nativeEvent.isComposing) return
    const take = (run: () => void): void => {
      e.preventDefault()
      e.stopPropagation()
      run()
    }
    if (open) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (step) return take(() => setAt((at + step + items.length) % items.length))
      if (e.key === 'Tab') return take(() => complete(items[at]))
      if (e.key === 'Enter' && !e.shiftKey) return take(() => use(items[at]))
      if (e.key === 'Escape') return take(closeMenu)
    }
    if (e.key === 'Enter' && !e.shiftKey) return take(() => void submit(text, e.ctrlKey))
    if (e.key === 'Backspace' && !text && images.length) return take(() => setDraft(key, { images: images.slice(0, -1) }))
    // Seta para cima numa linha vazia traz o que já foi escrito
    const step = { ArrowUp: 1, ArrowDown: -1 }[e.key]
    if (step && (!text || past.current >= 0) && (past.current + step < history.length)) {
      const next = Math.max(-1, past.current + step)
      if (next === past.current) return
      take(() => {
        past.current = next
        write(history[next] ?? '')
      })
    }
  }

  const onPaste = async (e: React.ClipboardEvent): Promise<void> => {
    const image = [...e.clipboardData.items].find((item) => IMAGE_EXT[item.type])
    const file = image?.getAsFile()
    if (!image || !file) return
    e.preventDefault()
    const path = await window.spacepart.app.saveAttachment(new Uint8Array(await file.arrayBuffer()), IMAGE_EXT[image.type])
    setDraft(key, { images: [...draftOf(key).images, path] })
  }
  const insert = (piece: string): void => {
    const caret = field.current!.selectionStart
    setText((value) => `${value.slice(0, caret)}${piece}${value.slice(caret)}`)
    requestAnimationFrame(() => field.current?.setSelectionRange(caret + piece.length, caret + piece.length))
    field.current!.focus()
  }

  const placeholder = keyboardIn && (ref ? keyboardIn === ref.id : agentOf(keyboardIn))
    ? t('con.line.keyboardIn', { name: nameOf(keyboardIn) })
    : !inProject ? t('con.line.noProject') : !agents.length ? t('con.line.first') : state === 'working' ? t('con.line.busy') : talk ? t('con.line.writeTo', { name: talk.agent.data.title }) : t('con.line.write')
  const away = keyboardIn && (!ref || keyboardIn === ref.id)
  const queues = (view.target === 'all' && !ref ? receivers() : current ? [current] : [])
  const target = view.target === 'all' && everyone().length > 1 ? t('con.line.team') : current?.data.title

  const menuId = `cp-menu-${ref?.id ?? MAIN}`
  return (
    <>
      {inProject && queues.map((agent) => <Queue key={agent.id} id={agent.id} />)}
      {images.length > 0 && <div className="cp-strip cp-line__images">{images.map((path) => <Thumb key={path} path={path} onDrop={() => setDraft(key, { images: images.filter((one) => one !== path) })} />)}</div>}
      <div className="cp-menu" id={menuId} ref={menu} role="listbox" aria-label={t('con.line.suggestions')} hidden={!open}>
        {items.map((item, i) => (
          <button key={`${item.name}${item.tag}`} type="button" id={`${menuId}-${i}`} className="cp-menu__item" role="option" tabIndex={-1} aria-selected={i === at}
            onMouseDown={(e) => e.preventDefault()} onMouseMove={() => i !== at && setAt(i)} onClick={() => use(item)}>
            <b>{item.name}</b>
            <span>{item.hint}</span>
            <span>{item.tag}</span>
          </button>
        ))}
      </div>
      <div className={`cp-line${away ? ' is-away' : ''}`} ref={line}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const paths = [...e.dataTransfer.files].map((file) => window.spacepart.files.pathOf(file)).filter(Boolean)
          const pictures = paths.filter(isPicture)
          if (pictures.length) setDraft(key, { images: [...draftOf(key).images, ...pictures] })
          insert(paths.filter((path) => !isPicture(path)).map((path) => `"${path}" `).join(''))
        }}>
        {inProject && !ref && agents.length > 0 && <button type="button" className="cp-line__to" title={t('con.line.pickTarget')} onClick={() => void pickTarget()}>{t('con.line.to', { name: target })}</button>}
        <span className="cp-line__arrow" aria-hidden="true">›</span>
        <textarea ref={field} className="cp-line__field" rows={1} value={text} placeholder={placeholder} spellCheck={false} autoFocus={!ref || active}
          role="combobox" aria-label={t('con.line.label')} aria-controls={menuId} aria-expanded={open} aria-activedescendant={open ? `${menuId}-${at}` : undefined}
          onChange={(e) => {
            sound.key()
            past.current = -1
            setText(e.target.value)
            void lookUp(e.target.value, e.target.selectionStart)
          }}
          onKeyDown={onKeyDown} onPaste={(e) => void onPaste(e)} onBlur={() => setTimeout(closeMenu, 120)} />
        {inProject && (
          <span className="cp-line__actions">
            {!ref && tab === 'console' && current && <Btn onClick={toggleTerminal}>{t(view.terminal ? 'con.line.seeConsole' : 'con.line.seeTerminal')}</Btn>}
            {(ref || tab === 'console') && current && state === 'working' && <Btn onClick={() => interrupt(current.id)}>{t('con.line.stop')}</Btn>}
            {!ref && waiting && tab !== 'console' && tab !== 'team' && <Btn tone="warn" title="Ctrl+Shift+A" onClick={() => goTo(waiting.id)}>{t('con.line.waiting', { name: waiting.data.title })}</Btn>}
            <Btn title={t('con.line.commands')} aria-label={t('con.line.commands')} onClick={() => (ref || focusPane(MAIN), fillLine('/'))}>/</Btn>
          </span>
        )}
      </div>
      {inProject && current && queues.length === 1 && <Tuning agent={current} workspaceId={talk?.workspaceId ?? project} />}
    </>
  )
}
