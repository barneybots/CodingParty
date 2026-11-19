import { memo, useEffect, useState } from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import type { FileInfo } from '@shared/ipc'
import { Icon } from '../components/Icon'
import { useWorkspace, type FileFlowNode } from '../store/workspace'
import { currentTerminalId } from './actions'
import { EditableTitle } from './EditableTitle'
import { NodeHandles } from './NodeHandles'
import { NodeMenu } from './NodeMenu'
import { useT } from '../i18n'
import { t as agentText } from '@shared/i18n'

const size = (bytes: number): string =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`

// Arquivo arrastado para o canvas: nome, caminho, tamanho e uma prévia (texto ou imagem).
// Ligado a um agente, ele aparece no "spacepart list" dele, com o caminho para ler.
export const FileNode = memo(function FileNode({ id, data, selected }: NodeProps<FileFlowNode>): React.JSX.Element {
  const { t } = useT()
  const { renameNode, removeNodes } = useWorkspace.getState()
  const [info, setInfo] = useState<FileInfo | null>(null)

  useEffect(() => {
    let alive = true
    window.spacepart.files.info(data.path).then((i) => alive && setInfo(i))
    return () => {
      alive = false
    }
  }, [data.path])

  // Cita o arquivo no Composer de um agente: um ligado a este arquivo, o atual ou o primeiro
  const cite = (): void => {
    const ws = useWorkspace.getState()
    const linked = ws.edges.flatMap((e) => (e.source === id ? [e.target] : e.target === id ? [e.source] : []))
    const target =
      ws.nodes.find((n) => n.type === 'terminal' && linked.includes(n.id))?.id ??
      currentTerminalId() ??
      ws.nodes.find((n) => n.type === 'terminal')?.id
    if (!target) return
    const draft = ws.drafts[target] ?? ''
    ws.setDraft(target, `${draft}${draft && !draft.endsWith('\n') ? '\n' : ''}${agentText('agenttext.cite.file', { path: data.path })}\n`)
    ws.openComposer(target)
  }

  return (
    <div className={`file-node${selected ? ' is-selected' : ''}`}>
      <NodeResizer minWidth={220} minHeight={120} isVisible={selected} lineClassName="node-resize-line" handleClassName="node-resize-handle" />
      <NodeHandles />
      <header className="node-header node-drag">
        <Icon name={info?.folder ? 'folder' : 'file'} size={15} className="file-node__icon" />
        <EditableTitle className="node-title" value={data.title} onChange={(title) => renameNode(id, title)} />
        <span className="node-spacer" />
        <NodeMenu
          items={[
            ...(info?.folder ? [] : [{ label: t('common.open'), icon: 'expand' as const, onClick: () => window.spacepart.files.open(data.path) }]),
            { label: t('canvas.showInFolder'), icon: 'folder', onClick: () => window.spacepart.files.reveal(data.path) },
            { label: t('canvas.copyPath'), icon: 'copy', onClick: () => window.spacepart.clipboard.writeText(data.path) },
            { label: t('canvas.citeInComposer'), icon: 'pencil', onClick: cite },
            null,
            { label: t('canvas.removeFromCanvas'), icon: 'close', danger: true, onClick: () => removeNodes([id]) }
          ]}
        />
      </header>
      <div className="file-node__body nowheel">
        <div className="file-node__path" title={data.path}>
          {data.path}
        </div>
        {info && !info.exists && <div className="file-node__missing">{t('canvas.file.missing')}</div>}
        {info?.exists && !info.folder && <div className="file-node__size">{size(info.size)}</div>}
        {info?.image && <img className="file-node__image" src={info.image} alt={data.title} draggable={false} />}
        {info?.text !== undefined && <pre className="file-node__text nodrag">{info.text || t('canvas.file.empty')}</pre>}
      </div>
    </div>
  )
})
