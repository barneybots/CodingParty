import { useCallback, useEffect, useState } from 'react'
import { CREATOR, SETUP_AGENTS, SETUP_TOOLS, type AgentUpdate, type SetupCheck, type SetupItem } from '@shared/ipc'
import { Logo } from '../components/Logo'
import { useWorkspace } from '../store/workspace'

export function OnboardingDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.onboardingOpen)
  return open ? <Onboarding /> : null
}

// Abre um terminal no meio da tela e digita o comando de instalação assim que ele estiver pronto:
// a pessoa vê o andamento e responde o que o instalador perguntar
export function runInTerminal(title: string, command: string): void {
  const ws = useWorkspace.getState()
  const { x, y, zoom } = ws.viewport
  const center = { x: (window.innerWidth / 2 - x) / zoom, y: (window.innerHeight / 2 - y) / zoom }
  const id = ws.addTerminal({ title, kind: 'shell', cwd: '', center })
  const off = window.spacepart.pty.onData(id, () => {
    off()
    setTimeout(() => void window.spacepart.pty.submit(id, command), 700)
  })
}

// Primeiros passos: abre sozinha na primeira vez. Mostra quais agentes estão instalados (e o
// Node.js e o Git, de que eles precisam), instala o que faltar num terminal à vista e leva à
// instalação da geração de imagens.
function Onboarding(): React.JSX.Element {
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
  useEffect(() => {
    void recheck()
    void refreshComfy(true, false)
  }, [recheck, refreshComfy])

  const install = (item: SetupItem): void => {
    if (!item.command) return
    runInTerminal(`Instalar ${item.label}`, item.command)
    close()
  }

  const row = (item: SetupItem): React.JSX.Element => {
    const ok = check?.installed[item.id]
    const missing = (item.needs ?? []).filter((n) => check && !check.installed[n])
    const label = (id: string): string => [...SETUP_AGENTS, ...SETUP_TOOLS].find((t) => t.id === id)?.label ?? id
    const canInstall = check && !ok && missing.length === 0 && (!item.winget || check.winget)
    const update = ok ? updates.find((u) => u.id === item.id) : undefined
    return (
      <div key={item.id} className={`setup-row${ok ? ' is-ok' : ''}`}>
        <span className={`setup-row__mark${check ? (ok ? ' is-ok' : ' is-missing') : ''}`}>{check ? (ok ? '✓' : '–') : '…'}</span>
        <div className="setup-row__text">
          <span className="setup-row__name">{item.label}</span>
          <span className="setup-row__hint">
            {update
              ? `Versão nova: ${update.latest} (você tem ${update.current}). Feche os agentes ${item.label} abertos antes de atualizar.`
              : !check || ok
              ? item.hint
              : missing.length
                ? `Precisa de ${missing.map(label).join(' e ')} antes.`
                : item.winget && !check.winget
                  ? 'Baixe pelo site (o instalador de apps do Windows não está disponível).'
                  : item.hint}
          </span>
        </div>
        {update && (
          <div className="setup-row__actions">
            <button
              className="button button--primary"
              title={update.command}
              onClick={() => {
                runInTerminal(`Atualizar ${item.label}`, update.command)
                close()
              }}
            >
              Atualizar
            </button>
          </div>
        )}
        {check && !ok && (
          <div className="setup-row__actions">
            <a className="button" href={item.url} target="_blank" rel="noreferrer">
              Site
            </a>
            {item.command && (
              <button className="button button--primary" disabled={!canInstall} onClick={() => install(item)} title={item.command}>
                Instalar
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  const anyAgent = check && SETUP_AGENTS.some((a) => check.installed[a.id])
  const images = imageProgress?.state === 'running'
    ? `Instalando: ${imageProgress.label}${imageProgress.percent !== undefined ? ` ${imageProgress.percent}%` : ''}`
    : comfy?.install
      ? `Instalada (${comfy.checkpoints.length === 1 ? '1 modelo' : `${comfy.checkpoints.length} modelos`}).`
      : 'Opcional: o ComfyUI e os modelos anime e realista, para os agentes gerarem imagens.'

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog onboarding" tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <div className="onboarding__head">
          <Logo className="onboarding__logo" />
          <div>
            <h2 className="dialog__title">Primeiros passos</h2>
            <span className="onboarding__by">
              CodingParty · criado por {CREATOR.name} ·{' '}
              <a href={CREATOR.url} target="_blank" rel="noreferrer">
                {CREATOR.site}
              </a>
            </span>
          </div>
        </div>
        <p className="onboarding__text">
          Cada terminal do canvas roda um agente de IA. Instale pelo menos um; cada um usa a sua própria conta, e na primeira
          vez que abrir ele pede para você entrar. O botão Instalar abre um terminal com o comando: acompanhe e responda o
          que ele perguntar.
        </p>

        <h3 className="settings__section">Agentes</h3>
        {SETUP_AGENTS.map(row)}
        <h3 className="settings__section">O que eles precisam</h3>
        {SETUP_TOOLS.map(row)}

        <h3 className="settings__section">Geração de imagens</h3>
        <div className={`setup-row${comfy?.install ? ' is-ok' : ''}`}>
          <span className={`setup-row__mark${comfy ? (comfy.install ? ' is-ok' : ' is-missing') : ''}`}>{comfy?.install ? '✓' : '–'}</span>
          <div className="setup-row__text">
            <span className="setup-row__name">ComfyUI e modelos</span>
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
              {comfy?.install ? 'Mais modelos' : 'Escolher'}
            </button>
          </div>
        </div>

        <div className="dialog__actions">
          <button className="button button--left" disabled={checking} onClick={() => void recheck(true)}>
            {checking ? 'Conferindo…' : 'Conferir de novo'}
          </button>
          <button className="button button--primary" onClick={close}>
            {anyAgent ? 'Começar' : 'Fechar'}
          </button>
        </div>
      </div>
    </div>
  )
}
