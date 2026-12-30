import { useEffect, useRef, useState } from 'react'
import { IMAGE_SIZES, MODEL_STYLE_LABELS, modelStyle, type GeneratorNodeData } from '@shared/ipc'
import { useT } from '../i18n'
import { useWorkspace, type GeneratorFlowNode } from '../store/workspace'
import { Access } from './Access'
import { insertLine, openTab, useShell } from './state'
import { share } from './teams'
import { Btn, Empty, Pages } from './ui'
import { useImage } from './useImage'

const STRIP = 24

export function newGenerator(prompt = ''): void {
  const store = useWorkspace.getState()
  const first = store.nodes.find((node) => node.type === 'generator')
  const id = prompt && first ? first.id : store.addGenerator()
  if (id !== first?.id) share(id)
  if (prompt) store.setGeneratorData(id, { prompt })
  useShell.setState({ generator: id })
  openTab('images')
}

export function ImagesView(): React.JSX.Element {
  const { t } = useT()
  const nodes = useWorkspace((s) => s.nodes)
  const chosen = useShell((s) => s.generator)
  const list = nodes.filter((node): node is GeneratorFlowNode => node.type === 'generator')
  const current = list.find((one) => one.id === chosen) ?? list[0]
  if (!current) return <Empty text={t('con.images.empty')} action={t('con.images.first')} run={() => newGenerator()} />
  return (
    <div className="cp-page">
      <Pages list={list.map((one) => [one.id, one.data.title])} value={current.id} onPick={(id) => useShell.setState({ generator: id })} />
      <Generator key={current.id} id={current.id} data={current.data} />
    </div>
  )
}

function Generator({ id, data }: { id: string; data: GeneratorNodeData }): React.JSX.Element {
  const { t } = useT()
  const { setGeneratorData, refreshComfy, removeNodes } = useWorkspace.getState()
  const job = useWorkspace((s) => s.generating[id])
  const comfy = useWorkspace((s) => s.comfy)
  const [shown, setShown] = useState(0)
  const [now, setNow] = useState(Date.now)
  const field = useRef<HTMLTextAreaElement>(null)
  const set = (patch: Partial<GeneratorNodeData>): void => setGeneratorData(id, patch)
  const busy = job?.state === 'queued' || job?.state === 'running'
  useEffect(() => void refreshComfy(), [refreshComfy])
  useEffect(() => setShown(0), [data.images[0]])
  useEffect(() => {
    if (job?.state !== 'running') return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [job?.state])

  const current = data.images[Math.min(shown, data.images.length - 1)]
  const preview = useImage(current, 1024)
  const generate = (): void => {
    if (!data.prompt.trim()) return field.current?.focus()
    const { title, prompt, negative, checkpoint, width, height, steps, cfg, seed } = data
    void window.spacepart.generator.run({ workspaceId: useWorkspace.getState().workspaceId, nodeId: id, title, settings: { prompt, negative, checkpoint, width, height, steps, cfg, seed } })
  }
  const size = `${data.width}x${data.height}`
  const sizes = IMAGE_SIZES.some((one) => `${one.width}x${one.height}` === size) ? IMAGE_SIZES : [...IMAGE_SIZES, { width: data.width, height: data.height, label: `${data.width} × ${data.height}` }]
  const known = comfy?.checkpoints ?? []
  const models = data.checkpoint && !known.includes(data.checkpoint) ? [data.checkpoint, ...known] : known
  const number = (key: 'steps' | 'cfg', label: string, hint: string, min: number, max: number, step: number): React.JSX.Element => (
    <label className="cp-field" title={hint}><span className="cp-dim">{label}</span>
      <input type="number" min={min} max={max} step={step} value={data[key]} onChange={(e) => set({ [key]: Math.min(max, Math.max(min, Number(e.target.value) || min)) })} /></label>
  )
  const status = !comfy ? t('view.gen.checking') : comfy.ok ? t('con.images.ready') : comfy.starting ? t('view.gen.starting') : t('view.gen.off')

  return (
    <>
      <div className="cp-page__top">
        <p className="cp-dim">{t('con.images.hint')} <span className={comfy?.ok ? 'cp-ok' : comfy && !comfy.starting ? 'cp-warn' : ''}>{status}</span></p>
        <div className="cp-btns">
          <Btn onClick={() => void refreshComfy(true)}>{t('con.images.check')}</Btn>
          <Btn onClick={() => window.spacepart.generator.openFolder()}>{t('con.home.showFolder')}</Btn>
          <Btn onClick={() => newGenerator()}>{t('con.images.new')}</Btn>
          <Btn onClick={() => removeNodes([id])}>{t('con.remove')}</Btn>
        </div>
      </div>
      <Access id={id} />
      {comfy && !comfy.ok && !comfy.starting && (
        <div className="cp-call cp-call--dim">
          <div className="cp-call__title">{t('view.gen.noAnswer')}</div>
          <p className="cp-dim">{comfy.crashed ? comfy.error : comfy.install ? t('view.gen.notAutoStarted', { path: comfy.install }) : t('view.gen.notFound', { url: comfy.url })}</p>
          <div className="cp-btns cp-btns--end">{!comfy.install && <Btn strong onClick={() => useWorkspace.getState().openImageSetup()}>{t('view.gen.install')}</Btn>}</div>
        </div>
      )}
      <div className="cp-images">
        <div className="cp-images__form">
          <label className="cp-field"><span className="cp-dim">{t('con.images.prompt')}</span>
            <textarea ref={field} rows={4} value={data.prompt} placeholder={t('view.gen.promptPlaceholder')} spellCheck={false} onChange={(e) => set({ prompt: e.target.value })}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || !e.ctrlKey) return
                e.preventDefault()
                generate()
              }} /></label>
          <label className="cp-field"><span className="cp-dim">{t('con.images.model')}</span>
            <select value={data.checkpoint} onChange={(e) => set({ checkpoint: e.target.value })}>
              <option value="">{known[0] ? t('view.gen.defaultModel', { name: known[0] }) : t('view.gen.firstModel')}</option>
              {models.map((model) => <option key={model} value={model}>{model.replace(/\.(safetensors|ckpt)$/i, '')} · {MODEL_STYLE_LABELS[modelStyle(model)]}</option>)}
            </select></label>
          <label className="cp-field"><span className="cp-dim">{t('view.gen.sizeTitle')}</span>
            <select value={size} onChange={(e) => {
              const [width, height] = e.target.value.split('x').map(Number)
              set({ width, height })
            }}>{sizes.map((one) => <option key={`${one.width}x${one.height}`} value={`${one.width}x${one.height}`}>{one.label}</option>)}</select></label>
          <details className="cp-did">
            <summary>{t('view.gen.more')}</summary>
            <label className="cp-field"><span className="cp-dim">{t('view.gen.negative')}</span><textarea rows={2} value={data.negative} spellCheck={false} onChange={(e) => set({ negative: e.target.value })} /></label>
            {number('steps', t('view.gen.steps'), t('view.gen.stepsHint'), 1, 100, 1)}
            {number('cfg', 'CFG', t('view.gen.cfgHint'), 1, 30, 0.5)}
            <label className="cp-field" title={t('view.gen.seedHint')}><span className="cp-dim">{t('view.gen.seed')}</span>
              <input inputMode="numeric" placeholder={t('view.gen.seedPlaceholder')} value={data.seed >= 0 ? String(data.seed) : ''} onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 15)
                set({ seed: digits ? Number(digits) : -1 })
              }} /></label>
          </details>
          <div className="cp-btns cp-gap">
            <Btn strong disabled={!data.prompt.trim()} onClick={generate}>{t(busy ? 'view.gen.generateAnother' : 'view.gen.generate')}</Btn>
            {busy && <Btn onClick={() => window.spacepart.generator.cancel(id)}>{t('common.cancel')}</Btn>}
          </div>
          {busy && <p role="status"><span className="cp-spin">●</span> {job.state === 'running' ? t('view.gen.generating', { s: Math.max(0, Math.round((now - (job.startedAt ?? now)) / 1000)) }) : t('view.gen.queued')}{job.pending > 1 && t('view.gen.moreQueued', { n: job.pending - 1 })}{job.by && t('view.gen.requestedBy', { name: job.by })}</p>}
          {job?.state === 'error' && <p className="cp-error" role="alert">{job.error}</p>}
        </div>
        <div className="cp-images__show">
          {preview ? <img src={preview} alt={data.prompt} title={current} draggable={false} onDoubleClick={() => window.spacepart.files.open(current!)} /> : <p className="cp-dim">{current ? t('common.loading') : t('con.images.none')}</p>}
          {current && (
            <div className="cp-btns">
              <Btn onClick={() => window.spacepart.files.open(current)}>{t('con.files.open')}</Btn>
              <Btn onClick={() => window.spacepart.files.reveal(current)}>{t('con.files.reveal')}</Btn>
              <Btn onClick={() => insertLine(t('agenttext.composer.image', { path: current }))}>{t('con.files.cite')}</Btn>
              <Btn onClick={() => set({ images: data.images.filter((path) => path !== current) })}>{t('con.images.hide')}</Btn>
            </div>
          )}
          {data.images.length > 1 && <div className="cp-strip">{data.images.slice(0, STRIP).map((path, i) => <Thumb key={path} path={path} active={path === current} onClick={() => setShown(i)} />)}</div>}
        </div>
      </div>
    </>
  )
}

function Thumb({ path, active, onClick }: { path: string; active: boolean; onClick(): void }): React.JSX.Element {
  const src = useImage(path, 160)
  const name = path.split(/[\\/]/).pop()
  return <button type="button" className="cp-thumb" aria-pressed={active} aria-label={name} title={name} onClick={onClick}>{src && <img src={src} alt="" draggable={false} />}</button>
}
