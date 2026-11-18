import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { fold } from '../composer/mentions'
import { Icon } from '../components/Icon'
import { useWorkspace } from '../store/workspace'

// Atalhos do teclado e ajuda (F1). A lista acompanha canvas/useShortcuts.ts, o Composer e os
// terminais: ao criar um atalho novo, acrescente aqui.

const GROUPS: { title: string; items: [keys: string, what: string][] }[] = [
  {
    title: 'Geral',
    items: [
      ['F1', 'Esta tela de atalhos e ajuda'],
      ['Ctrl+Shift+P', 'Paleta de comandos (também Ctrl+K fora dos terminais)'],
      ['Ctrl+Shift+H', 'Início: resumo dos workspaces e dos agentes'],
      ['Ctrl+Shift+S', 'Mostrar ou esconder a barra lateral'],
      ['Ctrl+Shift+PageDown', 'Próximo workspace'],
      ['Ctrl+Shift+PageUp', 'Workspace anterior'],
      ['Ctrl+Shift+L', 'Atividade entre os agentes'],
      ['Ctrl+Shift+E', 'Equipe: todos os agentes do workspace'],
      ['Ctrl+=', 'Aumentar o zoom da interface'],
      ['Ctrl+-', 'Diminuir o zoom da interface (Ctrl+0 volta ao normal)']
    ]
  },
  {
    title: 'Agentes',
    items: [
      ['Ctrl+Shift+T', 'Novo agente'],
      ['Ctrl+Shift+A', 'Ir para o próximo agente que espera você'],
      ['Ctrl+Shift+Espaço', 'Composer: escrever para o agente atual'],
      ['Ctrl+Shift+F', 'Abrir o terminal atual grande (de novo, volta)'],
      ['Ctrl+Shift+M', 'Mesa: os agentes do grupo em grade, em tamanho real'],
      ['Ctrl+Alt+setas', 'Na Mesa: passar de um painel para outro'],
      ['Ctrl+Alt+1…9', 'Na Mesa: ir direto a um painel'],
      ['Ctrl+Shift+B', 'Juntar os terminais selecionados numa banda']
    ]
  },
  {
    title: 'Terminal',
    items: [
      ['Ctrl+F', 'Buscar no terminal (Enter: próxima, Shift+Enter: anterior)'],
      ['Ctrl+C', 'Copiar a seleção (sem seleção, interrompe o programa)'],
      ['Ctrl+Shift+C', 'Copiar'],
      ['Ctrl+V', 'Colar'],
      ['Botão direito', 'Copia a seleção ou, sem seleção, cola']
    ]
  },
  {
    title: 'Canvas',
    items: [
      ['Ctrl+Shift+N', 'Nova nota'],
      ['Ctrl+Shift+G', 'Agrupar a seleção'],
      ['Ctrl+Shift+0', 'Ver tudo'],
      ['Ctrl+Shift+1', 'Centralizar no item atual'],
      ['Ctrl+Z', 'Desfazer'],
      ['Ctrl+Y', 'Refazer (também Ctrl+Shift+Z)'],
      ['Delete', 'Apagar a seleção']
    ]
  },
  {
    title: 'Composer',
    items: [
      ['/', 'Skills e comandos dos agentes'],
      ['@', 'Mencionar um agente, nota ou portal'],
      ['$', 'Inserir um prompt salvo'],
      ['Esc', 'Fechar']
    ]
  }
]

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
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => inputRef.current?.focus(), [])
  const groups = useMemo(() => {
    const q = fold(query.trim())
    if (!q) return GROUPS
    return GROUPS.map((g) => ({ ...g, items: g.items.filter(([k, w]) => fold(`${g.title} ${k} ${w}`).includes(q)) })).filter((g) => g.items.length)
  }, [query])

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
            <h2 id="shortcuts-title" className="dialog__title">Atalhos e ajuda</h2>
            <p className="teams2__lead">Quase todos usam Ctrl+Shift, para não roubar as teclas dos programas nos terminais.</p>
          </div>
          <button
            type="button"
            className="button"
            onClick={() => {
              close()
              useWorkspace.getState().setOnboardingOpen(true)
            }}
          >
            Primeiros passos
          </button>
        </div>
        <label className="shortcuts__search">
          <Icon name="search" size={14} />
          <input ref={inputRef} placeholder="Buscar atalho" aria-label="Buscar atalho" value={query} onChange={(e) => setQuery(e.target.value)} />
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
          {groups.length === 0 && <p className="field__hint">Nenhum atalho com “{query}”.</p>}
        </div>
        <div className="dialog__actions">
          <button type="button" className="button button--primary" onClick={close}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}
