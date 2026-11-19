import { memo, useCallback, useEffect, useState } from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import type { DirEntry, DirListing } from '@shared/ipc'
import { Icon } from '../components/Icon'
import { nodeSize, useWorkspace, type TreeFlowNode } from '../store/workspace'
import { currentTerminalId } from './actions'
import { EditableTitle } from './EditableTitle'
import { NodeHandles } from './NodeHandles'
import { NodeMenu } from './NodeMenu'
import { useT } from '../i18n'
import { t as agentText } from '@shared/i18n'

// Cita um caminho no Composer: num agente ligado à árvore, no atual ou no primeiro que houver
function cite(treeId: string, path: string): void {
  const ws = useWorkspace.getState()
  const linked = ws.edges.flatMap((e) => (e.source === treeId ? [e.target] : e.target === treeId ? [e.source] : []))
  const target =
    ws.nodes.find((n) => n.type === 'terminal' && linked.includes(n.id))?.id ??
    currentTerminalId() ??
    ws.nodes.find((n) => n.type === 'terminal')?.id
  if (!target) return
  const draft = ws.drafts[target] ?? ''
  ws.setDraft(target, `${draft}${draft && !draft.endsWith('\n') ? '\n' : ''}${agentText('agenttext.cite.file', { path })}\n`)
  ws.openComposer(target)
}

// Árvore de arquivos: uma pasta navegável no canvas. Ligada a um agente, a pasta aparece no
// "spacepart list" dele. Abrir nunca executa programas nem scripts (ver main/files.ts).
export const TreeNode = memo(function TreeNode({ id, data, selected }: NodeProps<TreeFlowNode>): React.JSX.Element {
  const { t } = useT()
  const { renameNode, removeNodes } = useWorkspace.getState()
  // Muda ao atualizar, para as pastas abertas lerem de novo
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((r) => r + 1), [])

  // Volta para o app depois de mexer nos arquivos: a árvore lê de novo
  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])

  const putOnCanvas = (path: string): void => {
    const ws = useWorkspace.getState()
    const self = ws.nodes.find((n) => n.id === id)
    if (!self) return
    const created = ws.addFiles([path], { x: self.position.x + nodeSize(self).width + 40, y: self.position.y })
    created.forEach((fileId) => ws.link(id, fileId))
  }

  return (
    <div className={`tree-node${selected ? ' is-selected' : ''}`}>
      <NodeResizer minWidth={240} minHeight={200} isVisible={selected} lineClassName="node-resize-line" handleClassName="node-resize-handle" />
      <NodeHandles />
      <header className="node-header node-drag">
        <Icon name="tree" size={15} className="file-node__icon" />
        <EditableTitle className="node-title" value={data.title} onChange={(title) => renameNode(id, title)} />
        <span className="node-spacer" />
        <button className="icon-button nodrag" title={t('canvas.tree.refresh')} onClick={refresh}>
          <Icon name="restart" size={14} />
        </button>
        <NodeMenu
          items={[
            { label: t('canvas.openFolder'), icon: 'folder', onClick: () => window.spacepart.openFolder(data.root) },
            { label: t('canvas.copyPath'), icon: 'copy', onClick: () => window.spacepart.clipboard.writeText(data.root) },
            null,
            { label: t('canvas.removeFromCanvas'), icon: 'close', danger: true, onClick: () => removeNodes([id]) }
          ]}
        />
      </header>
      <div className="tree-node__path" title={data.root}>
        {data.root}
      </div>
      <div className="tree-node__body nodrag nowheel nopan">
        <Folder path={data.root} depth={0} revision={revision} treeId={id} onPlace={putOnCanvas} />
      </div>
    </div>
  )
})

function Folder({
  path,
  depth,
  revision,
  treeId,
  onPlace
}: {
  path: string
  depth: number
  revision: number
  treeId: string
  onPlace(path: string): void
}): React.JSX.Element {
  const { t } = useT()
  const [listing, setListing] = useState<DirListing | null>(null)
  useEffect(() => {
    let alive = true
    void window.spacepart.files.list(path).then((l) => alive && setListing(l))
    return () => {
      alive = false
    }
  }, [path, revision])

  if (!listing) return <div className="tree-node__note" style={{ paddingLeft: 12 + depth * 14 }}>{t('canvas.tree.reading')}</div>
  if (!listing.exists) return <div className="tree-node__note" style={{ paddingLeft: 12 + depth * 14 }}>{t('canvas.tree.missing')}</div>
  if (!listing.entries.length) return <div className="tree-node__note" style={{ paddingLeft: 12 + depth * 14 }}>{t('canvas.tree.empty')}</div>
  return (
    <>
      {listing.entries.map((entry) => (
        <Row key={entry.path} entry={entry} depth={depth} revision={revision} treeId={treeId} onPlace={onPlace} />
      ))}
      {listing.truncated && <div className="tree-node__note" style={{ paddingLeft: 12 + depth * 14 }}>{t('canvas.tree.truncated')}</div>}
    </>
  )
}

function Row({
  entry,
  depth,
  revision,
  treeId,
  onPlace
}: {
  entry: DirEntry
  depth: number
  revision: number
  treeId: string
  onPlace(path: string): void
}): React.JSX.Element {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="tree-row" style={{ paddingLeft: 6 + depth * 14 }}>
        <button
          className="tree-row__main"
          title={entry.folder ? entry.path : t('canvas.tree.fileHint', { path: entry.path })}
          onClick={() => entry.folder && setOpen((o) => !o)}
          onDoubleClick={() => !entry.folder && window.spacepart.files.open(entry.path)}
        >
          <span className={`tree-row__caret${open ? ' is-open' : ''}`}>{entry.folder && <Icon name="chevronRight" size={11} />}</span>
          <Icon name={entry.folder ? 'folder' : 'file'} size={14} className="tree-row__icon" />
          <span className="tree-row__name">{entry.name}</span>
        </button>
        <span className="tree-row__actions">
          <button className="icon-button" title={t('canvas.citeInComposer')} onClick={() => cite(treeId, entry.path)}>
            <Icon name="pencil" size={13} />
          </button>
          <button className="icon-button" title={t('canvas.tree.place')} onClick={() => onPlace(entry.path)}>
            <Icon name="plus" size={13} />
          </button>
          <button className="icon-button" title={t('canvas.showInFolder')} onClick={() => window.spacepart.files.reveal(entry.path)}>
            <Icon name="folder" size={13} />
          </button>
        </span>
      </div>
      {entry.folder && open && <Folder path={entry.path} depth={depth + 1} revision={revision} treeId={treeId} onPlace={onPlace} />}
    </>
  )
}
