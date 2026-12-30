import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { t, type Key } from '@shared/i18n'
import { useT } from '../i18n'
import { useWorkspace } from '../store/workspace'
import { commands, hintOf, nameOfCommand, runCommand } from './commands'
import { openPath } from './files'
import { openTalk } from './open'
import { openProject, projectFolder } from './projects'
import { fold } from './refs'
import { focusLine, openTab } from './state'
import { talkName, useTalks } from './talks'
import { work } from './work'

// Ctrl+K: conversas (pelo nome e pelo que foi dito), arquivos, notas, tarefas, projetos e comandos

const EACH = 6
const useSearch = create<{ open: boolean }>(() => ({ open: false }))
export const openSearch = (): void => useSearch.setState((s) => ({ open: !s.open }))

interface Found {
  key: string
  group: 'talk' | 'said' | 'file' | 'note' | 'project' | 'command'
  name: string
  hint: string
  run(aside: boolean): void
}

function quick(text: string): Found[] {
  const words = fold(text).split(/\s+/).filter(Boolean)
  const fits = (...parts: (string | undefined)[]): boolean => words.every((word) => fold(parts.filter(Boolean).join(' ')).includes(word))
  const { projects } = useTalks.getState()
  const { nodes } = useWorkspace.getState()
  const talks = projects.flatMap((project) => project.talks.map((talk) => ({ project, talk }))).filter(({ project, talk }) => fits(talkName(talk.data, talk.topic), talk.data.title, project.name))
    .sort((a, b) => b.talk.at - a.talk.at).slice(0, EACH)
  return [
    ...talks.map(({ project, talk }): Found => ({ key: `t${talk.id}`, group: 'talk', name: talkName(talk.data, talk.topic), hint: `${talk.data.title} · ${project.name}`, run: (aside) => void openTalk({ id: talk.id, workspaceId: project.id }, aside) })),
    ...(words.length ? nodes.flatMap((node): Found[] => {
      if (node.type === 'note' && fits(node.data.title, node.data.text)) return [{ key: node.id, group: 'note', name: node.data.title, hint: node.data.text.replace(/\s+/g, ' ').slice(0, 90), run: () => openTab('notes') }]
      if (node.type !== 'board') return []
      return node.data.tasks.filter((task) => fits(task.title, task.detail)).map((task) => ({ key: `${node.id}${task.id}`, group: 'note', name: `#${task.id} ${task.title}`, hint: node.data.title, run: () => void import('./board').then(({ openTask }) => openTask(node.id, task.id)) }))
    }).slice(0, EACH) : []),
    ...projects.filter((project) => project.folder && fits(project.name, project.folder)).slice(0, EACH).map((project): Found => ({ key: `p${project.id}`, group: 'project', name: project.name, hint: project.folder, run: () => void openProject(project.id) })),
    ...(words.length ? commands().filter((command) => fits(command.pt, command.en, hintOf(command))).slice(0, EACH).map((command): Found => ({ key: `c${command.id}`, group: 'command', name: `/${nameOfCommand(command)}`, hint: hintOf(command), run: () => void runCommand(`/${nameOfCommand(command)}`) })) : [])
  ]
}

async function slow(text: string): Promise<Found[]> {
  const root = projectFolder()
  const [files, hits] = await Promise.all([root ? work.findFiles(root, text).catch(() => []) : [], text.length > 2 ? work.searchTalks(text).catch(() => []) : []])
  const { projects } = useTalks.getState()
  return [
    ...files.slice(0, EACH).map((path): Found => ({ key: `f${path}`, group: 'file', name: path.slice(path.lastIndexOf('/') + 1), hint: path, run: () => void openPath(`${root}\\${path.replace(/\//g, '\\')}`) })),
    ...hits.slice(0, EACH * 2).map((hit, i): Found => {
      const project = projects.find((one) => one.id === hit.workspaceId)
      const talk = project?.talks.find((one) => one.id === hit.id)
      return { key: `s${i}${hit.id}`, group: 'said', name: talk ? talkName(talk.data, talk.topic) : t('con.rail.noTopic'), hint: hit.text, run: (aside) => void openTalk({ id: hit.id, workspaceId: hit.workspaceId }, aside) }
    })
  ]
}

const ORDER: Found['group'][] = ['talk', 'file', 'note', 'project', 'command', 'said']

export function Search(): React.JSX.Element | null {
  const open = useSearch((s) => s.open)
  return open ? <Box /> : null
}

function Box(): React.JSX.Element {
  const { t: tr } = useT()
  const [text, setText] = useState('')
  const [late, setLate] = useState<Found[]>([])
  const [at, setAt] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  useTalks((s) => s.projects)
  const items = [...quick(text), ...late].sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group))
  const close = (): void => {
    useSearch.setState({ open: false })
    focusLine()
  }
  useEffect(() => {
    setAt(0)
    if (!text.trim()) return setLate([])
    let alive = true
    const timer = setTimeout(() => void slow(text.trim()).then((found) => alive && setLate(found)), 180)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [text])
  useEffect(() => void list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }), [at])
  const use = (item: Found | undefined, aside: boolean): void => {
    if (!item) return
    close()
    item.run(aside)
  }
  return (
    <div className="cp-search" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="cp-search__box" role="dialog" aria-label={tr('con.search.title')}>
        <input autoFocus value={text} placeholder={tr('con.search.hint')} aria-label={tr('con.search.title')} spellCheck={false} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
            if (step && items.length) {
              e.preventDefault()
              setAt((at + step + items.length) % items.length)
            } else if (e.key === 'Enter') use(items[at], e.altKey || e.ctrlKey)
            else if (e.key === 'Escape') {
              e.stopPropagation()
              close()
            }
          }} />
        <div className="cp-search__list" ref={list} role="listbox" aria-label={tr('con.search.title')}>
          {items.map((item, i) => (
            <div key={item.key}>
              {items[i - 1]?.group !== item.group && <p className="cp-dim">{tr(`con.search.${item.group}` as Key)}</p>}
              <button type="button" role="option" aria-selected={i === at} className="cp-menu__item" tabIndex={-1} onMouseMove={() => i !== at && setAt(i)} onClick={(e) => use(item, e.altKey || e.ctrlKey)}><b>{item.name}</b><span>{item.hint}</span><span /></button>
            </div>
          ))}
          {!items.length && <p className="cp-dim">{tr('con.search.none')}</p>}
        </div>
        <p className="cp-question__foot">{tr('con.search.foot')}</p>
      </div>
    </div>
  )
}
