import { useEffect, useMemo, useRef, useState } from 'react'
import type { OpenedFile } from '@shared/work'
import { useT } from '../i18n'
import { renderMarkdown } from '../terminal/markdown'
import { isPicture } from './attachments'
import { paint } from './paint'
import { showFile, useEditor } from './files'
import { choose, insertLine } from './state'
import { useImage } from './useImage'
import { Btn } from './ui'
import { errorText, work } from './work'

// Um arquivo aberto ao lado da conversa: ler, mudar uma coisinha e salvar

const LOOK_MS = 2500
const LINE = 20

const Picture = ({ path }: { path: string }): React.JSX.Element | null => {
  const src = useImage(path, 1200)
  return src ? <img className="cp-picture" src={src} alt="" /> : null
}

export function Editor({ where, root }: { where: string; root: string }): React.JSX.Element | null {
  const { t, tn } = useT()
  const open = useEditor((s) => s.files[where])
  const [file, setFile] = useState<OpenedFile | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [newer, setNewer] = useState(false)
  const [pretty, setPretty] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const colors = useRef<HTMLPreElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [find, setFind] = useState<string | null>(null)
  const painted = useMemo(() => paint(text, open?.path ?? ''), [text, open?.path])
  const dirty = file !== null && text !== file.text
  const state = useRef({ dirty, stamp: '' })
  state.current = { dirty, stamp: file?.stamp ?? '' }
  const path = open?.path ?? ''

  const load = async (): Promise<void> => {
    try {
      const now = await work.readFile(path)
      setFile(now)
      setText(now.text)
      setError('')
      setNewer(false)
    } catch (err) {
      setFile(null)
      setError(errorText(err))
    }
  }
  useEffect(() => {
    setFile(null)
    setPretty(/\.md$/i.test(path))
    void load()
    // O agente mexeu nele: mostra o novo, a não ser que a pessoa esteja mudando o texto
    const timer = setInterval(() => {
      if (document.hidden || !state.current.stamp) return
      void work.fileStamp(path).then((stamp) => {
        if (!stamp || stamp === state.current.stamp) return
        if (state.current.dirty) setNewer(true)
        else void load()
      }).catch(() => undefined)
    }, LOOK_MS)
    return () => clearInterval(timer)
  }, [path])
  useEffect(() => {
    const el = area.current
    if (!el || !file || !open?.line) return
    const start = file.text.split('\n').slice(0, open.line - 1).join('\n').length + (open.line > 1 ? 1 : 0)
    el.focus()
    el.setSelectionRange(start, start + (file.text.split('\n')[open.line - 1]?.length ?? 0))
    el.scrollTop = Math.max(0, (open.line - 6) * LINE)
  }, [file === null, open])

  if (!open) return null
  // Do ponto em que o cursor está, dando a volta
  const seek = (words: string, back = false): void => {
    const el = area.current
    if (!el || !words) return
    const [all, wanted] = [text.toLowerCase(), words.toLowerCase()]
    const at = back ? (el.selectionStart > 0 ? all.lastIndexOf(wanted, el.selectionStart - 1) : -1) : all.indexOf(wanted, el.selectionEnd)
    const found = at >= 0 ? at : back ? all.lastIndexOf(wanted) : all.indexOf(wanted)
    if (found < 0) return
    el.setSelectionRange(found, found + words.length)
    el.scrollTop = Math.max(0, text.slice(0, found).split('\n').length * LINE - el.clientHeight / 2)
  }
  const count = find ? text.toLowerCase().split(find.toLowerCase()).length - 1 : 0
  const openFind = (): void => {
    const el = area.current
    const picked = el ? text.slice(el.selectionStart, el.selectionEnd) : ''
    setFind(picked.includes('\n') ? '' : picked)
    requestAnimationFrame(() => search.current?.select())
  }
  const inside = path.toLowerCase().startsWith(`${root.toLowerCase()}\\`)
  const short = inside ? path.slice(root.length + 1).replace(/\\/g, '/') : path
  const save = async (force = false): Promise<void> => {
    if (!file) return
    try {
      const saved = await work.writeFile(path, text, force ? await work.fileStamp(path) : file.stamp)
      if (saved) {
        setFile(saved)
        setNewer(false)
        return
      }
    } catch (err) {
      return setError(errorText(err))
    }
    const pick = await choose<'mine' | 'theirs'>(t('con.edit.conflict'), [
      { label: t('con.edit.theirs'), hint: t('con.edit.theirsHint'), value: 'theirs' }, { label: t('con.edit.mine'), hint: t('con.edit.mineHint'), value: 'mine', danger: true }
    ])
    if (pick === 'mine') await save(true)
    if (pick === 'theirs') await load()
  }
  const close = async (): Promise<void> => {
    if (dirty && !(await choose(t('con.edit.leave', { name: short }), [{ label: t('con.back'), value: false }, { label: t('con.edit.lose'), value: true, danger: true }]))) return
    showFile(where)
  }
  const lines = text.split('\n').length
  const picture = isPicture(path)
  const markdown = /\.md$/i.test(path)
  return (
    <div className="cp-edit" aria-label={short}>
      <div className="cp-edit__bar">
        <span className="cp-edit__name" title={path}>{short}{dirty && ' *'}</span>
        <div className="cp-btns">
          {markdown && file && <Btn onClick={() => setPretty(!pretty)}>{t(pretty ? 'con.edit.write' : 'con.edit.read')}</Btn>}
          {dirty && <Btn strong title="Ctrl+S" onClick={() => void save()}>{t('con.edit.save')}</Btn>}
          {!pretty && file && !file.binary && !file.tooBig && !picture && <Btn title="Ctrl+F" onClick={openFind}>{t('con.edit.find')}</Btn>}
          <Btn onClick={() => {
            const at = area.current
            const [from, to] = at ? [at.selectionStart, at.selectionEnd].map((n) => text.slice(0, n).split('\n').length) : [1, 1]
            insertLine(`${/\s/.test(short) ? `"${short}"` : short}${from === to && !at?.selectionStart ? '' : `:${from}${to > from ? `-${to}` : ''}`} `)
          }}>{t('con.files.cite')}</Btn>
          <Btn onClick={() => window.spacepart.files.open(path)}>{t('con.files.open')}</Btn>
          <Btn onClick={() => void close()}>{t('con.close')}</Btn>
        </div>
      </div>
      {find !== null && (
        <div className="cp-edit__find">
          <input ref={search} className="cp-question__field" value={find} spellCheck={false} placeholder={t('con.edit.find')} aria-label={t('con.edit.find')} onChange={(e) => setFind(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                seek(find, e.shiftKey)
              } else if (e.key === 'Escape') {
                e.stopPropagation()
                setFind(null)
                area.current?.focus()
              }
            }} />
          <span className="cp-dim">{find && tn('con.edit.found', count)}</span>
          <Btn onClick={() => seek(find, true)} aria-label={t('con.edit.before')}>↑</Btn>
          <Btn onClick={() => seek(find)} aria-label={t('con.edit.after')}>↓</Btn>
        </div>
      )}
      {newer && <p className="cp-warn">{t('con.edit.newer')} <Btn onClick={() => void load()}>{t('con.edit.theirs')}</Btn></p>}
      {error && <p className="cp-error">{error}</p>}
      {picture ? <Picture path={path} /> : file && (file.binary || file.tooBig) ? <p className="cp-dim">{t(file.binary ? 'con.edit.binary' : 'con.edit.tooBig')}</p>
        : file && (pretty && markdown ? <div className="cp-md cp-edit__read" dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }} /> : (
          <div className="cp-edit__box">
            <div className="cp-edit__gutter" ref={gutter} aria-hidden="true">{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</div>
            <div className="cp-edit__page">
            <pre ref={colors} className="cp-edit__colors" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `${painted}\n` }} />
            <textarea ref={area} value={text} spellCheck={false} wrap="off" aria-label={short} onChange={(e) => setText(e.target.value)}
              onScroll={(e) => {
                const { scrollTop, scrollLeft } = e.currentTarget
                gutter.current!.scrollTop = scrollTop
                colors.current!.style.transform = `translate(${-scrollLeft}px, ${-scrollTop}px)`
              }}
              onKeyDown={(e) => {
                if (e.ctrlKey && e.code === 'KeyS') {
                  e.preventDefault()
                  void save()
                } else if (e.ctrlKey && e.code === 'KeyF') {
                  e.preventDefault()
                  openFind()
                } else if (e.key === 'Tab' && !e.shiftKey) {
                  e.preventDefault()
                  document.execCommand('insertText', false, text.includes('\n\t') ? '\t' : '  ')
                }
              }} />
            </div>
          </div>
        ))}
    </div>
  )
}
