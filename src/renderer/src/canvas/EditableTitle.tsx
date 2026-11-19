import { useState } from 'react'
import { useT } from '../i18n'

interface Props {
  value: string
  onChange(value: string): void
  className?: string
}

// Título que vira campo de texto com duplo clique.
export function EditableTitle({ value, onChange, className }: Props): React.JSX.Element {
  const { t } = useT()
  const [draft, setDraft] = useState<string | null>(null)

  if (draft === null) {
    return (
      <span className={className} title={t('canvas.renameHint')} onDoubleClick={() => setDraft(value)}>
        {value}
      </span>
    )
  }

  const commit = (): void => {
    if (draft.trim() && draft.trim() !== value) onChange(draft.trim())
    setDraft(null)
  }

  return (
    <input
      className={`${className ?? ''} title-input nodrag`}
      value={draft}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setDraft(null)
      }}
    />
  )
}
