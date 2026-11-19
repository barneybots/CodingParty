import { useEffect, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import type { BrainNote } from '@shared/ipc'
import { Icon } from '../components/Icon'
import { useWorkspace, type AppNode } from '../store/workspace'
import { viewportCenter } from './actions'
import { PanelTabs } from './PanelTabs'
import { localeOf, t as globalT } from '@shared/i18n'
import { useT, type Translator } from '../i18n'

const REFRESH_MS = 10_000

// Sem tradutor, usa o idioma atual (componentes devem passar o do useT, para redesenhar na troca)
export function ago(at: number, tr: Pick<Translator, 't' | 'locale'> = { t: globalT, locale: localeOf() }): string {
  const min = Math.floor((Date.now() - at) / 60_000)
  if (min < 1) return tr.t('panels.agoNow')
  if (min < 60) return tr.t('panels.agoMin', { n: min })
  const h = Math.floor(min / 60)
  if (h < 24) return tr.t('panels.agoHours', { n: h })
  return new Date(at).toLocaleDateString(tr.locale)
}

const isToday = (at: number): boolean => new Date(at).toDateString() === new Date().toDateString()

// Notas do segundo cérebro (pasta das Configurações): as de hoje (o que os agentes acabaram de
// registrar) e as mais recentes. Dá para ler aqui, abrir no Obsidian ou pôr uma cópia no canvas.
export function BrainPanel(): React.JSX.Element | null {
  const tr = useT()
  const { t } = tr
  const open = useWorkspace((s) => s.sidePanel === 'brain')
  const folder = useWorkspace((s) => s.prefs.secondBrainPath)
  const rf = useReactFlow<AppNode>()
  const [notes, setNotes] = useState<BrainNote[]>([])
  const [openPath, setOpenPath] = useState<string | null>(null)
  const [preview, setPreview] = useState('')

  useEffect(() => {
    if (!open || !folder) return
    let alive = true
    const load = (): void => {
      window.spacepart.brain.recent().then((list) => alive && setNotes(list))
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [open, folder])

  useEffect(() => {
    if (!openPath) return
    let alive = true
    window.spacepart.brain.read(openPath).then((text) => alive && setPreview(text))
    return () => {
      alive = false
    }
  }, [openPath, notes])

  if (!open) return null

  const toCanvas = async (note: BrainNote): Promise<void> => {
    const text = await window.spacepart.brain.read(note.path)
    const ws = useWorkspace.getState()
    const id = ws.addNote(viewportCenter(rf))
    ws.renameNode(id, note.name)
    ws.setNoteText(id, text)
  }

  const today = notes.filter((n) => isToday(n.modified))
  const older = notes.filter((n) => !isToday(n.modified))
  const item = (n: BrainNote): React.JSX.Element => (
    <div key={n.path} className={`brain-note${openPath === n.path ? ' is-open' : ''}`}>
      <button className="brain-note__head" onClick={() => setOpenPath((p) => (p === n.path ? null : n.path))}>
        <span className="brain-note__name">{n.name}</span>
        <span className="brain-note__meta">
          {n.path.includes('\\') || n.path.includes('/') ? `${n.path.replace(/[\\/][^\\/]*$/, '')} · ` : ''}
          {ago(n.modified, tr)}
        </span>
      </button>
      {openPath === n.path && (
        <div className="brain-note__body">
          <pre className="brain-note__preview">{preview || t('panels.emptyNote')}</pre>
          <div className="brain-note__actions">
            <button className="button" onClick={() => window.spacepart.brain.openInObsidian(n.path)}>
              {t('panels.openInObsidian')}
            </button>
            <button className="button" title={t('panels.toCanvasHint')} onClick={() => toCanvas(n)}>
              {t('panels.toCanvas')}
            </button>
          </div>
        </div>
      )}
    </div>
  )

  return (
    <aside className="activity brain-panel">
      <PanelTabs />
      <header className="activity__header">
        <Icon name="brain" />
        <span className="activity__title">{t('panels.secondBrain')}</span>
        <span className="activity__count">{notes.length ? t('panels.todayCount', { n: today.length }) : ''}</span>
      </header>
      <div className="activity__list">
        {!folder ? (
          <div className="activity__empty">
            <p>{t('panels.brainNoFolder')}</p>
            <button className="button" onClick={() => useWorkspace.getState().setSettingsOpen(true)}>
              {t('panels.openSettings')}
            </button>
          </div>
        ) : notes.length === 0 ? (
          <p className="activity__empty">{t('panels.brainNoNotes')}</p>
        ) : (
          <>
            <h3 className="team-panel__heading">{t('panels.today')}</h3>
            {today.length ? today.map(item) : <p className="brain-panel__none">{t('panels.brainNothingToday')}</p>}
            <h3 className="team-panel__heading">{t('panels.recent')}</h3>
            {older.map(item)}
          </>
        )}
      </div>
    </aside>
  )
}
