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

// Endereço do ComfyUI que os geradores de imagem usam, com o estado da conexão.
// O endereço é salvo ao sair do campo (ou com Enter), e aí o app confere de novo.
function ComfyField({ url, onChange }: { url: string; onChange(url: string): void }): React.JSX.Element {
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
      <span className="field__label">ComfyUI (geradores de imagem)</span>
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
          {checking ? 'Conferindo…' : 'Conferir'}
        </button>
        {comfy?.ok && (
          <button className="button" title="Abre a interface do ComfyUI no navegador" onClick={() => window.open(comfy.url)}>
            Abrir
          </button>
        )}
      </div>
      <span className={`comfy-status${comfy ? (comfy.ok ? ' comfy-status--ok' : ' comfy-status--off') : ''}`}>
        {!comfy
          ? 'Conferindo o ComfyUI…'
          : comfy.ok
            ? `Conectado${comfy.managed ? ' (ligado pelo CodingParty)' : ''}${comfy.device ? ` · ${comfy.device}` : ''}${comfy.vramMB ? ` · ${(comfy.vramMB / 1024).toFixed(1)} GB` : ''} · ${
                comfy.checkpoints.length === 1 ? '1 modelo' : `${comfy.checkpoints.length} modelos`
              }`
            : comfy.starting
              ? 'Ligando o ComfyUI…'
              : 'Não conectado'}
      </span>
      <span className="field__hint">
        {comfy && !comfy.ok && !comfy.starting
          ? comfy.error?.includes('fechou sozinho')
            ? comfy.error
            : 'Sem um ComfyUI aberto nem a versão portátil numa das pastas abaixo. Os modelos (.safetensors) vão na pasta ComfyUI/models/checkpoints.'
          : comfy?.ok && comfy.checkpoints.length === 0
            ? 'O ComfyUI está aberto, mas sem modelos: coloque um arquivo .safetensors na pasta ComfyUI/models/checkpoints e confira de novo.'
            : 'As imagens geradas vão para Imagens\\CodingParty. Em placas de vídeo com 6 GB ou menos, modelos SD 1.5 em 512 × 512 são os mais rápidos.'}
      </span>
    </div>
  )
}

// Versão, quem fez e atualizações
function AboutField(): React.JSX.Element {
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
        <span className="about__version">{info ? `v${info.version}${info.portable ? ' · portátil' : ''}${info.dev ? ' · desenvolvimento' : ''}` : ''}</span>
      </div>
      <span className="about__creator">
        Criado por <strong>{CREATOR.name}</strong> ·{' '}
        <a href={CREATOR.url} target="_blank" rel="noreferrer">
          {CREATOR.site}
        </a>
      </span>
      <div className="input-row">
        <button className="button" disabled={check === 'checking'} onClick={look}>
          {check === 'checking' ? 'Procurando…' : 'Procurar atualizações'}
        </button>
        {check && check !== 'checking' && check.state === 'available' && (
          <button className="button button--primary" onClick={() => void window.spacepart.app.installUpdate()}>
            {info?.portable ? `Baixar a ${check.version}` : `Atualizar para a ${check.version}`}
          </button>
        )}
      </div>
      <div className="input-row">
        <button className="button" onClick={() => useWorkspace.getState().setOnboardingOpen(true)}>
          Primeiros passos
        </button>
        <button
          className="button"
          title="Gera um relatório na Área de Trabalho (versão, sistema e o fim dos logs) para você mandar"
          onClick={async () => setReport(await window.spacepart.app.reportProblem())}
        >
          Reportar problema
        </button>
        <button className="button" onClick={() => window.spacepart.app.openLicenses()}>
          Licenças de terceiros
        </button>
      </div>
      <p className="about__privacy">
        <strong>Privacidade.</strong> O CodingParty não coleta nada: não tem conta, telemetria nem análise de uso. Workspaces, notas,
        logs e relatórios de queda ficam neste computador. O app só usa a internet para procurar versões novas dele e dos agentes, e
        para o que você pedir (sites nos portais, instalar um agente ou o gerador de imagens). Cada agente (Claude Code, Codex…) segue
        as regras de privacidade da empresa dele.
      </p>
      {report && (
        <span className="field__hint">
          Relatório salvo em {report}. Confira o que tem dentro e mande para {CREATOR.name} ({CREATOR.site}) contando o que
          aconteceu.
        </span>
      )}
      {check && check !== 'checking' && (
        <span className={`field__hint${check.state === 'error' ? ' field__hint--error' : ''}`}>
          {check.state === 'available'
            ? `A versão ${check.version} está disponível.`
            : check.state === 'current'
              ? 'Você está na versão mais nova.'
              : check.state === 'disabled'
                ? 'Rodando do código (desenvolvimento): as atualizações valem só para o app instalado.'
                : `Não deu para procurar agora: ${check.error ?? 'sem resposta'}.`}
        </span>
      )}
    </div>
  )
}

// Pasta do ComfyUI portátil que o app liga sozinho. Vazia: procura nas pastas de costume.
function ComfyFolderField({ path, onChange }: { path: string; onChange(path: string): void }): React.JSX.Element {
  const install = useWorkspace((s) => s.comfy?.install)
  const pick = async (): Promise<void> => {
    const folder = await window.spacepart.dialog.pickFolder(path || install)
    if (!folder) return
    onChange(folder)
    void useWorkspace.getState().refreshComfy(true)
  }
  return (
    <div className="field">
      <span className="field__label">Pasta do ComfyUI</span>
      <div className="input-row">
        <input className="input" value={path} placeholder={install ? `Achei sozinho: ${install}` : 'Procurar nas pastas de costume'} readOnly />
        <button className="button" onClick={pick}>
          Escolher…
        </button>
        {path && (
          <button
            className="button"
            title="Voltar a procurar sozinho"
            onClick={() => {
              onChange('')
              void useWorkspace.getState().refreshComfy(true)
            }}
          >
            Limpar
          </button>
        )}
      </div>
      <span className={`field__hint${path && !install ? ' field__hint--error' : ''}`}>
        {path && !install
          ? 'Essa pasta não tem o ComfyUI portátil (precisa ter python_embeded e ComfyUI\\main.py).'
          : 'A versão portátil para Windows: a pasta que tem python_embeded e ComfyUI.'}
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
                  style={{ '--swatch': resolveTheme(prefs.theme) === 'claro' ? a.onLight : a.color } as React.CSSProperties}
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

        <Toggle
          label="Copiar ao selecionar"
          hint="Selecionar texto num terminal já copia, sem precisar de Ctrl+C."
          value={prefs.copyOnSelect}
          onChange={(copyOnSelect) => setPrefs({ copyOnSelect })}
        />
        <Toggle
          label="Animações"
          hint="Painéis, câmera, Mesa, cabos e estados dos agentes se movem com suavidade. Com os efeitos de animação do Windows desligados, ficam desligadas também."
          value={prefs.animations}
          onChange={(animations) => setPrefs({ animations })}
        />
        <Toggle
          label="Abrir na tela inicial"
          hint="Ao abrir o app, mostra o resumo dos workspaces e dos agentes, sem ligar nenhum agente até você entrar num workspace. Desligado, abre direto no canvas do último workspace."
          value={prefs.dashboardOnStart}
          onChange={(dashboardOnStart) => setPrefs({ dashboardOnStart })}
        />

        <h3 className="settings__section">Agentes</h3>
        <Toggle
          label="Notificações do Windows"
          hint="Avisa quando um agente para de trabalhar e o CodingParty está em segundo plano."
          value={prefs.notifications}
          onChange={(notifications) => setPrefs({ notifications })}
        />
        <Toggle
          label="Som de aviso"
          hint="Toca um som curto e pisca a barra de tarefas quando um agente espera você ou termina, com o CodingParty em segundo plano."
          value={prefs.chime}
          onChange={(chime) => {
            setPrefs({ chime })
            if (chime) playChime('waiting')
          }}
        />
        <Toggle
          label="Continuar as conversas ao reabrir"
          hint="Ao abrir o app, Claude Code, OpenCode, Freebuff e ZCode continuam a última conversa na pasta deles."
          value={prefs.resumeConversations}
          onChange={(resumeConversations) => setPrefs({ resumeConversations })}
        />
        <Toggle
          label="Liberar as ferramentas do CodingParty no Claude Code"
          hint="O Claude Code usa spacepart e as ferramentas spacepart_* sem pedir permissão a cada vez. Vale para agentes iniciados depois da mudança."
          value={prefs.autoAllowSpacepartTools}
          onChange={(autoAllowSpacepartTools) => setPrefs({ autoAllowSpacepartTools })}
        />

        <Toggle
          label="Medir os limites do plano do Claude Code"
          hint="Mostra a porcentagem no painel de uso. Usa a barra de status do Claude Code, que passa a mostrar contexto e limites no rodapé dele, no lugar da maioria das dicas de teclado. Vale para agentes iniciados depois da mudança."
          value={prefs.claudeLimitMeter}
          onChange={(claudeLimitMeter) => setPrefs({ claudeLimitMeter })}
        />

        <Toggle
          label="OpenCode na interface mínima"
          hint="Abre o OpenCode com --mini: sem a tela grande com o logo, ocupando menos espaço no cartão. O contador de contexto pode não aparecer nesse modo. Vale para agentes iniciados depois da mudança."
          value={prefs.openCodeMini}
          onChange={(openCodeMini) => setPrefs({ openCodeMini })}
        />

        <Toggle
          label="Trava de segurança"
          hint="Antes de um agente rodar algo como administrador, mexer no registro do Windows ou apagar fora da pasta do projeto, o CodingParty pede sua aprovação (no OpenCode, a pergunta aparece no terminal dele). Vale para agentes iniciados depois da mudança."
          value={prefs.securityGuard}
          onChange={(securityGuard) => setPrefs({ securityGuard })}
        />

        <h3 className="settings__section">Celular</h3>
        <PhoneField />

        <h3 className="settings__section">Notas</h3>
        <SecondBrainField path={prefs.secondBrainPath} onChange={(secondBrainPath) => setPrefs({ secondBrainPath })} />

        <h3 className="settings__section">Imagens</h3>
        <ComfyField url={prefs.comfyUrl} onChange={(comfyUrl) => setPrefs({ comfyUrl })} />
        <ComfyFolderField path={prefs.comfyPath} onChange={(comfyPath) => setPrefs({ comfyPath })} />
        <div className="field">
          <span className="field__label">Modelos e instalação</span>
          <div className="input-row">
            <button className="button" onClick={() => useWorkspace.getState().openImageSetup()}>
              Instalar a geração de imagens ou mais modelos…
            </button>
          </div>
          <span className="field__hint">Baixa o ComfyUI (se ainda não houver) e os modelos anime e realista.</span>
        </div>
        <Toggle
          label="Ligar o ComfyUI sozinho"
          hint="Quando um gerador precisa e o ComfyUI está desligado, o CodingParty liga a versão portátil (sem janela) e desliga ao fechar o app."
          value={prefs.comfyAutoStart}
          onChange={(comfyAutoStart) => {
            setPrefs({ comfyAutoStart })
            void useWorkspace.getState().refreshComfy(true)
          }}
        />

        <h3 className="settings__section">Sobre</h3>
        <AboutField />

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

// Celular na rede local: liga a página que o celular abre pelo QR code (ver phone.ts no main)
function PhoneField(): React.JSX.Element {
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
        label="Acesso pelo celular"
        hint="Abre a Central e os agentes na rede local. Cada celular começa com acesso de leitura."
        value={status?.enabled ?? false}
        onChange={(enabled) => void run(() => window.spacepart.app.phone.set(enabled))}
      />
      {error && <p className="dialog__error" role="alert">{error}</p>}
      {status?.enabled && (
        <div className="field">
          {status.error ? <p className="dialog__error">{status.error}</p> : (
            <>
              <div className="input-row">
                <input className="input" placeholder="Nome do celular" aria-label="Nome do celular" maxLength={80}
                  value={name} onChange={(event) => setName(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void add() } }} />
                <button type="button" className="button" disabled={busy || !name.trim()} onClick={() => void add()}>Adicionar celular</button>
              </div>
              {status.qr && (
                <div className="phone-pair">
                  <img className="phone-pair__qr" src={status.qr} alt="QR code para abrir no celular" />
                  <div className="phone-pair__text">
                    <span className="field__label">Parear {status.devices.find((device) => device.id === status.pairing)?.name}</span>
                    <span className="field__hint">Abra a câmera do celular no mesmo Wi-Fi.</span>
                    <button type="button" className="button" onClick={() => status.url && void navigator.clipboard.writeText(status.url)}>Copiar link</button>
                  </div>
                </div>
              )}
              <p className="field__hint">As telas e mensagens usam HTTP na rede local. Use em uma rede de confiança.</p>
              {status.devices.map((device) => (
                <fieldset className="phone-device" key={device.id} disabled={busy}>
                  <legend>{device.name} · {device.connected ? 'Conectado' : 'Offline'}</legend>
                  {([['send', 'Enviar mensagem'], ['approve', 'Aprovar entrega Git'], ['interrupt', 'Interromper agente']] as const).map(([key, label]) => (
                    <label key={key}>
                      <input type="checkbox" checked={device.permissions[key]} onChange={(event) => void run(() =>
                        window.spacepart.app.phone.device({ type: 'permissions', id: device.id,
                          permissions: { ...device.permissions, [key]: event.target.checked } }))} />
                      {label}
                    </label>
                  ))}
                  <button type="button" className="button" onClick={async () => {
                    if (await askConfirm({ title: `Revogar o acesso de ${device.name}?`, message: 'Este celular deixa de ver e controlar o CodingParty. Para voltar, adicione de novo pelo QR code.', confirm: 'Revogar acesso', danger: true, icon: 'shield' })) void run(() => window.spacepart.app.phone.device({ type: 'revoke', id: device.id }))
                  }}>Revogar acesso</button>
                </fieldset>
              ))}
            </>
          )}
        </div>
      )}
    </>
  )
}
