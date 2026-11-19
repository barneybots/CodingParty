import { memo, useEffect, useRef } from 'react'
import { NodeResizer, type NodeProps } from '@xyflow/react'
import { useWorkspace, type NoteFlowNode } from '../store/workspace'
import { EditableTitle } from './EditableTitle'
import { NodeHandles } from './NodeHandles'
import { Icon } from '../components/Icon'
import { useT } from '../i18n'

export const NoteNode = memo(function NoteNode({ id, data, selected }: NodeProps<NoteFlowNode>): React.JSX.Element {
  const { t } = useT()
  const renameNode = useWorkspace((s) => s.renameNode)
  const removeNodes = useWorkspace((s) => s.removeNodes)
  const setNoteText = useWorkspace((s) => s.setNoteText)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const lastLength = useRef(data.text.length)

  // Quando um agente escreve na nota, rola até o fim para mostrar o que chegou
  useEffect(() => {
    const el = textRef.current
    if (el && data.text.length > lastLength.current && document.activeElement !== el) {
      el.scrollTop = el.scrollHeight
    }
    lastLength.current = data.text.length
  }, [data.text])

  return (
    // Cor escolhida (barra da seleção) vira o tom do cartão; sem cor, o âmbar do tema
    <div
      className={`note-node${data.color ? ' note-node--tinted' : ''}${selected ? ' is-selected' : ''}`}
      style={data.color ? ({ '--note-accent': data.color } as React.CSSProperties) : undefined}
    >
      <NodeResizer
        minWidth={180}
        minHeight={120}
        isVisible={selected}
        lineClassName="node-resize-line"
        handleClassName="node-resize-handle"
      />
      <NodeHandles />
      <header className="node-header node-drag">
        <span className="note-icon">✎</span>
        <EditableTitle className="node-title" value={data.title} onChange={(title) => renameNode(id, title)} />
        <span className="node-spacer" />
        <button className="icon-button icon-button--danger nodrag" title={t('canvas.note.delete')} onClick={() => removeNodes([id])}>
          <Icon name="close" size={14} />
        </button>
      </header>
      <textarea
        ref={textRef}
        className="note-node__text nodrag nowheel"
        value={data.text}
        placeholder={t('canvas.note.placeholder')}
        spellCheck={false}
        onChange={(e) => setNoteText(id, e.target.value)}
      />
    </div>
  )
})
