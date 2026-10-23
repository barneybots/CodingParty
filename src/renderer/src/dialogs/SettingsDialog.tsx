import { useWorkspace } from '../store/workspace'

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
