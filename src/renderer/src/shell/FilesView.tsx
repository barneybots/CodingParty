import { useEffect, useState } from 'react'
import type { DirEntry, DirListing } from '@shared/ipc'
import { useT } from '../i18n'
import { useWorkspace, type AppNode } from '../store/workspace'
import { Access } from './Access'
import { Editor } from './Editor'
import { showFile, useEditor } from './files'
import { MAIN } from './panes'
import { projectFolder } from './projects'
import { insertLine } from './state'
import { share } from './teams'
import { Btn, Empty } from './ui'

type Pinned = Extract<AppNode, { type?: 'file' | 'tree' }>
const pathOf = (node: Pinned): string => (node.type === 'tree' ? node.data.root : node.data.path)

// Dentro do projeto o caminho curto basta; fora dele vai inteiro
function cite(path: string): void {
  const root = projectFolder()
  const inside = root && path.toLowerCase().startsWith(`${root.toLowerCase()}\\`)
  const short = inside ? path.slice(root.length + 1).replace(/\\/g, '/') : path
  insertLine(/\s/.test(short) ? `"${short}" ` : `${short} `)
}

// Uma pasta ou um arquivo que os agentes recebem na lista do que existe no projeto
function pin(entry: { path: string; folder: boolean }): void {
  const store = useWorkspace.getState()
  const id = entry.folder ? store.addTree(entry.path) : store.addFiles([entry.path])[0]
  if (id) share(id)
}

// Num painel: os arquivos da pasta daquele agente
export function FilesOf({ root, where }: { root: string; where: string }): React.JSX.Element {
  const { t } = useT()
  const open = useEditor((s) => s.files[where])
  const [revision, setRevision] = useState(0)
  if (open) return <Editor key={open.path} where={where} root={root} />
  return (
    <div className="cp-page">
      <div className="cp-page__top"><p className="cp-dim cp-side__path">{root}</p><Btn onClick={() => setRevision(revision + 1)}>{t('con.files.refresh')}</Btn></div>
      <div className="cp-files" role="tree" aria-label={root}><Folder path={root} depth={0} revision={revision} where={where} /></div>
    </div>
  )
}

export function FilesView(): React.JSX.Element {
  const { t } = useT()
  const nodes = useWorkspace((s) => s.nodes)
  useWorkspace((s) => s.lastCwd)
  const [revision, setRevision] = useState(0)
  const open = useEditor((s) => s.files[MAIN])
  const pinned = nodes.filter((node): node is Pinned => node.type === 'file' || node.type === 'tree')
  const root = projectFolder()
  // De volta ao app depois de mexer nos arquivos: lê de novo
  useEffect(() => {
    const refresh = (): void => setRevision((n) => n + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  if (open) return <Editor key={open.path} where={MAIN} root={root} />
  if (!root && !pinned.length) return <Empty text={t('con.home.noFolderYet')} />
  return (
    <div className="cp-page">
      <div className="cp-page__top">
        <p className="cp-dim cp-side__path">{root}</p>
        <div className="cp-btns">
          <Btn onClick={() => window.spacepart.openFolder(root)}>{t('con.home.showFolder')}</Btn>
          <Btn onClick={() => setRevision(revision + 1)}>{t('con.files.refresh')}</Btn>
        </div>
      </div>
      {pinned.length > 0 && (
        <section className="cp-files__pinned">
          <h3>{t('con.files.pinned')}</h3>
          <p className="cp-dim">{t('con.files.pinnedHint')}</p>
          {pinned.map((node) => (
            <div key={node.id} className="cp-setting">
              {node.type === 'tree' ? <Row entry={{ name: node.data.title, path: node.data.root, folder: true }} depth={0} revision={revision} />
                : <Row entry={{ name: node.data.title, path: node.data.path, folder: false }} depth={0} revision={revision} />}
              <p className="cp-dim cp-side__path">{pathOf(node)}</p>
              <Access id={node.id} />
              <div className="cp-btns"><Btn onClick={() => useWorkspace.getState().removeNodes([node.id])}>{t('con.files.unpin')}</Btn></div>
            </div>
          ))}
        </section>
      )}
      {root && <div className="cp-files" role="tree" aria-label={root}><Folder path={root} depth={0} revision={revision} /></div>}
    </div>
  )
}

const pad = (depth: number): React.CSSProperties => ({ paddingLeft: `${depth * 2}ch` })

function Folder({ path, depth, revision, where = MAIN }: { path: string; depth: number; revision: number; where?: string }): React.JSX.Element {
  const { t } = useT()
  const [listing, setListing] = useState<DirListing | null>(null)
  useEffect(() => {
    let alive = true
    void window.spacepart.files.list(path).then((list) => alive && setListing(list))
    return () => {
      alive = false
    }
  }, [path, revision])
  const note = !listing ? t('con.boot') : !listing.exists ? t('con.files.missing') : !listing.entries.length ? t('con.files.none') : ''
  if (note) return <p className="cp-dim" style={pad(depth)}>{note}</p>
  return (
    <>
      {listing!.entries.map((entry) => <Row key={entry.path} entry={entry} depth={depth} revision={revision} where={where} />)}
      {listing!.truncated && <p className="cp-dim" style={pad(depth)}>{t('con.files.truncated')}</p>}
    </>
  )
}

function Row({ entry, depth, revision, where = MAIN }: { entry: DirEntry; depth: number; revision: number; where?: string }): React.JSX.Element {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="cp-file" style={pad(depth)} role="treeitem" aria-expanded={entry.folder ? open : undefined}>
        <button type="button" className="cp-file__name" title={entry.path} onClick={() => (entry.folder ? setOpen(!open) : cite(entry.path))}>
          <span className="cp-file__mark" aria-hidden="true">{entry.folder ? (open ? '▾' : '▸') : ' '}</span>{entry.name}{entry.folder && <span className="cp-dim">/</span>}
        </button>
        <span className="cp-file__tools">
          {!entry.folder && <Btn onClick={() => showFile(where, entry.path)}>{t('con.files.openHere')}</Btn>}
          <Btn onClick={() => cite(entry.path)}>{t('con.files.cite')}</Btn>
          {!entry.folder && <Btn onClick={() => window.spacepart.files.open(entry.path)}>{t('con.files.open')}</Btn>}
          <Btn onClick={() => window.spacepart.files.reveal(entry.path)}>{t('con.files.reveal')}</Btn>
          <Btn title={t('con.files.pinHint')} onClick={() => pin(entry)}>{t('con.files.pin')}</Btn>
        </span>
      </div>
      {entry.folder && open && <Folder path={entry.path} depth={depth + 1} revision={revision} where={where} />}
    </>
  )
}
