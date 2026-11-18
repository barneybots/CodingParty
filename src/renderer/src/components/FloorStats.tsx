import { useEffect, useState } from 'react'
import type { FloorRepoStatus, FloorStatusMap, FloorTest } from '@shared/ipc'
import { startCrossReview } from '../store/persistence'
import { showAlert } from '../dialogs/ConfirmDialog'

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
const TEST_LABEL: Record<FloorTest['state'], string> = {
  untrusted: 'Teste esperando sua aprovação',
  idle: 'Teste ainda não rodou (roda quando um agente termina o turno)',
  running: 'Teste rodando',
  pass: 'Teste passou',
  fail: 'Teste falhou'
}

export function FloorStats({ repos, current }: { repos?: FloorRepoStatus[]; current: boolean }): React.JSX.Element | null {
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
      <span className="floor-stats__chip" title={files.length ? files.slice(0, 25).join('\n') + (files.length > 25 ? `\n… e mais ${files.length - 25}` : '') : 'Nada mudou ainda'}>
        {files.length} arq. <span className="floor-stats__add">+{added}</span> <span className="floor-stats__del">−{removed}</span>
      </span>
      {conflicts.length > 0 && (
        <span
          className="floor-stats__chip floor-stats__chip--warn"
          title={conflicts.map((c) => `${c.name} também mexe em: ${c.files.slice(0, 8).join(', ')}${c.files.length > 8 ? '…' : ''}`).join('\n')}
        >
          ⚠ {conflicts.map((c) => c.name.split(' · ').pop()).join(', ')}
        </span>
      )}
      {tests.map((t) => (
        <button
          key={t.repo}
          className={`floor-stats__chip floor-stats__test is-${t.test.state}`}
          title={`${TEST_LABEL[t.test.state]}: ${t.test.command}`}
          onClick={() => setTest(t)}
        >
          {TEST_MARK[t.test.state]} teste
        </button>
      ))}
      {current && (
        <button
          className="floor-stats__chip floor-stats__review"
          disabled={reviewing}
          title="Revisão cruzada: um agente de outro tipo revisa o que este andar mudou, sem alterar nada"
          onClick={async () => {
            setReviewing(true)
            const id = await startCrossReview(repos)
            setReviewing(false)
            if (!id) void showAlert('Não deu para começar a revisão', 'Falta um agente instalado ou o commit base deste andar.')
          }}
        >
          Revisar
        </button>
      )}
      {test && <FloorTestDialog repo={test.repo} test={repos.find((r) => r.repo === test.repo)?.test ?? test.test} close={() => setTest(null)} />}
    </span>
  )
}

function FloorTestDialog({ repo, test, close }: { repo: string; test: FloorTest; close(): void }): React.JSX.Element {
  const [trusted, setTrusted] = useState(false)
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog setup-run" tabIndex={-1} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">Teste do andar</h2>
        <code className="setup-run__command">{test.command}</code>
        <p className="field__hint">
          {repo} · {TEST_LABEL[test.state]}
          {test.at ? ` · ${new Date(test.at).toLocaleTimeString('pt-BR')}` : ''}
        </p>
        {test.state === 'untrusted' && !trusted ? (
          <p className="dialog__notice">
            Este comando veio do .codingparty.json do repositório. Depois de aprovado, ele roda no andar sempre que um agente termina
            o turno (até 30 min). Aprove só se você confia nele; se o comando mudar, ele pede aprovação de novo.
          </p>
        ) : (
          <pre className="setup-run__log">{test.output || (trusted ? 'Aprovado. Roda quando um agente do andar terminar o turno.' : 'Ainda sem saída.')}</pre>
        )}
        <div className="dialog__actions">
          {test.state === 'untrusted' && !trusted && (
            <button
              className="button button--left button--primary"
              onClick={async () => {
                if (await window.spacepart.floor.trust(repo, test.command)) setTrusted(true)
                else void showAlert('O comando mudou', 'O .codingparty.json tem um comando diferente agora. Feche e abra de novo para ver o atual.')
              }}
            >
              Aprovar este comando
            </button>
          )}
          <button className="button" onClick={close}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}
