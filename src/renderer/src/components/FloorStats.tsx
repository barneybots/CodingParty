import { useEffect, useState } from 'react'
import type { FloorRepoStatus, FloorStatusMap, FloorTest } from '@shared/ipc'
import { startCrossReview } from '../store/persistence'
import { showAlert } from '../dialogs/ConfirmDialog'
import type { Key } from '@shared/i18n'
import { useT } from '../i18n'

// Números de um andar na barra lateral: o que mudou desde que ele nasceu, os arquivos que outro
// andar também mexe (conflito à vista antes de aterrissar), o teste do projeto e a revisão cruzada.

const POLL_MS = 10000

// Lê o estado de todos os andares de tempos em tempos (só quando existe algum)
export function useFloorStatus(hasFloors: boolean): FloorStatusMap {
  const [status, setStatus] = useState<FloorStatusMap>({})
  useEffect(() => {
    if (!hasFloors) return
    let alive = true
    const read = (): void => {
      void window.spacepart.floor.status().then(
        (s) => alive && setStatus(s),
        () => undefined
      )
    }
    read()
    const timer = setInterval(read, POLL_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [hasFloors])
  return status
}

const TEST_MARK: Record<FloorTest['state'], string> = { untrusted: '?', idle: '·', running: '⠋', pass: '✓', fail: '✗' }
// Chaves de tradução do estado do teste (resolvidas com t na hora de mostrar)
const TEST_LABEL: Record<FloorTest['state'], Key> = {
  untrusted: 'home.floorStats.test.untrusted',
  idle: 'home.floorStats.test.idle',
  running: 'home.floorStats.test.running',
  pass: 'home.floorStats.test.pass',
  fail: 'home.floorStats.test.fail'
}

export function FloorStats({ repos, current }: { repos?: FloorRepoStatus[]; current: boolean }): React.JSX.Element | null {
  const { t } = useT()
  const [test, setTest] = useState<{ repo: string; test: FloorTest } | null>(null)
  const [reviewing, setReviewing] = useState(false)
  if (!repos?.length) return null
  const files = repos.flatMap((r) => r.files)
  const added = repos.reduce((n, r) => n + r.added, 0)
  const removed = repos.reduce((n, r) => n + r.removed, 0)
  const conflicts = repos.flatMap((r) => r.conflictsWith)
  const tests = repos.flatMap((r) => (r.test ? [{ repo: r.repo, test: r.test }] : []))

  return (
    <span className="floor-stats" onClick={(e) => e.stopPropagation()}>
      <span className="floor-stats__chip" title={files.length ? files.slice(0, 25).join('\n') + (files.length > 25 ? '\n' + t('home.floorStats.more', { n: files.length - 25 }) : '') : t('home.floorStats.nothingChanged')}>
        {t('home.floorStats.files', { n: files.length })} <span className="floor-stats__add">+{added}</span> <span className="floor-stats__del">−{removed}</span>
      </span>
      {conflicts.length > 0 && (
        <span
          className="floor-stats__chip floor-stats__chip--warn"
          title={conflicts.map((c) => t('home.floorStats.alsoTouches', { name: c.name, files: c.files.slice(0, 8).join(', ') + (c.files.length > 8 ? '…' : '') })).join('\n')}
        >
          ⚠ {conflicts.map((c) => c.name.split(' · ').pop()).join(', ')}
        </span>
      )}
      {tests.map((entry) => (
        <button
          key={entry.repo}
          className={`floor-stats__chip floor-stats__test is-${entry.test.state}`}
          title={`${t(TEST_LABEL[entry.test.state])}: ${entry.test.command}`}
          onClick={() => setTest(entry)}
        >
          {TEST_MARK[entry.test.state]} {t('home.floorStats.testChip')}
        </button>
      ))}
      {current && (
        <button
          className="floor-stats__chip floor-stats__review"
          disabled={reviewing}
          title={t('home.floorStats.reviewTitle')}
          onClick={async () => {
            setReviewing(true)
            const id = await startCrossReview(repos)
            setReviewing(false)
            if (!id) void showAlert(t('home.floorStats.reviewFailed'), t('home.floorStats.reviewFailedDetail'))
          }}
        >
          {t('home.floorStats.review')}
        </button>
      )}
      {test && <FloorTestDialog repo={test.repo} test={repos.find((r) => r.repo === test.repo)?.test ?? test.test} close={() => setTest(null)} />}
    </span>
  )
}

function FloorTestDialog({ repo, test, close }: { repo: string; test: FloorTest; close(): void }): React.JSX.Element {
  const { t, locale } = useT()
  const [trusted, setTrusted] = useState(false)
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog setup-run" tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{t('home.floorStats.testTitle')}</h2>
        <code className="setup-run__command">{test.command}</code>
        <p className="field__hint">
          {repo} · {t(TEST_LABEL[test.state])}
          {test.at ? ` · ${new Date(test.at).toLocaleTimeString(locale)}` : ''}
        </p>
        {test.state === 'untrusted' && !trusted ? (
          <p className="dialog__notice">
            {t('home.floorStats.untrustedNotice')}
          </p>
        ) : (
          <pre className="setup-run__log">{test.output || (trusted ? t('home.floorStats.approved') : t('home.floorStats.noOutput'))}</pre>
        )}
        <div className="dialog__actions">
          {test.state === 'untrusted' && !trusted && (
            <button
              className="button button--left button--primary"
              onClick={async () => {
                if (await window.spacepart.floor.trust(repo, test.command)) setTrusted(true)
                else void showAlert(t('home.floorStats.commandChanged'), t('home.floorStats.commandChangedDetail'))
              }}
            >
              {t('home.floorStats.approve')}
            </button>
          )}
          <button className="button" onClick={close}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  )
}
