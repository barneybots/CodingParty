import { useEffect, useRef, useState } from 'react'
import { ACCENTS, TERMINAL_FONTS, THEMES, type SecondBrainInfo, type TerminalSizePref } from '@shared/ipc'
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

// A fonte está instalada? Mede o texto com ela e com duas fontes genéricas: se bater com as
// duas, o navegador caiu na genérica e a fonte não existe neste computador.
function fontInstalled(name: string): boolean {
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return true
  const sample = 'mmmmmmmmmmlli10OQ@#'
  return ['monospace', 'serif'].some((generic) => {
    ctx.font = `16px ${generic}`
    const base = ctx.measureText(sample).width
    ctx.font = `16px "${name}", ${generic}`
    return ctx.measureText(sample).width !== base
  })
}

const SIZES: { id: TerminalSizePref; label: string }[] = [
  { id: 'compacto', label: 'Compacto' },
  { id: 'normal', label: 'Normal' },
  { id: 'grande', label: 'Grande' }
]

export function SettingsDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.settingsOpen)
  return open ? <Settings /> : null
}

// Preferências aplicadas na hora (cada mudança é salva sozinha).
function Settings(): React.JSX.Element {
  const prefs = useWorkspace((s) => s.prefs)
  const { setPrefs, setSettingsOpen } = useWorkspace.getState()
  const close = (): void => setSettingsOpen(false)
  // Foco no diálogo ao abrir, para o Esc fechar
  const dialogRef = useRef<HTMLDivElement>(null)
  useEffect(() => dialogRef.current?.focus(), [])
  const [fonts] = useState(() => TERMINAL_FONTS.map((name) => ({ name, installed: fontInstalled(name) })))
  const theme = THEMES.find((t) => t.id === prefs.theme) ?? THEMES[0]
  const accent = ACCENTS.find((a) => a.id === prefs.accent) ?? ACCENTS[0]

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        className="dialog dialog--scroll"
        ref={dialogRef}
        onKeyDown={(e) => e.key === 'Escape' && close()}
        tabIndex={-1}
      >
        <h2 className="dialog__title">Configurações</h2>

        <h3 className="settings__section">Aparência</h3>
        <div className="field">
          <span className="field__label">Tema</span>
          <div className="theme-picker">
            {THEMES.map((t) => (
              <button
                key={t.id}
                data-theme-id={t.id}
                className={`theme-option theme-option--${t.id}${prefs.theme === t.id ? ' is-active' : ''}`}
                style={{ '--preview-accent': t.id === 'claro' ? accent.onLight : accent.color } as React.CSSProperties}
                onClick={() => setPrefs({ theme: t.id })}
              >
                <span className="theme-option__preview" aria-hidden="true">
                  <span />
                  <span />
                  <i />
                </span>
                <span className="theme-option__label">{t.label}</span>
              </button>
            ))}
          </div>
          <span className="field__hint">{theme.hint}</span>
        </div>

        <div className="field">
          <span className="field__label">Cor de destaque</span>
          <div className="accent-picker">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                data-accent-id={a.id}
                className={`accent-option${prefs.accent === a.id ? ' is-active' : ''}`}
                onClick={() => setPrefs({ accent: a.id })}
              >
                <span
                  className="accent-option__swatch"
                  style={{ '--swatch': prefs.theme === 'claro' ? a.onLight : a.color } as React.CSSProperties}
                />
                {a.label}
              </button>
            ))}
          </div>
          <span className="field__hint">Bordas em foco, botões, ligações, etiquetas e o ponto de estado dos agentes.</span>
        </div>

        <div className="field">
          <span className="field__label">Fonte dos terminais</span>
          <select
            className="input"
            value={prefs.terminalFont}
            onChange={(e) => setPrefs({ terminalFont: e.target.value })}
            style={{ fontFamily: `"${prefs.terminalFont}", var(--font-mono)` }}
          >
            {fonts.map((f) => (
              <option key={f.name} value={f.name} disabled={!f.installed}>
                {f.name}
                {f.installed ? '' : ' (não instalada)'}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <span className="field__label">Tamanho de um terminal novo</span>
          <div className="segmented">
            {SIZES.map((s) => (
              <button
                key={s.id}
                className={`segmented__option${prefs.terminalSize === s.id ? ' is-active' : ''}`}
                onClick={() => setPrefs({ terminalSize: s.id })}
              >
                {s.label}
              </button>
            ))}
          </div>
          <span className="field__hint">OpenCode e Freebuff abrem um pouco mais largos se precisarem, para a tela deles não embaralhar.</span>
        </div>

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

        <h3 className="settings__section">Agentes</h3>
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

        <Toggle
          label="Trava de segurança"
          hint="Antes de um agente rodar algo como administrador, mexer no registro do Windows ou apagar fora da pasta do projeto, o SpacePart pede sua aprovação (no OpenCode, a pergunta aparece no terminal dele). Vale para agentes iniciados depois da mudança."
          value={prefs.securityGuard}
          onChange={(securityGuard) => setPrefs({ securityGuard })}
        />

        <h3 className="settings__section">Notas</h3>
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
