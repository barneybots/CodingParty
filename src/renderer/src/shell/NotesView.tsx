import { useEffect, useRef } from 'react'
import { t as t0 } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace, type NoteFlowNode } from '../store/workspace'
import { Access } from './Access'
import { undoLast } from './agents'
import { useSlide } from './feel'
import { askText, openTab, say } from './state'
import { share } from './teams'
import { Btn, Empty } from './ui'

export async function newNote(title = ''): Promise<void> {
  const name = title || (await askText(t0('con.note.title'), t0('con.note.default')))
  if (!name) return
  const store = useWorkspace.getState()
  const id = store.addNote()
  store.renameNode(id, name)
  share(id)
  openTab('notes')
  setTimeout(() => document.querySelector<HTMLTextAreaElement>(`.cp-note[data-id="${id}"] textarea`)?.focus(), 60)
}

export function NotesView(): React.JSX.Element {
  const { t } = useT()
  const nodes = useWorkspace((s) => s.nodes)
  const notes = nodes.filter((node): node is NoteFlowNode => node.type === 'note')
  const area = useSlide<HTMLDivElement>('.cp-note', notes.map((note) => note.id).join())
  if (!notes.length) return <Empty text={t('con.note.empty')} action={t('con.note.new')} run={() => void newNote()} />
  return (
    <div className="cp-page" ref={area}>
      <div className="cp-page__top">
        <p className="cp-dim">{t('con.note.hint')}</p>
        <div className="cp-btns"><Btn strong data-cmd="note" onClick={() => void newNote()}>{t('con.note.new')}</Btn></div>
      </div>
      {notes.map((note) => <Note key={note.id} note={note} />)}
    </div>
  )
}

function Note({ note }: { note: NoteFlowNode }): React.JSX.Element {
  const { t } = useT()
  const field = useRef<HTMLTextAreaElement>(null)
  const length = useRef(note.data.text.length)
  const { text, title } = note.data
  // Um agente escreveu: mostra o que chegou
  useEffect(() => {
    const el = field.current
    if (el && text.length > length.current && document.activeElement !== el) el.scrollTop = el.scrollHeight
    length.current = text.length
  }, [text])
  const rename = async (): Promise<void> => {
    const name = await askText(t('con.note.title'), title)
    if (name) useWorkspace.getState().renameNode(note.id, name)
  }
  return (
    <article className="cp-note" data-id={note.id}>
      <header>
        <strong>{title}</strong>
        <span className="cp-btns">
          <Btn onClick={() => void rename()}>{t('con.home.rename')}</Btn>
          <Btn onClick={() => {
            useWorkspace.getState().removeNodes([note.id])
            say(t('con.note.removed', { name: title }), { label: t('con.undo'), run: undoLast })
          }}>{t('con.remove')}</Btn>
        </span>
      </header>
      <Access id={note.id} />
      <textarea ref={field} rows={Math.min(24, Math.max(6, text.split('\n').length + 1))} value={text} aria-label={title} placeholder={t('con.note.placeholder')} spellCheck={false} onChange={(e) => useWorkspace.getState().setNoteText(note.id, e.target.value)} />
    </article>
  )
}
