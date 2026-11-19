import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import type { Key } from '@shared/i18n'
import { fold } from '../composer/mentions'
import { Icon } from '../components/Icon'
import { useWorkspace } from '../store/workspace'
import { useT } from '../i18n'

// Atalhos do teclado e ajuda (F1). A lista acompanha canvas/useShortcuts.ts, o Composer e os
// terminais: ao criar um atalho novo, acrescente aqui.

// Títulos e descrições são chaves de tradução, resolvidas na hora de desenhar
const GROUPS: { title: Key; items: [keys: string, what: Key][] }[] = [
  {
    title: 'shell.shortcuts.group.general',
    items: [
      ['F1', 'shell.shortcuts.help'],
      ['Ctrl+Shift+P', 'shell.shortcuts.palette'],
      ['Ctrl+Shift+H', 'shell.palette.homeLong'],
      ['Ctrl+Shift+S', 'shell.shortcuts.sidebar'],
      ['Ctrl+Shift+PageDown', 'shell.palette.nextWs'],
      ['Ctrl+Shift+PageUp', 'shell.palette.prevWs'],
      ['Ctrl+Shift+L', 'shell.hud.activity'],
      ['Ctrl+Shift+E', 'shell.palette.teamPanel'],
      ['Ctrl+=', 'shell.shortcuts.zoomIn'],
      ['Ctrl+-', 'shell.shortcuts.zoomOut']
    ]
  },
  {
    title: 'common.agents',
    items: [
      ['Ctrl+Shift+T', 'shell.toolbar.newAgent'],
      ['Ctrl+Shift+A', 'shell.shortcuts.nextAttention'],
      ['Ctrl+Shift+Espaço', 'shell.shortcuts.composer'],
      ['Ctrl+Shift+F', 'shell.shortcuts.focus'],
      ['Ctrl+Shift+M', 'shell.shortcuts.mesa'],
      ['Ctrl+Alt+setas', 'shell.shortcuts.mesaArrows'],
      ['Ctrl+Alt+1…9', 'shell.shortcuts.mesaDigit'],
      ['Ctrl+Shift+B', 'shell.palette.band']
    ]
  },
  {
    title: 'shell.shortcuts.group.terminal',
    items: [
      ['Ctrl+F', 'shell.shortcuts.find'],
      ['Ctrl+C', 'shell.shortcuts.copySelection'],
      ['Ctrl+Shift+C', 'common.copy'],
      ['Ctrl+V', 'shell.shortcuts.paste'],
      ['Botão direito', 'shell.shortcuts.rightClick']
    ]
  },
  {
    title: 'shell.shortcuts.group.canvas',
    items: [
      ['Ctrl+Shift+N', 'shell.toolbar.newNote'],
      ['Ctrl+Shift+G', 'shell.toolbar.groupSelection'],
      ['Ctrl+Shift+0', 'shell.shortcuts.fitAll'],
      ['Ctrl+Shift+1', 'shell.shortcuts.center'],
      ['Ctrl+Z', 'shell.shortcuts.undo'],
      ['Ctrl+Y', 'shell.shortcuts.redo'],
      ['Delete', 'shell.shortcuts.deleteSelection']
    ]
  },
  {
    title: 'shell.shortcuts.group.composer',
    items: [
      ['/', 'shell.shortcuts.slash'],
      ['@', 'shell.shortcuts.mention'],
      ['$', 'shell.shortcuts.insertPrompt'],
      ['Esc', 'common.close']
    ]
  }
]

// Partes das teclas que são palavras e mudam com o idioma
const KEY_WORDS: Record<string, Key> = {
  Espaço: 'shell.key.space',
  setas: 'shell.key.arrows',
  'Botão direito': 'shell.key.rightClick'
}
const keyLabel = (part: string, t: (key: Key) => string): string => (KEY_WORDS[part] ? t(KEY_WORDS[part]) : part)

const useShortcutsDialog = create<{ open: boolean }>(() => ({ open: false }))
export const openShortcuts = (): void => useShortcutsDialog.setState({ open: true })
export const toggleShortcuts = (): void => useShortcutsDialog.setState((s) => ({ open: !s.open }))

export function ShortcutsDialog(): React.JSX.Element | null {
  const open = useShortcutsDialog((s) => s.open)
  return open ? <ShortcutsForm close={() => useShortcutsDialog.setState({ open: false })} /> : null
}

function Keys({ keys }: { keys: string }): React.JSX.Element {
  // "Ctrl+Shift+T" vira teclas separadas; "Ctrl+Alt+setas" mantém a palavra
  return (
    <span className="shortcuts__keys">
      {keys.split('+').map((k, i) => (
        <kbd key={i}>{k}</kbd>
      ))}
    </span>
  )
}

function ShortcutsForm({ close }: { close(): void }): React.JSX.Element {
  const { t } = useT()
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => inputRef.current?.focus(), [])
  const groups = useMemo(() => {
    // Já no idioma atual, para a busca achar o que aparece na tela
    const all = GROUPS.map((g) => ({
      title: t(g.title),
      items: g.items.map(([keys, what]) => [keys.split('+').map((k) => keyLabel(k, t)).join('+'), t(what)] as [string, string])
    }))
    const q = fold(query.trim())
    if (!q) return all
    return all.map((g) => ({ ...g, items: g.items.filter(([k, w]) => fold(`${g.title} ${k} ${w}`).includes(q)) })).filter((g) => g.items.length)
  }, [query, t])

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        className="dialog dialog--wide shortcuts"
        role="dialog"
        aria-labelledby="shortcuts-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape' || e.key === 'F1') {
            e.preventDefault()
            e.stopPropagation()
            close()
          }
        }}
      >
        <div className="shortcuts__head">
          <div>
            <h2 id="shortcuts-title" className="dialog__title">{t('shell.shortcuts.title')}</h2>
            <p className="teams2__lead">{t('shell.shortcuts.lead')}</p>
          </div>
          <button
            type="button"
            className="button"
            onClick={() => {
              close()
              useWorkspace.getState().setOnboardingOpen(true)
            }}
          >
            {t('shell.shortcuts.onboarding')}
          </button>
        </div>
        <label className="shortcuts__search">
          <Icon name="search" size={14} />
          <input ref={inputRef} placeholder={t('shell.shortcuts.search')} aria-label={t('shell.shortcuts.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="shortcuts__grid">
          {groups.map((g) => (
            <section key={g.title} className="shortcuts__group">
              <h3 className="shortcuts__title">{g.title}</h3>
              {g.items.map(([keys, what]) => (
                <div key={keys + what} className="shortcuts__row">
                  <span>{what}</span>
                  <Keys keys={keys} />
                </div>
              ))}
            </section>
          ))}
          {groups.length === 0 && <p className="field__hint">{t('shell.shortcuts.none', { query })}</p>}
        </div>
        <div className="dialog__actions">
          <button type="button" className="button button--primary" onClick={close}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  )
}
