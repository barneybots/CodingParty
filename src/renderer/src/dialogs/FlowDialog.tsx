import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { hasActiveDeliveryReview } from '@shared/execution-plan'
import type { FlowStage } from '@shared/ipc'
import { AGENT_LABELS } from '@shared/ipc'
import { Icon } from '../components/Icon'
import { accessOf, setAccess } from '../shell/teams'
import { useWorkspace, type BoardFlowNode, type TerminalFlowNode } from '../store/workspace'
import { useT } from '../i18n'

const newStageId = (): string => `s-${crypto.randomUUID().slice(0, 8)}`

export function FlowDialog(): React.JSX.Element | null {
  const boardId = useWorkspace((s) => s.flowEditor)
  const board = useWorkspace((s) => s.nodes.find((n): n is BoardFlowNode => n.id === s.flowEditor && n.type === 'board'))
  if (!boardId || !board || board.data.executionBoard || hasActiveDeliveryReview(board.data)) return null
  return <FlowForm key={boardId} board={board} />
}

// Editor do fluxo de um quadro: as etapas em ordem, quem é responsável por cada uma, o que
// conta como pronto e para onde a tarefa volta se não passar. Ao salvar, os responsáveis
// ficam ligados ao quadro (para poderem marcar as tarefas como prontas).
function FlowForm({ board }: { board: BoardFlowNode }): React.JSX.Element {
  const { t } = useT()
  const terminals = useWorkspace(useShallow((s) => s.nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal')))
  const { setFlowEditor, setBoardData, renameNode } = useWorkspace.getState()
  const [title, setTitle] = useState(board.data.title)
  const [stages, setStages] = useState<FlowStage[]>(board.data.stages)
  const close = (): void => setFlowEditor(null)

  const update = (i: number, patch: Partial<FlowStage>): void =>
    setStages((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  const move = (i: number, step: -1 | 1): void =>
    setStages((all) => {
      const next = [...all]
      const [item] = next.splice(i, 1)
      next.splice(i + step, 0, item)
      return next
    })
  const remove = (i: number): void => setStages((all) => all.filter((_, j) => j !== i))
  const add = (): void =>
    setStages((all) => [...all.slice(0, -1), { id: newStageId(), name: t('execution.flow.stageN', { n: all.length }) }, ...all.slice(-1)])

  const tasksIn = (stageId: string): number => board.data.tasks.filter((task) => task.stage === stageId).length
  const removedWithTasks = board.data.stages.filter((s) => !stages.some((x) => x.id === s.id) && tasksIn(s.id) > 0)

  const save = (e: React.FormEvent): void => {
    e.preventDefault()
    const clean = stages
      .map((s) => ({ ...s, name: s.name.trim() || t('execution.flow.stage') }))
      // Volta para uma etapa que não existe mais = volta para a anterior
      .map((s, _, all) => (s.onFail && !all.some((x) => x.id === s.onFail) ? { ...s, onFail: undefined } : s))
    if (title.trim() && title.trim() !== board.data.title) renameNode(board.id, title.trim())
    setBoardData(board.id, { stages: clean })
    for (const s of clean) if (s.owner && accessOf(board.id, s.owner) === 'none') setAccess(board.id, [s.owner], 'write')
    close()
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog dialog--wide dialog--scroll flow-editor" onSubmit={save} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{t('execution.flow.title')}</h2>
        <p className="dialog__subtitle">
          {t('execution.flow.subtitle')}
        </p>

        <label className="field">
          <span className="field__label">{t('execution.flow.boardName')}</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>

        <div className="flow-stages">
          <div className="flow-stage flow-stage--head">
            <span />
            <span>{t('execution.flow.stage')}</span>
            <span>{t('execution.flow.owner')}</span>
            <span>{t('execution.flow.doneWhen')}</span>
            <span>{t('execution.flow.onFail')}</span>
            <span />
          </div>
          {stages.map((s, i) => (
            <div key={s.id} className="flow-stage">
              <span className="flow-stage__n">{i + 1}</span>
              <input className="input" aria-label={t('execution.flow.stageNameAria', { n: i + 1 })} value={s.name} onChange={(e) => update(i, { name: e.target.value })} />
              <select
                className="input"
                aria-label={t('execution.flow.ownerAria', { name: s.name })}
                value={s.owner ?? ''}
                onChange={(e) => update(i, { owner: e.target.value || undefined })}
              >
                <option value="">{i === stages.length - 1 ? t('execution.flow.nobodyEnd') : t('execution.flow.nobodyWait')}</option>
                {terminals.map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.data.title} · {AGENT_LABELS[term.data.kind]}
                  </option>
                ))}
              </select>
              <input
                className="input"
                aria-label={t('execution.flow.doneAria', { name: s.name })}
                placeholder={s.owner ? t('execution.flow.donePlaceholder') : ''}
                value={s.done ?? ''}
                disabled={!s.owner}
                onChange={(e) => update(i, { done: e.target.value || undefined })}
              />
              <select
                className="input"
                aria-label={t('execution.flow.onFailAria', { name: s.name })}
                value={s.onFail ?? ''}
                disabled={!s.owner || i === 0}
                onChange={(e) => update(i, { onFail: e.target.value || undefined })}
              >
                <option value="">{i === 0 ? '—' : t('execution.flow.previousStage')}</option>
                {stages.slice(0, i).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
              <span className="flow-stage__actions">
                <button type="button" className="icon-button" title={t('execution.flow.moveUp')} disabled={i === 0} onClick={() => move(i, -1)}>
                  <Icon name="arrowUp" size={13} />
                </button>
                <button type="button" className="icon-button" title={t('execution.flow.moveDown')} disabled={i === stages.length - 1} onClick={() => move(i, 1)}>
                  <Icon name="arrowDown" size={13} />
                </button>
                <button
                  type="button"
                  className="icon-button icon-button--danger"
                  title={t('execution.flow.removeStage')}
                  disabled={stages.length <= 2}
                  onClick={() => remove(i)}
                >
                  <Icon name="close" size={13} />
                </button>
              </span>
            </div>
          ))}
        </div>
        <button type="button" className="button flow-editor__add" onClick={add}>
          {t('execution.flow.addStage')}
        </button>
        {removedWithTasks.length > 0 && (
          <p className="field__hint field__hint--error">
            {t('execution.flow.removedWithTasks', { stages: removedWithTasks.map((s) => s.name).join(', ') })}
          </p>
        )}
        <p className="field__hint">
          {t('execution.flow.tip')}
        </p>

        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button button--primary">
            {t('execution.flow.save')}
          </button>
        </div>
      </form>
    </div>
  )
}
