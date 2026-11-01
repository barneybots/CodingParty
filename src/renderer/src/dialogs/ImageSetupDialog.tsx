import { useEffect, useRef, useState } from 'react'
import { COMFY_DOWNLOAD_GB, COMFY_INSTALLED_GB, IMAGE_MODELS, type ImageSetupChoice } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'

export function ImageSetupDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.imageSetup.open)
  return open ? <ImageSetup /> : null
}

const gb = (n: number): string => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`

// Instala a geração de imagens: o ComfyUI (se ainda não houver) e os modelos escolhidos.
// Abre sozinha no primeiro início quando a escolha foi feita no instalador do CodingParty.
function ImageSetup(): React.JSX.Element {
  const { choice: initial, autoStart, progress } = useWorkspace((s) => s.imageSetup)
  const comfy = useWorkspace((s) => s.comfy)
  const { closeImageSetup, refreshComfy } = useWorkspace.getState()
  const [choice, setChoice] = useState<ImageSetupChoice>(initial ?? { anime: true, realista: true })
  const started = useRef(false)
  const running = progress?.state === 'running'
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void refreshComfy(true, false)
    dialogRef.current?.focus()
  }, [refreshComfy])

  const has = (file: string): boolean => Boolean(comfy?.checkpoints.some((c) => c === file || c.endsWith(`\\${file}`)))
  const needsComfy = !comfy?.install
  const picked = IMAGE_MODELS.filter((m) => choice[m.id] && !has(m.file))
  const download = (needsComfy && picked.length ? COMFY_DOWNLOAD_GB : 0) + picked.reduce((s, m) => s + m.sizeGB, 0)
  const disk = download + (needsComfy && picked.length ? COMFY_INSTALLED_GB - COMFY_DOWNLOAD_GB : 0)

  const start = (): void => {
    started.current = true
    window.spacepart.generator.setupStart(choice)
  }

  // Escolha vinda do instalador: começa sozinho
  useEffect(() => {
    if (autoStart && !started.current) start()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const close = (): void => {
    if (!running) closeImageSetup()
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog image-setup" ref={dialogRef} tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">Geração de imagens</h2>
        <p className="image-setup__text">
          O CodingParty gera imagens com o ComfyUI, que roda no seu computador (na placa de vídeo, se houver uma
          compatível). Escolha os modelos: cada um tem um estilo, e os agentes escolhem o certo para cada pedido.
        </p>

        <div className="image-setup__models">
          {IMAGE_MODELS.map((m) => {
            const installed = has(m.file)
            return (
              <label key={m.id} className={`image-setup__model${installed ? ' is-installed' : ''}`}>
                <input
                  type="checkbox"
                  checked={installed || choice[m.id]}
                  disabled={installed || running}
                  onChange={(e) => setChoice({ ...choice, [m.id]: e.target.checked })}
                />
                <span className="image-setup__model-name">{m.label}</span>
                <span className="image-setup__model-size">{installed ? 'instalado' : gb(m.sizeGB)}</span>
              </label>
            )
          })}
        </div>

        <p className="field__hint">
          {needsComfy
            ? `Inclui o ComfyUI (${gb(COMFY_DOWNLOAD_GB)} para baixar). `
            : `ComfyUI já instalado em ${comfy?.install}. `}
          {picked.length
            ? `Total: ${gb(download)} para baixar, uns ${gb(disk)} no disco. Os arquivos vêm das páginas oficiais (GitHub do ComfyUI e Hugging Face dos autores).`
            : 'Nada novo para baixar.'}
        </p>

        {progress && (
          <div className={`image-setup__progress image-setup__progress--${progress.state}`} role="status">
            <div className="image-setup__label">
              {progress.state === 'running' && progress.steps > 1 ? `Passo ${progress.step} de ${progress.steps} · ` : ''}
              {progress.label}
              {progress.state === 'running' && progress.percent !== undefined ? ` ${progress.percent}%` : ''}
            </div>
            {progress.state === 'running' && (
              <div className="image-setup__bar">
                <span style={{ width: `${progress.percent ?? 0}%` }} />
              </div>
            )}
            {progress.error && <div className="image-setup__error">{progress.error}</div>}
          </div>
        )}

        <div className="dialog__actions">
          {running ? (
            <button className="button" onClick={() => window.spacepart.generator.setupCancel()}>
              Cancelar
            </button>
          ) : (
            <>
              <button className="button" onClick={close}>
                {progress?.state === 'done' ? 'Fechar' : 'Agora não'}
              </button>
              {progress?.state !== 'done' && (
                <button className="button button--primary" disabled={picked.length === 0} onClick={start}>
                  {progress?.state === 'error' || progress?.state === 'canceled' ? 'Tentar de novo' : 'Instalar'}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
