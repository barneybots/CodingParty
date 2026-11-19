import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useOnViewportChange, useReactFlow } from '@xyflow/react'
import { AGENT_LABELS, type AgentKind, type SkillInfo } from '@shared/ipc'
import { terminalsInside, useWorkspace, type AppNode, type GroupFlowNode, type TerminalFlowNode } from '../store/workspace'
import { focusTerminal } from '../canvas/actions'
import { expandMentions, fold, mentionables } from './mentions'
import { Icon } from '../components/Icon'
import { AGENT_STYLE } from '../agents'
import { promptsFor, savePrompt } from '../dialogs/PromptsDialog'
import { useT } from '../i18n'
import { t as agentText } from '@shared/i18n'

const IMAGE_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp'
}

interface MentionState {
  start: number
  query: string
  index: number
}

// Como cada agente chama uma skill sua
function nativeCall(kind: AgentKind, skill: SkillInfo): string {
  if (kind === 'codex') return `$${skill.name} `
  if ((kind === 'kimi' || kind === 'pi') && skill.type === 'skill') return `/skill:${skill.name} `
  return `/${skill.name} `
}

// Skill de outro agente: pede para ler o arquivo e seguir (nada é instalado)
const foreignCall = (skill: SkillInfo): string =>
  agentText(skill.type === 'skill' ? 'agenttext.composer.foreignSkill' : 'agenttext.composer.foreignInstruction', {
    path: skill.path.replace(/\\/g, '/'),
    name: skill.name
  })

// Editor flutuante para escrever prompts maiores: @ cita terminais e notas, imagens coladas
// viram arquivos, e cada terminal guarda seu próprio rascunho.
export function Composer(): React.JSX.Element | null {
  const target = useWorkspace((s) => s.composerTarget)
  // Remonta ao trocar de terminal, para carregar o rascunho certo
  return target ? <ComposerPanel key={target} targetId={target} /> : null
}

// Largura e distância do Composer ancorado no terminal (em pixels de tela)
const ANCHOR_MIN_WIDTH = 460
const ANCHOR_MAX_WIDTH = 760
const ANCHOR_GAP = 10
// Altura que o Composer costuma ocupar (para decidir se cabe embaixo do terminal)
const ANCHOR_ROOM = 220

// Posição do Composer junto do terminal de destino: embaixo dele se couber, senão por cima da
// parte de baixo do terminal (como uma caixa de prompt dele). Acompanha a câmera. Sem o
// terminal à vista (grupo, outro lugar), fica no meio da parte de baixo, como antes.
function useAnchor(targetId: string): React.CSSProperties | undefined {
  const [style, setStyle] = useState<React.CSSProperties>()
  const frame = useRef(0)
  const place = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      const space = document.querySelector('.space')?.getBoundingClientRect()
      const el =
        document.querySelector(`.mesa [data-pane-id="${targetId}"]`) ??
        document.querySelector(`.react-flow__node[data-id="${targetId}"] .term-node`)
      const rect = el?.getBoundingClientRect()
      if (!space || !rect || !rect.width || rect.bottom < space.top || rect.top > space.bottom) return setStyle(undefined)
      const width = Math.min(ANCHOR_MAX_WIDTH, Math.max(ANCHOR_MIN_WIDTH, rect.width - 24), space.width - 32)
      const center = rect.left + rect.width / 2 - space.left
      const left = Math.min(space.width - width / 2 - 16, Math.max(width / 2 + 16, center))
      const below = rect.bottom - space.top + ANCHOR_GAP
      setStyle(
        below + ANCHOR_ROOM < space.height - 16
          ? { left, top: below, bottom: 'auto', width }
          : { left, bottom: Math.max(16, space.bottom - rect.bottom + 12), width }
      )
    })
  }, [targetId])
  useLayoutEffect(() => {
    place()
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('resize', place)
      cancelAnimationFrame(frame.current)
    }
  }, [place])
  useOnViewportChange({ onChange: place })
  return style
}

function ComposerPanel({ targetId }: { targetId: string }): React.JSX.Element | null {
  const rf = useReactFlow<AppNode>()
  const { t } = useT()
  const anchor = useAnchor(targetId)
  const nodes = useWorkspace((s) => s.nodes)
  const draft = useWorkspace((s) => s.drafts[targetId] ?? '')
  const { setDraft, closeComposer, openComposer } = useWorkspace.getState()
  const textRef = useRef<HTMLTextAreaElement>(null)
  const [mention, setMention] = useState<MentionState | null>(null)
  // "$algo" antes do cursor: escolher um prompt salvo
  const [promptPick, setPromptPick] = useState<MentionState | null>(null)
  // "/algo" no começo de uma palavra: skills e comandos dos agentes
  const [skillPick, setSkillPick] = useState<MentionState | null>(null)
  const [skills, setSkills] = useState<SkillInfo[]>([])
  const saved = useWorkspace((s) => s.prefs.savedPrompts)
  const workspaceId = useWorkspace((s) => s.workspaceId)
  // Nome digitado para guardar o texto como prompt (null: fechado)
  const [naming, setNaming] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [uploading, setUploading] = useState(false)

  const terminals = nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal')
  const groups = nodes.filter((n): n is GroupFlowNode => n.type === 'frame' && terminalsInside(n, nodes).length > 0)
  // O destino pode ser um terminal ou um grupo (aí vai para todos os terminais dentro dele)
  const target = terminals.find((t) => t.id === targetId) ?? groups.find((g) => g.id === targetId)
  const recipients = !target ? [] : target.type === 'terminal' ? [target] : terminalsInside(target, nodes)

  const candidates = useMemo(() => {
    if (!mention) return []
    const q = fold(mention.query)
    return mentionables(nodes)
      .filter((n) => fold(n.data.title).includes(q))
      .slice(0, 8)
  }, [mention, nodes])

  // Agente que recebe (com vários de tipos diferentes, toda skill vai como "leia o arquivo")
  const firstRecipient = recipients[0]
  const targetKind = firstRecipient && recipients.every((r) => r.data.kind === firstRecipient.data.kind) ? firstRecipient.data.kind : undefined
  const skillCwd = firstRecipient?.data.cwd ?? ''
  useEffect(() => {
    if (!targetKind || targetKind === 'shell') return setSkills([])
    let alive = true
    void window.spacepart.app.skills(targetKind, skillCwd).then(
      (list) => alive && setSkills(list),
      () => undefined
    )
    return () => {
      alive = false
    }
  }, [targetKind, skillCwd])

  const skillOptions = useMemo(() => {
    if (!skillPick) return []
    const q = fold(skillPick.query)
    return skills.filter((s) => fold(s.name).includes(q) || fold(s.description).includes(q)).slice(0, 10)
  }, [skillPick, skills])

  const promptOptions = useMemo(() => {
    if (!promptPick) return []
    const q = fold(promptPick.query)
    return promptsFor(saved, workspaceId)
      .filter((p) => fold(p.name).includes(q))
      .slice(0, 8)
  }, [promptPick, saved, workspaceId])

  if (!target || recipients.length === 0) return null

  // Detecta "@algo" logo antes do cursor
  const updateMention = (el: HTMLTextAreaElement): void => {
    const before = el.value.slice(0, el.selectionStart)
    const match = /@([^\s@]*)$/.exec(before)
    setMention(match ? { start: before.length - match[0].length, query: match[1], index: 0 } : null)
    const dollar = /(^|\s)\$([^\s$]*)$/.exec(before)
    setPromptPick(dollar ? { start: before.length - dollar[0].length + dollar[1].length, query: dollar[2], index: 0 } : null)
    const slash = /(^|\s)\/([^\s/]*)$/.exec(before)
    setSkillPick(slash ? { start: before.length - slash[0].length + slash[1].length, query: slash[2], index: 0 } : null)
  }

  const pickSkill = (skill: SkillInfo): void => {
    if (!skillPick) return
    const text = targetKind && skill.owner === targetKind ? nativeCall(targetKind, skill) : foreignCall(skill)
    insertAt(skillPick.start, textRef.current!.selectionStart, text)
    setSkillPick(null)
  }

  const insertAt = (start: number, end: number, insert: string): void => {
    const el = textRef.current!
    const next = el.value.slice(0, start) + insert + el.value.slice(end)
    setDraft(targetId, next)
    requestAnimationFrame(() => {
      el.focus()
      el.selectionStart = el.selectionEnd = start + insert.length
    })
  }

  const pickMention = (n: AppNode): void => {
    if (!mention) return
    insertAt(mention.start, textRef.current!.selectionStart, `@${n.data.title} `)
    setMention(null)
  }

  const pickPrompt = (text: string): void => {
    if (!promptPick) return
    insertAt(promptPick.start, textRef.current!.selectionStart, text)
    setPromptPick(null)
  }

  const send = async (): Promise<void> => {
    const text = draft.trim()
    if (!text || sending) return
    setSending(true)
    try {
      await Promise.all(
        recipients.map((r) => window.spacepart.pty.submit(r.id, expandMentions(text, nodes, r.data.kind)))
      )
      for (const r of recipients) {
        useWorkspace.getState().logActivity({ from: 'voce', to: r.id, kind: 'composer', summary: text })
      }
      setDraft(targetId, '')
      closeComposer()
      if (target.type === 'terminal') focusTerminal(rf, targetId)
    } finally {
      setSending(false)
    }
  }

  const onPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>): Promise<void> => {
    const image = [...e.clipboardData.items].find((i) => i.kind === 'file' && IMAGE_EXT[i.type])
    if (!image) return
    e.preventDefault()
    const file = image.getAsFile()
    if (!file) return
    const el = e.currentTarget
    const [start, end] = [el.selectionStart, el.selectionEnd]
    setUploading(true)
    try {
      const path = await window.spacepart.app.saveAttachment(new Uint8Array(await file.arrayBuffer()), IMAGE_EXT[image.type])
      insertAt(start, end, agentText('agenttext.composer.image', { path }))
    } finally {
      setUploading(false)
    }
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (skillPick && skillOptions.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const step = e.key === 'ArrowDown' ? 1 : -1
        setSkillPick({ ...skillPick, index: (skillPick.index + step + skillOptions.length) % skillOptions.length })
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        pickSkill(skillOptions[skillPick.index])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setSkillPick(null)
        return
      }
    }
    if (promptPick && promptOptions.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const step = e.key === 'ArrowDown' ? 1 : -1
        setPromptPick({ ...promptPick, index: (promptPick.index + step + promptOptions.length) % promptOptions.length })
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        pickPrompt(promptOptions[promptPick.index].text)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setPromptPick(null)
        return
      }
    }
    if (mention && candidates.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const step = e.key === 'ArrowDown' ? 1 : -1
        setMention({ ...mention, index: (mention.index + step + candidates.length) % candidates.length })
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        pickMention(candidates[mention.index])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setMention(null)
        return
      }
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      send()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      closeComposer()
    }
  }

  return (
    <div className={`composer${anchor ? ' composer--anchored' : ''}`} style={anchor} onMouseDown={(e) => e.stopPropagation()}>
      <header className="composer__header">
        <span className="composer__label">{t('agents.composer.to')}</span>
        <select
          className="composer__target"
          value={targetId}
          onChange={(e) => openComposer(e.target.value)}
        >
          {terminals.map((t) => (
            <option key={t.id} value={t.id}>
              {t.data.title} · {AGENT_LABELS[t.data.kind]}
            </option>
          ))}
          {groups.length > 0 && (
            <optgroup label={t('agents.composer.groups')}>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {t('agents.composer.groupOption', { name: g.data.title, n: terminalsInside(g, nodes).length })}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <span className="node-spacer" />
        <span className="composer__saved">{draft ? t('agents.composer.draftSaved') : ''}</span>
        <button className="icon-button" title={t('agents.composer.close')} onClick={closeComposer}>
          <Icon name="close" size={14} />
        </button>
      </header>

      <div className="composer__body">
        <textarea
          ref={textRef}
          className="composer__text"
          value={draft}
          autoFocus
          spellCheck={false}
          placeholder={t('agents.composer.placeholder', { name: target.data.title })}
          onChange={(e) => {
            setDraft(targetId, e.target.value)
            updateMention(e.target)
          }}
          onSelect={(e) => updateMention(e.currentTarget)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
        />
        {mention && candidates.length > 0 && (
          <div className="menu composer__mentions">
            {candidates.map((n, i) => (
              <button
                key={n.id}
                className={`menu__item${i === mention.index ? ' is-active' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault()
                  pickMention(n)
                }}
              >
                <span className="menu__kind">{n.type === 'note' ? '✎' : '▸'}</span>
                {n.data.title}
              </button>
            ))}
          </div>
        )}
        {skillPick && skillOptions.length > 0 && (
          <div className="menu composer__mentions composer__skills">
            {skillOptions.map((s, i) => (
              <button
                key={s.path}
                className={`menu__item${i === skillPick.index ? ' is-active' : ''}`}
                title={`${s.path}${s.owner !== targetKind ? t('agents.composer.foreignSkill') : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault()
                  pickSkill(s)
                }}
              >
                <span className="menu__kind" style={{ color: AGENT_STYLE[s.owner].color }}>
                  /
                </span>
                <span className="composer__skill-name">{s.name}</span>
                <span className="composer__skill-desc">
                  {s.owner !== targetKind ? `${AGENT_LABELS[s.owner]} · ` : ''}
                  {s.description}
                </span>
              </button>
            ))}
          </div>
        )}
        {promptPick && promptOptions.length > 0 && (
          <div className="menu composer__mentions">
            {promptOptions.map((p, i) => (
              <button
                key={p.id}
                className={`menu__item${i === promptPick.index ? ' is-active' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault()
                  pickPrompt(p.text)
                }}
              >
                <span className="menu__kind">$</span>
                {p.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <footer className="composer__footer">
        {naming === null ? (
          <span className="composer__hints">
            <kbd>Ctrl+Enter</kbd> {t('agents.composer.hintSend')} · <kbd>@</kbd> {t('agents.composer.hintMention')} ·{' '}
            <kbd>$</kbd> {t('agents.composer.hintPrompts')} · <kbd>/</kbd> {t('agents.composer.hintSkills')} ·{' '}
            <kbd>Esc</kbd> {t('agents.composer.hintClose')}
            {uploading && t('agents.composer.savingImage')}
          </span>
        ) : (
          <input
            className="input composer__prompt-name"
            autoFocus
            placeholder={t('agents.composer.promptName')}
            value={naming}
            onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Escape') setNaming(null)
              if (e.key === 'Enter' && naming.trim()) {
                savePrompt({ name: naming.trim(), text: draft })
                setNaming(null)
              }
            }}
          />
        )}
        <button className="button" disabled={!draft.trim() || naming !== null} title={t('agents.composer.saveAsPromptTitle')} onClick={() => setNaming('')}>
          {t('agents.composer.saveAsPrompt')}
        </button>
        <button className="button button--primary" disabled={!draft.trim() || sending} onClick={send}>
          {t('agents.composer.send')}
        </button>
      </footer>
    </div>
  )
}
