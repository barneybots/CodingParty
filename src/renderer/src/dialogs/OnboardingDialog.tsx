import { useCallback, useEffect, useState } from 'react'
import { CREATOR, SETUP_AGENTS, SETUP_TOOLS, type AgentUpdate, type SetupCheck, type SetupItem } from '@shared/ipc'
import { Logo } from '../components/Logo'
import { startSetupRun, useSetupRun } from './SetupRunDialog'
import { useWorkspace } from '../store/workspace'
import { useT } from '../i18n'

export function OnboardingDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.onboardingOpen)
  return open ? <Onboarding /> : null
}

// Primeiros passos: abre sozinha na primeira vez. Mostra quais agentes estão instalados (e o
// Node.js e o Git, de que eles precisam), instala o que faltar numa janela de instalação (fora do canvas) e leva à
// instalação da geração de imagens.
function Onboarding(): React.JSX.Element {
  const { t, tn } = useT()
  const { setOnboardingOpen, openImageSetup, refreshComfy } = useWorkspace.getState()
  const comfy = useWorkspace((s) => s.comfy)
  const imageProgress = useWorkspace((s) => s.imageSetup.progress)
  const [check, setCheck] = useState<SetupCheck | null>(null)
  const [checking, setChecking] = useState(false)
  const [updates, setUpdates] = useState<AgentUpdate[]>([])
  const close = (): void => setOnboardingOpen(false)

  const recheck = useCallback(async (force = false) => {
    setChecking(true)
    setCheck(await window.spacepart.app.setupCheck())
    setChecking(false)
    // Versões novas vêm do npm (pela internet) e chegam depois
    setUpdates(await window.spacepart.app.agentUpdates(force).catch(() => []))
  }, [])
  // Uma instalação terminou: confere de novo (e as versões, sem usar as guardadas)
  const setupTick = useSetupRun((s) => s.tick)
  useEffect(() => {
    if (setupTick) void recheck(true)
  }, [setupTick, recheck])
  useEffect(() => {
    void recheck()
    void refreshComfy(true, false)
  }, [recheck, refreshComfy])

  // Roda numa janela própria, fora do canvas: não precisa de workspace aberto
  const install = (item: SetupItem): void => {
    if (!item.command) return
    void startSetupRun(item.id, 'install', t('home.onboarding.installItem', { name: item.label }))
  }

  const row = (item: SetupItem): React.JSX.Element => {
    const ok = check?.installed[item.id]
    const missing = (item.needs ?? []).filter((n) => check && !check.installed[n])
    const label = (id: string): string => [...SETUP_AGENTS, ...SETUP_TOOLS].find((tool) => tool.id === id)?.label ?? id
    const canInstall = check && !ok && missing.length === 0 && (!item.winget || check.winget)
    const update = ok ? updates.find((u) => u.id === item.id) : undefined
    return (
      <div key={item.id} className={`setup-row${ok ? ' is-ok' : ''}`}>
        <span className={`setup-row__mark${check ? (ok ? ' is-ok' : ' is-missing') : ''}`}>{check ? (ok ? '✓' : '–') : '…'}</span>
        <div className="setup-row__text">
          <span className="setup-row__name">{item.label}</span>
          <span className="setup-row__hint">
            {update
              ? t('home.onboarding.newVersion', { latest: update.latest, current: update.current, name: item.label })
              : !check || ok
              ? item.hint
              : missing.length
                ? t('home.onboarding.needs', { items: missing.map(label).join(t('home.onboarding.and')) })
                : item.winget && !check.winget
                  ? t('home.onboarding.noWinget')
                  : item.hint}
          </span>
        </div>
        {update && (
          <div className="setup-row__actions">
            <button
              className="button button--primary"
              title={update.command}
              onClick={() => void startSetupRun(item.id, 'update', t('home.onboarding.updateItem', { name: item.label }))}
            >
              {t('home.onboarding.update')}
            </button>
          </div>
        )}
        {check && !ok && (
          <div className="setup-row__actions">
            <a className="button" href={item.url} target="_blank" rel="noreferrer">
              {t('home.onboarding.site')}
            </a>
            {item.command && (
              <button className="button button--primary" disabled={!canInstall} onClick={() => install(item)} title={item.command}>
                {t('home.onboarding.install')}
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  const anyAgent = check && SETUP_AGENTS.some((a) => check.installed[a.id])
  const images = imageProgress?.state === 'running'
    ? t('home.onboarding.imagesInstalling', { label: imageProgress.label }) + (imageProgress.percent !== undefined ? ` ${imageProgress.percent}%` : '')
    : comfy?.install
      ? t('home.onboarding.imagesInstalled', { models: tn('home.onboarding.modelCount', comfy.checkpoints.length) })
      : t('home.onboarding.imagesOptional')

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog onboarding" tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div className="onboarding__head">
          <Logo className="onboarding__logo" />
          <div>
            <h2 className="dialog__title">{t('home.onboarding.title')}</h2>
            <span className="onboarding__by">
              {t('home.onboarding.by', { name: CREATOR.name })}{' '}
              <a href={CREATOR.url} target="_blank" rel="noreferrer">
                {CREATOR.site}
              </a>
            </span>
          </div>
        </div>
        <p className="onboarding__text">
          {t('home.onboarding.intro')}
        </p>

        <h3 className="settings__section">{t('home.onboarding.agents')}</h3>
        {SETUP_AGENTS.map(row)}
        <h3 className="settings__section">{t('home.onboarding.tools')}</h3>
        {SETUP_TOOLS.map(row)}

        <h3 className="settings__section">{t('home.onboarding.images')}</h3>
        <div className={`setup-row${comfy?.install ? ' is-ok' : ''}`}>
          <span className={`setup-row__mark${comfy ? (comfy.install ? ' is-ok' : ' is-missing') : ''}`}>{comfy?.install ? '✓' : '–'}</span>
          <div className="setup-row__text">
            <span className="setup-row__name">{t('home.onboarding.comfy')}</span>
            <span className="setup-row__hint">{images}</span>
          </div>
          <div className="setup-row__actions">
            <button
              className="button"
              onClick={() => {
                close()
                openImageSetup()
              }}
            >
              {comfy?.install ? t('home.onboarding.moreModels') : t('home.onboarding.choose')}
            </button>
          </div>
        </div>

        <div className="dialog__actions">
          <button className="button button--left" disabled={checking} onClick={() => void recheck(true)}>
            {checking ? t('home.onboarding.checking') : t('home.onboarding.recheck')}
          </button>
          <button className="button button--primary" onClick={close}>
            {anyAgent ? t('home.onboarding.start') : t('common.close')}
          </button>
        </div>
      </div>
    </div>
  )
}
