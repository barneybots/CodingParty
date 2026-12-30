import type { Snapshot } from '@shared/work'
import { t, tn } from '@shared/i18n'
import { useWorkspace } from '../store/workspace'
import { chatOf, forgetChat } from './chats'
import { reopen, sleepNow, stateNow } from './agents'
import { mainKey, setDraft } from './drafts'
import { paneOf } from './panes'
import { choose, focusLine, say, useShell } from './state'
import { findTalk } from './talks'
import { attachmentsIn } from './attachments'
import { useWork, work } from './work'

// Voltar no tempo: os arquivos, a conversa ou os dois, para antes de um pedido

const NEAR_MS = 90_000
const head = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, 60)

// A foto tirada logo antes deste pedido
export function shotFor(shots: Snapshot[] | undefined, item: { text: string; at: number }): string | undefined {
  let best: Snapshot | undefined
  for (const shot of shots ?? []) {
    if (Math.abs(shot.at - item.at) > NEAR_MS || head(shot.text) !== head(item.text)) continue
    if (!best || Math.abs(shot.at - item.at) < Math.abs(best.at - item.at)) best = shot
  }
  return best?.id
}

const FILES_SHOWN = 12

export async function rewind(id: string, shot: string, item: { text: string; at: number }): Promise<void> {
  const talk = findTalk(id)
  if (!talk) return
  const { title, kind } = talk.agent.data
  if (stateNow(talk.agent) === 'working') return say(t('con.back.busy', { name: title }))
  let preview
  try {
    preview = await work.previewRewind(id, shot)
  } catch (err) {
    return say(String(err).replace(/^Error: /, ''))
  }
  const { files, others } = preview
  const list = files.slice(0, FILES_SHOWN).map((file) => `${file.path}  +${file.added} -${file.removed}`)
  if (files.length > FILES_SHOWN) list.push(t('con.back.more', { n: files.length - FILES_SHOWN }))
  const detail = [
    files.length ? `${tn('con.back.files', files.length)}\n${list.join('\n')}` : t('con.back.noFiles'),
    ...(others.length ? [t('con.back.others', { names: others.join(', ') })] : []),
    t('con.back.limits')
  ].join('\n\n')
  const canCut = kind === 'claude'
  const pick = await choose<'files' | 'talk' | 'both'>(t('con.back.title', { text: head(attachmentsIn(item.text).words) }), [
    ...(canCut && files.length ? [{ label: t('con.back.both'), hint: t('con.back.bothHint'), value: 'both' as const }] : []),
    ...(files.length ? [{ label: t('con.back.onlyFiles'), hint: t(canCut ? 'con.back.onlyFilesHint' : 'con.back.onlyFilesNoCut'), value: 'files' as const }] : []),
    ...(canCut ? [{ label: t('con.back.onlyTalk'), hint: t('con.back.onlyTalkHint'), value: 'talk' as const }] : [])
  ], { detail })
  if (!pick) return
  // Pode ter começado a trabalhar enquanto a pessoa lia
  if (stateNow(findTalk(id)?.agent ?? talk.agent) === 'working') return say(t('con.back.busy', { name: title }))
  try {
    let before: Snapshot | undefined
    if (pick !== 'talk') before = await work.rewindFiles(id, shot)
    let cut = false
    if (pick !== 'files') {
      const last = chatOf(id).length
      sleepNow(id)
      cut = await work.rewindTalk(id, talk.folder, item.text, item.at)
      forgetChat(id)
      await reopen(id)
      if (cut) {
        const { words, images } = attachmentsIn(item.text)
        // Sem o registro do agente, a cópia do que a pessoa mandou voltaria para a tela
        useShell.setState((s) => ({ log: s.log.filter((entry) => !(entry.kind === 'you' && entry.to === id && entry.at > item.at - 10_000)) }))
        // Na linha que fala com ele: a do painel ou a principal
        const beside = Boolean(paneOf(id))
        if (!beside) useWorkspace.getState().setView({ target: id })
        setDraft(beside ? id : mainKey(), { text: words, images })
      } else if (last) say(t('con.back.talkFailed'))
      useWork.setState((s) => ({ live: { ...s.live, [id]: '' } }))
    }
    if (before) say(t(cut ? 'con.back.doneBoth' : 'con.back.done'), { label: t('con.back.undo'), run: () => void work.rewindFiles(id, before.id).then(() => say(t('con.back.undone')), (err) => say(String(err))) })
    else if (cut) say(t('con.back.doneTalk'))
    focusLine()
  } catch (err) {
    say(String(err).replace(/^Error: /, ''))
  }
}
