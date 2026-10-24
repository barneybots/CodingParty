import { useEffect, useState } from 'react'
import type { SecondBrainInfo } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'

// Pasta de notas (cofre do Obsidian) que os papéis com "usa o segundo cérebro" leem e atualizam.
function SecondBrainField({ path, onChange }: { path: string; onChange(path: string): void }): React.JSX.Element {
  const [info, setInfo] = useState<SecondBrainInfo | null>(null)

  useEffect(() => {
    let alive = true
    if (!path) setInfo(null)
    else window.spacepart.prefs.checkSecondBrain(path).then((i) => alive && setInfo(i))
    return () => {
      alive = false
    }
  }, [path])

  const pick = async (): Promise<void> => {
    const folder = await window.spacepart.dialog.pickFolder(path || undefined)
    if (folder) onChange(folder)
  }

  return (
    <div className="field">
      <span className="field__label">Segundo cérebro (Obsidian)</span>
      <div className="input-row">
        <input className="input" value={path} placeholder="Pasta das suas notas" readOnly />
        <button className="button" onClick={pick}>
          Escolher…
        </button>
        {path && (
          <button className="button" title="Desligar o segundo cérebro" onClick={() => onChange('')}>
            Limpar
          </button>
        )}
      </div>
      <span className={`field__hint${info && !info.exists ? ' field__hint--error' : ''}`}>
        {!path
          ? 'Agentes com papel que usa o segundo cérebro (como o Cérebro) leem essas notas antes de planejar e registram nelas o que foi feito.'
          : !info
            ? 'Conferindo a pasta…'
            : !info.exists
              ? 'Essa pasta não existe mais. Escolha outra.'
              : `${info.notes} notas${info.entry ? ` · começa por ${info.entry}` : ' · sem nota de entrada (Início.md, README.md…)'}. Vale para agentes iniciados depois da mudança.`}
      </span>
    </div>
  )
}

export function SettingsDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.settingsOpen)
  return open ? <Settings /> : null
}

// Preferências aplicadas na hora (cada mudança é salva sozinha).
function Settings(): React.JSX.Element {
  const prefs = useWorkspace((s) => s.prefs)
  const { setPrefs, setSettingsOpen } = useWorkspace.getState()
  const close = (): void => setSettingsOpen(false)

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog" onKeyDown={(e) => e.key === 'Escape' && close()} tabIndex={-1}>
        <h2 className="dialog__title">Configurações</h2>

        <div className="field">
          <span className="field__label">Tamanho da fonte dos terminais</span>
          <div className="stepper">
            <button
              className="button"
              disabled={prefs.terminalFontSize <= 10}
              onClick={() => setPrefs({ terminalFontSize: prefs.terminalFontSize - 1 })}
            >
              −
            </button>
            <span className="stepper__value">{prefs.terminalFontSize}px</span>
            <button
              className="button"
              disabled={prefs.terminalFontSize >= 22}
              onClick={() => setPrefs({ terminalFontSize: prefs.terminalFontSize + 1 })}
            >
              +
            </button>
          </div>
        </div>

        <Toggle
          label="Notificações do Windows"
          hint="Avisa quando um agente para de trabalhar e o SpacePart está em segundo plano."
          value={prefs.notifications}
          onChange={(notifications) => setPrefs({ notifications })}
        />
        <Toggle
          label="Continuar as conversas ao reabrir"
          hint="Ao abrir o app, Claude Code, OpenCode e Freebuff continuam a última conversa na pasta deles."
          value={prefs.resumeConversations}
          onChange={(resumeConversations) => setPrefs({ resumeConversations })}
        />
        <Toggle
          label="Liberar as ferramentas do SpacePart no Claude Code"
          hint="O Claude Code usa spacepart e as ferramentas spacepart_* sem pedir permissão a cada vez. Vale para agentes iniciados depois da mudança."
          value={prefs.autoAllowSpacepartTools}
          onChange={(autoAllowSpacepartTools) => setPrefs({ autoAllowSpacepartTools })}
        />

        <SecondBrainField path={prefs.secondBrainPath} onChange={(secondBrainPath) => setPrefs({ secondBrainPath })} />

        <div className="dialog__actions">
          <button className="button button--left" onClick={() => window.spacepart.log.openFolder()}>
            Abrir pasta de logs
          </button>
          <button className="button button--primary" onClick={close}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}

function Toggle({
  label,
  hint,
  value,
  onChange
}: {
  label: string
  hint: string
  value: boolean
  onChange(v: boolean): void
}): React.JSX.Element {
  return (
    <label className="toggle">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle__switch" />
      <span className="toggle__text">
        <span className="toggle__label">{label}</span>
        <span className="field__hint">{hint}</span>
      </span>
    </label>
  )
}
