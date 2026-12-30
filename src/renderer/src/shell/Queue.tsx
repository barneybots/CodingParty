import { useState } from 'react'
import type { QueueItem } from '@shared/work'
import { useT } from '../i18n'
import { attachmentsIn } from './attachments'
import { useWorkspace } from '../store/workspace'
import { expandRefs } from './refs'
import { log } from './state'
import { findTalk } from './talks'
import { Btn } from './ui'
import { useWork, work } from './work'

// Os pedidos que esperam o agente ficar livre: dá para editar, mudar a ordem, mandar já ou tirar

const NONE: QueueItem[] = []

export function Queue({ id }: { id: string }): React.JSX.Element | null {
  const { t, tn } = useT()
  const items = useWork((s) => s.queues[id]) ?? NONE
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  if (!items.length) return null
  const set = (next: QueueItem[]): void => {
    useWork.setState((s) => ({ queues: { ...s.queues, [id]: next } }))
    void work.queueSet(id, next)
  }
  const drop = (item: QueueItem): void => set(items.filter((one) => one.id !== item.id))
  const now = (item: QueueItem): void => {
    drop(item)
    log({ kind: 'you', to: id, text: item.text, project: findTalk(id)?.workspaceId, agent: id })
    // Desligado: o pedido abre o agente
    const talk = findTalk(id)
    if (!talk) return
    void import('./agents').then(({ send, stateNow }) => void (stateNow(talk.agent) === 'off' ? send([talk.agent], item.text, true) : work.sendNow(id, item.full ?? item.text)))
  }
  const swap = (at: number, step: 1 | -1): void => {
    const next = [...items]
    ;[next[at], next[at + step]] = [next[at + step], next[at]]
    set(next)
  }
  const expand = (text: string): string | undefined => {
    const { nodes, workspaceId } = useWorkspace.getState()
    const talk = findTalk(id)
    const full = talk?.workspaceId === workspaceId ? expandRefs(text, nodes, talk.agent.data.kind) : text
    return full === text ? undefined : full
  }
  const save = (): void => {
    if (!editing) return
    const text = editing.text.trim()
    set(text ? items.map((item) => (item.id === editing.id ? { ...item, text, full: expand(text) } : item)) : items.filter((item) => item.id !== editing.id))
    setEditing(null)
  }
  const held = items.some((item) => item.held)
  return (
    <div className="cp-queue" role="group" aria-label={t('con.queue.title')}>
      <p className="cp-dim">{held ? t('con.queue.held') : tn('con.queue.waiting', items.length)}{held && <> <Btn onClick={() => set(items.map((item) => ({ ...item, held: undefined })))}>{t('con.queue.release')}</Btn></>}</p>
      {items.map((item, i) => {
        const { words, images } = attachmentsIn(item.text)
        return (
          <div key={item.id} className="cp-queue__item">
            <span className="cp-dim" aria-hidden="true">{i + 1}</span>
            {editing?.id === item.id
              ? <input className="cp-question__field" autoFocus value={editing.text} aria-label={t('con.queue.edit')} spellCheck={false} onChange={(e) => setEditing({ id: item.id, text: e.target.value })} onBlur={save}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') save()
                    if (e.key === 'Escape') setEditing(null)
                  }} />
              : <button type="button" className="cp-queue__text" title={t('con.queue.edit')} onClick={() => setEditing({ id: item.id, text: item.text })}>{words}{images.length > 0 && <span className="cp-dim"> {tn('con.queue.images', images.length)}</span>}</button>}
            {i > 0 && <button type="button" className="cp-term__tool" aria-label={t('con.queue.up')} title={t('con.queue.up')} onClick={() => swap(i, -1)}>↑</button>}
            {i < items.length - 1 && <button type="button" className="cp-term__tool" aria-label={t('con.queue.down')} title={t('con.queue.down')} onClick={() => swap(i, 1)}>↓</button>}
            <Btn onClick={() => now(item)}>{t('con.queue.now')}</Btn>
            <button type="button" className="cp-term__tool" aria-label={t('con.queue.remove')} title={t('con.queue.remove')} onClick={() => drop(item)}>×</button>
          </div>
        )
      })}
    </div>
  )
}
