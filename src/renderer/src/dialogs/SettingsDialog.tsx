import { playChime } from '../chime'
import { useEffect, useRef, useState } from 'react'
import {
  ACCENTS,
  CREATOR,
  DEFAULT_PREFS,
  TERMINAL_FONTS,
  THEMES,
  type AppInfo,
  type PhoneStatus,
  type SecondBrainInfo,
  type TerminalSizePref,
  type UpdateCheck
} from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { resolveTheme } from '../components/theme'
import { askConfirm } from '../dialogs/ConfirmDialog'
import { LANGUAGES } from '@shared/i18n'
import { useT } from '../i18n'

// Pasta de notas (cofre do Obsidian) que os papéis com "usa o segundo cérebro" leem e atualizam.
function SecondBrainField({ path, onChange }: { path: string; onChange(path: string): void }): React.JSX.Element {
  const { t, tn } = useT()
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
      <span className="field__label">{t('settings.brain.label')}</span>
      <div className="input-row">
        <input className="input" value={path} placeholder={t('settings.brain.placeholder')} readOnly />
        <button className="button" onClick={pick}>
          {t('common.choose')}
        </button>
        {path && (
          <button className="button" title={t('settings.brain.clearTitle')} onClick={() => onChange('')}>
            {t('common.clear')}
          </button>
        )}
      </div>
      <span className={`field__hint${info && !info.exists ? ' field__hint--error' : ''}`}>
        {!path
          ? t('settings.brain.hint')
          : !info
            ? t('settings.brain.checking')
            : !info.exists
              ? t('settings.brain.missing')
              : t('settings.brain.summary', {
                  notes: tn('settings.brain.notes', info.notes),
                  entry: info.entry ? t('settings.brain.entry', { entry: info.entry }) : t('settings.brain.noEntry')
                })}
      </span>
    </div>
  )
}

// Endereço do ComfyUI que os geradores de imagem usam, com o estado da conexão.
// O endereço é salvo ao sair do campo (ou com Enter), e aí o app confere de novo.
function ComfyField({ url, onChange }: { url: string; onChange(url: string): void }): React.JSX.Element {
  const { t, tn } = useT()
  const comfy = useWorkspace((s) => s.comfy)
  const [draft, setDraft] = useState(url)
  const [checking, setChecking] = useState(false)

  const check = async (): Promise<void> => {
    setChecking(true)
    await useWorkspace.getState().refreshComfy(true)
    setChecking(false)
  }
  useEffect(() => {
    void check()
  }, [url])

  const save = (): void => {
    const clean = draft.trim() || DEFAULT_PREFS.comfyUrl
    setDraft(clean)
    if (clean !== url) onChange(clean)
    else void check()
  }

  return (
    <div className="field">
      <span className="field__label">{t('settings.comfy.label')}</span>
      <div className="input-row">
        <input
          className="input"
          value={draft}
          spellCheck={false}
          placeholder={DEFAULT_PREFS.comfyUrl}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
        <button className="button" disabled={checking} onClick={save}>
          {checking ? t('settings.comfy.checkingShort') : t('settings.comfy.check')}
        </button>
        {comfy?.ok && (
          <button className="button" title={t('settings.comfy.openTitle')} onClick={() => window.open(comfy.url)}>
            {t('common.open')}
          </button>
        )}
      </div>
      <span className={`comfy-status${comfy ? (comfy.ok ? ' comfy-status--ok' : ' comfy-status--off') : ''}`}>
        {!comfy
          ? t('settings.comfy.checking')
          : comfy.ok
            ? `${t('settings.comfy.connected')}${comfy.managed ? t('settings.comfy.managed') : ''}${comfy.device ? ` · ${comfy.device}` : ''}${comfy.vramMB ? ` · ${(comfy.vramMB / 1024).toFixed(1)} GB` : ''} · ${tn('settings.comfy.models', comfy.checkpoints.length)}`
            : comfy.starting
              ? t('settings.comfy.starting')
              : t('settings.comfy.notConnected')}
      </span>
      <span className="field__hint">
        {comfy && !comfy.ok && !comfy.starting
          ? comfy.crashed
            ? comfy.error
            : t('settings.comfy.missing')
          : comfy?.ok && comfy.checkpoints.length === 0
            ? t('settings.comfy.noModels')
            : t('settings.comfy.hint')}
      </span>
    </div>
  )
}

// Versão, quem fez e atualizações
function AboutField(): React.JSX.Element {
  const { t } = useT()
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [check, setCheck] = useState<UpdateCheck | 'checking' | null>(null)
  const [report, setReport] = useState<string | null>(null)
  useEffect(() => {
    void window.spacepart.app.info().then(setInfo)
  }, [])
  const look = async (): Promise<void> => {
    setCheck('checking')
    setCheck(await window.spacepart.app.checkUpdate())
  }
  return (
    <div className="field about">
      <div className="about__head">
        <span className="about__name">CodingParty</span>
        <span className="about__version">{info ? `v${info.version}${info.portable ? ` · ${t('settings.about.portable')}` : ''}${info.dev ? ` · ${t('settings.about.dev')}` : ''}` : ''}</span>
      </div>
      <span className="about__creator">
        {t('settings.about.createdBy')} <strong>{CREATOR.name}</strong> ·{' '}
        <a href={CREATOR.url} target="_blank" rel="noreferrer">
          {CREATOR.site}
        </a>
      </span>
      <div className="input-row">
        <button className="button" disabled={check === 'checking'} onClick={look}>
          {check === 'checking' ? t('settings.about.searching') : t('settings.about.checkUpdates')}
        </button>
        {check && check !== 'checking' && check.state === 'available' && (
          <button className="button button--primary" onClick={() => void window.spacepart.app.installUpdate()}>
            {info?.portable ? t('settings.about.download', { version: check.version }) : t('settings.about.update', { version: check.version })}
          </button>
        )}
      </div>
      <div className="input-row">
        <button className="button" onClick={() => useWorkspace.getState().setOnboardingOpen(true)}>
          {t('settings.about.onboarding')}
        </button>
        <button
          className="button"
          title={t('settings.about.reportTitle')}
          onClick={async () => setReport(await window.spacepart.app.reportProblem())}
        >
          {t('settings.about.report')}
        </button>
        <button className="button" onClick={() => window.spacepart.app.openLicenses()}>
          {t('settings.about.licenses')}
        </button>
      </div>
      <p className="about__privacy">
        <strong>{t('settings.about.privacyTitle')}</strong> {t('settings.about.privacy')}
      </p>
      {report && (
        <span className="field__hint">
          {t('settings.about.reportSaved', { report, name: CREATOR.name, site: CREATOR.site })}
        </span>
      )}
      {check && check !== 'checking' && (
        <span className={`field__hint${check.state === 'error' ? ' field__hint--error' : ''}`}>
          {check.state === 'available'
            ? t('settings.about.available', { version: check.version })
            : check.state === 'current'
              ? t('settings.about.current')
              : check.state === 'disabled'
                ? t('settings.about.disabled')
                : t('settings.about.error', { error: check.error ?? t('settings.about.noAnswer') })}
        </span>
      )}
    </div>
  )
}

// Pasta do ComfyUI portátil que o app liga sozinho. Vazia: procura nas pastas de costume.
function ComfyFolderField({ path, onChange }: { path: string; onChange(path: string): void }): React.JSX.Element {
  const { t } = useT()
  const install = useWorkspace((s) => s.comfy?.install)
  const pick = async (): Promise<void> => {
    const folder = await window.spacepart.dialog.pickFolder(path || install)
    if (!folder) return
    onChange(folder)
    void useWorkspace.getState().refreshComfy(true)
  }
  return (
    <div className="field">
      <span className="field__label">{t('settings.comfyFolder.label')}</span>
      <div className="input-row">
        <input className="input" value={path} placeholder={install ? t('settings.comfyFolder.found', { install }) : t('settings.comfyFolder.auto')} readOnly />
        <button className="button" onClick={pick}>
          {t('common.choose')}
        </button>
        {path && (
          <button
            className="button"
            title={t('settings.comfyFolder.clearTitle')}
            onClick={() => {
              onChange('')
              void useWorkspace.getState().refreshComfy(true)
            }}
          >
            {t('common.clear')}
          </button>
        )}
      </div>
      <span className={`field__hint${path && !install ? ' field__hint--error' : ''}`}>
        {path && !install
          ? t('settings.comfyFolder.invalid')
          : t('settings.comfyFolder.hint')}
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

const SIZES: { id: TerminalSizePref; label: 'settings.size.compact' | 'settings.size.normal' | 'settings.size.large' }[] = [
  { id: 'compacto', label: 'settings.size.compact' },
  { id: 'normal', label: 'settings.size.normal' },
  { id: 'grande', label: 'settings.size.large' }
]

export function SettingsDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.settingsOpen)
  return open ? <Settings /> : null
}

// Preferências aplicadas na hora (cada mudança é salva sozinha).
function Settings(): React.JSX.Element {
  const { t } = useT()
  const prefs = useWorkspace((s) => s.prefs)
  const { setPrefs, setSettingsOpen } = useWorkspace.getState()
  const close = (): void => setSettingsOpen(false)
  // Foco no diálogo ao abrir, para o Esc fechar
  const dialogRef = useRef<HTMLDivElement>(null)
  useEffect(() => dialogRef.current?.focus(), [])
  const [fonts] = useState(() => TERMINAL_FONTS.map((name) => ({ name, installed: fontInstalled(name) })))
  const theme = THEMES.find((th) => th.id === prefs.theme) ?? THEMES[0]
  const accent = ACCENTS.find((a) => a.id === prefs.accent) ?? ACCENTS[0]

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        className="dialog dialog--scroll"
        ref={dialogRef}
        onKeyDown={(e) => e.key === 'Escape' && close()}
        tabIndex={-1}
      >
        <h2 className="dialog__title">{t('settings.title')}</h2>

        <h3 className="settings__section">{t('settings.section.language')}</h3>
        <div className="field">
          <span className="field__label">{t('settings.language.label')}</span>
          <div className="segmented">
            {LANGUAGES.map((l) => (
              <button
                key={l.id}
                data-language={l.id}
                lang={l.id === 'en' ? 'en' : 'pt-BR'}
                className={`segmented__option${prefs.language === l.id ? ' is-active' : ''}`}
                onClick={() => setPrefs({ language: l.id })}
              >
                {l.label}
              </button>
            ))}
          </div>
          <span className="field__hint">{t('settings.language.hint')}</span>
        </div>

        <h3 className="settings__section">{t('settings.section.appearance')}</h3>
        <div className="field">
          <span className="field__label">{t('settings.theme')}</span>
          <div className="theme-picker">
            {THEMES.map((th) => (
              <button
                key={th.id}
                data-theme-id={th.id}
                className={`theme-option theme-option--${th.id}${prefs.theme === th.id ? ' is-active' : ''}`}
                style={{ '--preview-accent': th.id === 'claro' ? accent.onLight : accent.color } as React.CSSProperties}
                onClick={() => setPrefs({ theme: th.id })}
              >
                <span className="theme-option__preview" aria-hidden="true">
                  <span />
                  <span />
                  <i />
                </span>
                <span className="theme-option__label">{th.label}</span>
              </button>
            ))}
          </div>
          <span className="field__hint">{theme.hint}</span>
        </div>

        <div className="field">
          <span className="field__label">{t('settings.accent')}</span>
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
                  style={{ '--swatch': resolveTheme(prefs.theme) === 'claro' ? a.onLight : a.color } as React.CSSProperties}
                />
                {a.label}
              </button>
            ))}
          </div>
          <span className="field__hint">{t('settings.accentHint')}</span>
        </div>

        <div className="field">
          <span className="field__label">{t('settings.font')}</span>
          <select
            className="input"
            value={prefs.terminalFont}
            onChange={(e) => setPrefs({ terminalFont: e.target.value })}
            style={{ fontFamily: `"${prefs.terminalFont}", var(--font-mono)` }}
          >
            {fonts.map((f) => (
              <option key={f.name} value={f.name} disabled={!f.installed}>
                {f.name}
                {f.installed ? '' : t('settings.fontMissing')}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <span className="field__label">{t('settings.size')}</span>
          <div className="segmented">
            {SIZES.map((s) => (
              <button
                key={s.id}
                className={`segmented__option${prefs.terminalSize === s.id ? ' is-active' : ''}`}
                onClick={() => setPrefs({ terminalSize: s.id })}
              >
                {t(s.label)}
              </button>
            ))}
          </div>
          <span className="field__hint">{t('settings.sizeHint')}</span>
        </div>

        <div className="field">
          <span className="field__label">{t('settings.fontSize')}</span>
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
          label={t('settings.toggle.copyOnSelect')}
          hint={t('settings.toggle.copyOnSelectHint')}
          value={prefs.copyOnSelect}
          onChange={(copyOnSelect) => setPrefs({ copyOnSelect })}
        />
        <Toggle
          label={t('settings.toggle.animations')}
          hint={t('settings.toggle.animationsHint')}
          value={prefs.animations}
          onChange={(animations) => setPrefs({ animations })}
        />
        <Toggle
          label={t('settings.toggle.dashboardOnStart')}
          hint={t('settings.toggle.dashboardOnStartHint')}
          value={prefs.dashboardOnStart}
          onChange={(dashboardOnStart) => setPrefs({ dashboardOnStart })}
        />

        <h3 className="settings__section">{t('settings.section.agents')}</h3>
        <Toggle
          label={t('settings.toggle.notifications')}
          hint={t('settings.toggle.notificationsHint')}
          value={prefs.notifications}
          onChange={(notifications) => setPrefs({ notifications })}
        />
        <Toggle
          label={t('settings.toggle.chime')}
          hint={t('settings.toggle.chimeHint')}
          value={prefs.chime}
          onChange={(chime) => {
            setPrefs({ chime })
            if (chime) playChime('waiting')
          }}
        />
        <Toggle
          label={t('settings.toggle.resumeConversations')}
          hint={t('settings.toggle.resumeConversationsHint')}
          value={prefs.resumeConversations}
          onChange={(resumeConversations) => setPrefs({ resumeConversations })}
        />
        <Toggle
          label={t('settings.toggle.autoAllowSpacepartTools')}
          hint={t('settings.toggle.autoAllowSpacepartToolsHint')}
          value={prefs.autoAllowSpacepartTools}
          onChange={(autoAllowSpacepartTools) => setPrefs({ autoAllowSpacepartTools })}
        />

        <Toggle
          label={t('settings.toggle.claudeLimitMeter')}
          hint={t('settings.toggle.claudeLimitMeterHint')}
          value={prefs.claudeLimitMeter}
          onChange={(claudeLimitMeter) => setPrefs({ claudeLimitMeter })}
        />

        <Toggle
          label={t('settings.toggle.openCodeMini')}
          hint={t('settings.toggle.openCodeMiniHint')}
          value={prefs.openCodeMini}
          onChange={(openCodeMini) => setPrefs({ openCodeMini })}
        />

        <Toggle
          label={t('settings.toggle.securityGuard')}
          hint={t('settings.toggle.securityGuardHint')}
          value={prefs.securityGuard}
          onChange={(securityGuard) => setPrefs({ securityGuard })}
        />

        <h3 className="settings__section">{t('settings.section.phone')}</h3>
        <PhoneField />

        <h3 className="settings__section">{t('settings.section.notes')}</h3>
        <SecondBrainField path={prefs.secondBrainPath} onChange={(secondBrainPath) => setPrefs({ secondBrainPath })} />

        <h3 className="settings__section">{t('settings.section.images')}</h3>
        <ComfyField url={prefs.comfyUrl} onChange={(comfyUrl) => setPrefs({ comfyUrl })} />
        <ComfyFolderField path={prefs.comfyPath} onChange={(comfyPath) => setPrefs({ comfyPath })} />
        <div className="field">
          <span className="field__label">{t('settings.images.label')}</span>
          <div className="input-row">
            <button className="button" onClick={() => useWorkspace.getState().openImageSetup()}>
              {t('settings.images.install')}
            </button>
          </div>
          <span className="field__hint">{t('settings.images.hint')}</span>
        </div>
        <Toggle
          label={t('settings.toggle.comfyAutoStart')}
          hint={t('settings.toggle.comfyAutoStartHint')}
          value={prefs.comfyAutoStart}
          onChange={(comfyAutoStart) => {
            setPrefs({ comfyAutoStart })
            void useWorkspace.getState().refreshComfy(true)
          }}
        />

        <h3 className="settings__section">{t('settings.section.about')}</h3>
        <AboutField />

        <div className="dialog__actions">
          <button className="button button--left" onClick={() => window.spacepart.log.openFolder()}>
            {t('settings.openLogs')}
          </button>
          <button className="button button--primary" onClick={close}>
            {t('common.close')}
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

// Celular na rede local: liga a página que o celular abre pelo QR code (ver phone.ts no main)
function PhoneField(): React.JSX.Element {
  const { t } = useT()
  const [status, setStatus] = useState<PhoneStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const refreshing = useRef(0)
  useEffect(() => {
    let alive = true
    const read = (): void => {
      const seq = ++refreshing.current
      void window.spacepart.app.phone.status().then((value) => {
        if (alive && seq === refreshing.current) setStatus(value)
      }).catch(console.error)
    }
    read()
    const timer = setInterval(read, 5000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])
  const run = async (action: () => Promise<PhoneStatus>): Promise<boolean> => {
    if (busy) return false
    setBusy(true)
    setError('')
    ++refreshing.current
    try {
      const result = await action()
      ++refreshing.current
      setStatus(result)
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      return false
    } finally {
      setBusy(false)
    }
  }
  const add = async (): Promise<void> => {
    if (!name.trim()) return
    if (await run(() => window.spacepart.app.phone.device({ type: 'add', name }))) setName('')
  }
  return (
    <>
      <Toggle
        label={t('settings.toggle.phone')}
        hint={t('settings.toggle.phoneHint')}
        value={status?.enabled ?? false}
        onChange={(enabled) => void run(() => window.spacepart.app.phone.set(enabled))}
      />
      {error && <p className="dialog__error" role="alert">{error}</p>}
      {status?.enabled && (
        <div className="field">
          {status.error ? <p className="dialog__error">{status.error}</p> : (
            <>
              <div className="input-row">
                <input className="input" placeholder={t('settings.phone.name')} aria-label={t('settings.phone.name')} maxLength={80}
                  value={name} onChange={(event) => setName(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void add() } }} />
                <button type="button" className="button" disabled={busy || !name.trim()} onClick={() => void add()}>{t('settings.phone.add')}</button>
              </div>
              {status.qr && (
                <div className="phone-pair">
                  <img className="phone-pair__qr" src={status.qr} alt={t('settings.phone.qrAlt')} />
                  <div className="phone-pair__text">
                    <span className="field__label">{t('settings.phone.pair', { name: status.devices.find((device) => device.id === status.pairing)?.name ?? '' })}</span>
                    <span className="field__hint">{t('settings.phone.camera')}</span>
                    <button type="button" className="button" onClick={() => status.url && void navigator.clipboard.writeText(status.url)}>{t('settings.phone.copyLink')}</button>
                  </div>
                </div>
              )}
              <p className="field__hint">{t('settings.phone.http')}</p>
              {status.devices.map((device) => (
                <fieldset className="phone-device" key={device.id} disabled={busy}>
                  <legend>{device.name} · {device.connected ? t('settings.phone.connected') : t('settings.phone.offline')}</legend>
                  {([['send', 'settings.phone.send'], ['approve', 'settings.phone.approve'], ['interrupt', 'settings.phone.interrupt']] as const).map(([key, label]) => (
                    <label key={key}>
                      <input type="checkbox" checked={device.permissions[key]} onChange={(event) => void run(() =>
                        window.spacepart.app.phone.device({ type: 'permissions', id: device.id,
                          permissions: { ...device.permissions, [key]: event.target.checked } }))} />
                      {t(label)}
                    </label>
                  ))}
                  <button type="button" className="button" onClick={async () => {
                    if (await askConfirm({ title: t('settings.phone.revokeTitle', { name: device.name }), message: t('settings.phone.revokeMessage'), confirm: t('settings.phone.revoke'), danger: true, icon: 'shield' })) void run(() => window.spacepart.app.phone.device({ type: 'revoke', id: device.id }))
                  }}>{t('settings.phone.revoke')}</button>
                </fieldset>
              ))}
            </>
          )}
        </div>
      )}
    </>
  )
}
