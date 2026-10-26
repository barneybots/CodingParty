import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NodeResizer, useStore, type NodeProps } from '@xyflow/react'
import { IMAGE_SIZES, MODEL_STYLE_LABELS, modelStyle, type GeneratorNodeData, type GeneratorSettings } from '@shared/ipc'
import { Icon } from '../components/Icon'
import { nodeSize, useWorkspace, type GeneratorFlowNode } from '../store/workspace'
import { EditableTitle } from './EditableTitle'
import { NodeHandles } from './NodeHandles'
import { NodeMenu } from './NodeMenu'
import { CARD_ZOOM } from './TerminalNode'
import { useImage } from './useImage'

const STRIP_MAX = 12
// Altura máxima do prompt crescendo com o texto
const PROMPT_MAX = 180

const settingsOf = (d: GeneratorNodeData): GeneratorSettings => ({
  prompt: d.prompt,
  negative: d.negative,
  checkpoint: d.checkpoint,
  width: d.width,
  height: d.height,
  steps: d.steps,
  cfg: d.cfg,
  seed: d.seed
})

const fileName = (path: string): string => path.split(/[\\/]/).pop() ?? path

// Gerador de imagens: um prompt e uma receita (modelo, tamanho, passos) que vão para o ComfyUI.
// A pessoa gera pelo botão; agentes ligados geram com spacepart gerar e recebem o caminho.
export const GeneratorNode = memo(function GeneratorNode({ id, data, selected }: NodeProps<GeneratorFlowNode>): React.JSX.Element {
  const { renameNode, removeNodes, setGeneratorData, refreshComfy } = useWorkspace.getState()
  const job = useWorkspace((s) => s.generating[id])
  const comfy = useWorkspace((s) => s.comfy)
  const [shown, setShown] = useState(0)
  const [more, setMore] = useState(false)
  const [dismissed, setDismissed] = useState<typeof job>()
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const isCard = useStore((s) => s.transform[2] < CARD_ZOOM)
  const set = (patch: Partial<GeneratorNodeData>): void => setGeneratorData(id, patch)

  // O prompt cresce com o texto (até PROMPT_MAX), sem barra de rolagem para textos curtos
  useLayoutEffect(() => {
    const el = promptRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight + 2, PROMPT_MAX)}px`
  }, [data.prompt, isCard])

  // Trocar o tamanho da imagem ajusta a altura do nó, para a prévia ficar na proporção dela
  // (offsetWidth/offsetHeight não sofrem o zoom do canvas)
  const fitToSize = (width: number, height: number): void => {
    const box = previewRef.current
    const ws = useWorkspace.getState()
    const me = ws.nodes.find((n) => n.id === id)
    if (!box || !me) return
    const delta = Math.round((box.offsetWidth * height) / width - box.offsetHeight)
    ws.setNodeHeight(id, Math.max(420, Math.min(1600, nodeSize(me).height + delta)))
  }

  useEffect(() => {
    void refreshComfy()
  }, [refreshComfy])

  // Imagem nova: mostra ela
  useEffect(() => setShown(0), [data.images[0]]) // eslint-disable-line react-hooks/exhaustive-deps

  const busy = job?.state === 'queued' || job?.state === 'running'
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (job?.state !== 'running') return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [job?.state])
  const seconds = job?.startedAt ? Math.max(0, Math.round((now - job.startedAt) / 1000)) : 0

  const current = data.images[Math.min(shown, data.images.length - 1)]
  const preview = useImage(current, 1024)

  const generate = (): void => {
    if (!data.prompt.trim()) {
      promptRef.current?.focus()
      return
    }
    const { workspaceId } = useWorkspace.getState()
    void window.spacepart.generator.run({ workspaceId, nodeId: id, title: data.title, settings: settingsOf(data) })
  }

  // Imagem como nó de arquivo, ao lado do gerador
  const toCanvas = (path: string): void => {
    const ws = useWorkspace.getState()
    const me = ws.nodes.find((n) => n.id === id)
    if (!me) return
    ws.addFiles([path], { x: me.position.x + nodeSize(me).width + 60, y: me.position.y })
  }

  const sizeKey = `${data.width}x${data.height}`
  const sizes = IMAGE_SIZES.some((s) => `${s.width}x${s.height}` === sizeKey)
    ? IMAGE_SIZES
    : [...IMAGE_SIZES, { width: data.width, height: data.height, label: `${data.width} × ${data.height}` }]
  const checkpoints = comfy?.checkpoints ?? []
  const models = data.checkpoint && !checkpoints.includes(data.checkpoint) ? [data.checkpoint, ...checkpoints] : checkpoints
  const failure = job?.state === 'error' && job !== dismissed ? job.error : undefined

  return (
    <div className={`gen-node${selected ? ' is-selected' : ''}${busy ? ' is-busy' : ''}`}>
      <NodeResizer minWidth={320} minHeight={420} isVisible={selected} lineClassName="node-resize-line" handleClassName="node-resize-handle" />
      <NodeHandles />
      <header className="node-header node-drag">
        <Icon name="image" size={15} className="gen-node__icon" />
        <EditableTitle className="node-title" value={data.title} onChange={(t) => renameNode(id, t)} />
        <span className="node-spacer" />
        <button
          className={`gen-node__comfy nodrag${comfy ? (comfy.ok ? ' is-ok' : comfy.starting ? ' is-starting' : ' is-off') : ''}`}
          title={
            comfy?.ok
              ? `ComfyUI em ${comfy.url}${comfy.device ? ` · ${comfy.device}` : ''}${comfy.managed ? ' · ligado pelo SpacePart' : ''}`
              : comfy?.starting
                ? `Ligando o ComfyUI de ${comfy.install}`
                : (comfy?.error ?? 'Conferindo o ComfyUI…')
          }
          onClick={() => void refreshComfy(true)}
        >
          <span className="gen-node__dot" />
          {comfy ? (comfy.ok ? 'ComfyUI' : comfy.starting ? 'Ligando o ComfyUI…' : 'ComfyUI desligado') : 'Conferindo…'}
        </button>
        <NodeMenu
          items={[
            ...(current
              ? [
                  { label: 'Abrir a imagem', icon: 'expand' as const, onClick: () => window.spacepart.files.open(current) },
                  { label: 'Mostrar na pasta', icon: 'folder' as const, onClick: () => window.spacepart.files.reveal(current) },
                  { label: 'Pôr no canvas como arquivo', icon: 'file' as const, onClick: () => toCanvas(current) },
                  { label: 'Copiar o caminho', icon: 'copy' as const, onClick: () => window.spacepart.clipboard.writeText(current) },
                  {
                    label: 'Tirar da galeria (o arquivo fica)',
                    icon: 'minus' as const,
                    onClick: () => set({ images: data.images.filter((p) => p !== current) })
                  },
                  null
                ]
              : []),
            { label: 'Abrir a pasta das imagens', icon: 'folder', onClick: () => window.spacepart.generator.openFolder() },
            null,
            { label: 'Tirar do canvas', icon: 'close', danger: true, onClick: () => removeNodes([id]) }
          ]}
        />
      </header>

      <div ref={previewRef} className="gen-node__preview nodrag nowheel" onDoubleClick={() => current && window.spacepart.files.open(current)}>
        {preview && <div className="gen-backdrop" style={{ backgroundImage: `url(${preview})` }} />}
        {preview ? (
          <img className="gen-node__image" src={preview} alt={fileName(current!)} title={current} draggable={false} />
        ) : current ? (
          <div className="gen-node__empty">Carregando…</div>
        ) : comfy?.starting ? (
          <div className="gen-node__empty">
            <span className="gen-node__spinner" />
            <span>Ligando o ComfyUI… Pode levar até uns 2 minutos.</span>
          </div>
        ) : comfy && !comfy.ok ? (
          <div className="gen-node__empty gen-node__empty--help">
            <strong>O ComfyUI não respondeu</strong>
            <span>
              {comfy.error?.includes('fechou sozinho')
                ? comfy.error
                : comfy.install
                  ? `O ComfyUI está em ${comfy.install}, mas não ligou sozinho (veja nas Configurações se “Ligar o ComfyUI sozinho” está marcado).`
                  : `Não achei o ComfyUI neste computador. Nas Configurações → Imagens, escolha a pasta do ComfyUI portátil (a que tem python_embeded) ou o endereço de um ComfyUI já aberto (${comfy.url}).`}{' '}
              Depois clique em “ComfyUI desligado”, no topo deste nó, para conferir de novo.
            </span>
            {!comfy.install && (
              <button className="button button--primary" onClick={() => useWorkspace.getState().openImageSetup()}>
                Instalar a geração de imagens
              </button>
            )}
          </div>
        ) : (
          <div className="gen-node__empty">
            <Icon name="image" size={34} />
            <span>Escreva o que a imagem deve mostrar e clique em Gerar. Agentes ligados a este nó também podem gerar.</span>
          </div>
        )}
        {busy && (
          <div className="gen-node__progress">
            <span className="gen-node__spinner" />
            <span>
              {job.state === 'running' ? `Gerando… ${seconds}s` : 'Na fila…'}
              {job.pending > 1 ? ` · mais ${job.pending - 1} na fila` : ''}
              {job.by ? ` · pedido de ${job.by}` : ''}
            </span>
            <button className="button gen-node__cancel" onClick={() => window.spacepart.generator.cancel(id)}>
              Cancelar
            </button>
          </div>
        )}
        {failure && (
          <div className="gen-node__error" role="alert">
            <span>{failure}</span>
            <button className="icon-button" title="Fechar" onClick={() => setDismissed(job)}>
              <Icon name="close" size={13} />
            </button>
          </div>
        )}
      </div>

      {data.images.length > 1 && (
        <div className="gen-node__strip nodrag nowheel">
          {data.images.slice(0, STRIP_MAX).map((path, i) => (
            <Thumb key={path} path={path} active={path === current} onClick={() => setShown(i)} />
          ))}
          {data.images.length > STRIP_MAX && (
            <button className="gen-node__more-images" title="Ver todas na pasta" onClick={() => window.spacepart.generator.openFolder()}>
              +{data.images.length - STRIP_MAX}
            </button>
          )}
        </div>
      )}

      <div className="gen-node__form nodrag">
        <textarea
          ref={promptRef}
          className="gen-node__prompt nowheel"
          value={data.prompt}
          placeholder="O que a imagem deve mostrar? Em inglês funciona melhor. Ctrl+Enter gera."
          spellCheck={false}
          onChange={(e) => set({ prompt: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.ctrlKey) {
              e.preventDefault()
              generate()
            }
          }}
        />
        <div className="gen-node__row">
          <select
            className="input gen-node__select"
            title="Modelo (checkpoint) do ComfyUI"
            value={data.checkpoint}
            onChange={(e) => set({ checkpoint: e.target.value })}
          >
            <option value="">{checkpoints[0] ? `Padrão (${checkpoints[0]})` : 'Primeiro modelo do ComfyUI'}</option>
            {models.map((m) => (
              <option key={m} value={m}>
                {m.replace(/\.(safetensors|ckpt)$/i, '')} · {MODEL_STYLE_LABELS[modelStyle(m)]}
              </option>
            ))}
          </select>
          <select
            className="input gen-node__select gen-node__select--size"
            title="Tamanho da imagem"
            value={sizeKey}
            onChange={(e) => {
              const [width, height] = e.target.value.split('x').map(Number)
              set({ width, height })
              fitToSize(width, height)
            }}
          >
            {sizes.map((s) => (
              <option key={`${s.width}x${s.height}`} value={`${s.width}x${s.height}`}>
                {s.label}
              </option>
            ))}
          </select>
          <button
            className={`icon-button${more ? ' is-open' : ''}`}
            title="Mais ajustes: o que evitar, passos, CFG e seed"
            aria-label="Mais ajustes"
            onClick={() => setMore((m) => !m)}
          >
            <Icon name="settings" size={15} />
          </button>
        </div>
        {more && (
          <div className="gen-node__more">
            <label className="gen-node__field gen-node__field--wide">
              <span>O que evitar</span>
              <textarea className="input nowheel" rows={2} value={data.negative} spellCheck={false} onChange={(e) => set({ negative: e.target.value })} />
            </label>
            <label className="gen-node__field" title="Mais passos: mais detalhe e mais tempo. 20 a 30 costuma bastar.">
              <span>Passos</span>
              <input
                className="input"
                type="number"
                min={1}
                max={100}
                value={data.steps}
                onChange={(e) => set({ steps: Math.min(100, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
              />
            </label>
            <label className="gen-node__field" title="O quanto a imagem segue o prompt. 5 a 8 costuma ficar bom.">
              <span>CFG</span>
              <input
                className="input"
                type="number"
                min={1}
                max={30}
                step={0.5}
                value={data.cfg}
                onChange={(e) => set({ cfg: Math.min(30, Math.max(1, Number(e.target.value) || 1)) })}
              />
            </label>
            <label className="gen-node__field" title="Vazio: cada imagem sai diferente. Com um número, dá para repetir a mesma imagem.">
              <span>Seed</span>
              <input
                className="input"
                inputMode="numeric"
                placeholder="aleatória"
                value={data.seed >= 0 ? String(data.seed) : ''}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 15)
                  set({ seed: digits ? Number(digits) : -1 })
                }}
              />
            </label>
          </div>
        )}
        <button className="button button--primary gen-node__go" disabled={!data.prompt.trim()} onClick={generate}>
          <Icon name="sparkles" size={15} />
          {busy ? 'Gerar mais uma' : 'Gerar'}
        </button>
      </div>
      {isCard && (
        <GeneratorCard
          title={data.title}
          preview={preview}
          state={
            busy
              ? 'busy'
              : comfy?.starting
                ? 'starting'
                : comfy && !comfy.ok
                  ? 'off'
                  : job?.state === 'error'
                    ? 'error'
                    : 'idle'
          }
          label={
            busy
              ? `${job.state === 'running' ? `Gerando… ${seconds}s` : 'Na fila…'}${job.pending > 1 ? ` · +${job.pending - 1}` : ''}${job.by ? ` · ${job.by}` : ''}`
              : comfy?.starting
                ? 'Ligando o ComfyUI…'
                : comfy && !comfy.ok
                  ? 'ComfyUI desligado'
                  : job?.state === 'error'
                    ? 'Não conseguiu gerar'
                    : data.images.length === 1
                      ? '1 imagem'
                      : `${data.images.length} imagens`
          }
        />
      )}
    </div>
  )
})

// Com o canvas afastado: a imagem ocupando o nó e uma barra com o nome e o estado em letra
// legível (o formulário some). Arrasta pelo cartão todo.
function GeneratorCard({
  title,
  preview,
  state,
  label
}: {
  title: string
  preview: string | null
  state: 'busy' | 'starting' | 'off' | 'error' | 'idle'
  label: string
}): React.JSX.Element {
  return (
    <div className={`gen-card gen-card--${state} node-drag`}>
      <div className="gen-card__image">
        {preview ? (
          <>
            <div className="gen-backdrop" style={{ backgroundImage: `url(${preview})` }} />
            <img src={preview} alt="" draggable={false} />
          </>
        ) : (
          <span className="gen-card__empty">
            <Icon name="image" size={40} />
          </span>
        )}
      </div>
      <div className="gen-card__bar">
        <Icon name="image" size={16} />
        <span className="gen-card__title">{title}</span>
        <span className="gen-card__state">
          {state === 'busy' && <span className="gen-node__spinner" />}
          {label}
        </span>
      </div>
    </div>
  )
}

function Thumb({ path, active, onClick }: { path: string; active: boolean; onClick(): void }): React.JSX.Element {
  const src = useImage(path, 160)
  return (
    <button className={`gen-node__thumb${active ? ' is-active' : ''}`} title={fileName(path)} onClick={onClick}>
      {src ? <img src={src} alt="" draggable={false} /> : <span />}
    </button>
  )
}
