import { useEffect, useState } from 'react'
import { AGENT_LABELS, AI_AGENTS, type AgentKind } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { createFloor, startRace } from '../store/persistence'

const RACE_KINDS: AgentKind[] = AI_AGENTS

export function FloorDialog(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.floorDialogOpen)
  return open ? <FloorForm /> : null
}

// Cria um andar: cópia do workspace em que cada repositório git dos terminais ganha uma
// worktree numa branch nova. Bom para testar algo arriscado sem mexer no trabalho atual.
function FloorForm(): React.JSX.Element {
  const { name, nodes, setFloorDialogOpen } = useWorkspace.getState()
  const [floorName, setFloorName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [mode, setMode] = useState<'floor' | 'race'>('floor')
  const close = (): void => setFloorDialogOpen(false)
  const folders = [
    ...new Set(nodes.flatMap((n) => (n.type === 'terminal' && n.data.cwd && !n.data.host ? [n.data.cwd] : [])))
  ]

  const create = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!floorName.trim()) return
    setBusy(true)
    setError(null)
    try {
      const result = await createFloor(floorName)
      const copied = result.copied?.length ? ` Copiados do projeto (o git ignora): ${result.copied.join(', ')}.` : ''
      if (result.unchanged.length) {
        setNotice(`Andar criado. Estas pastas não são repositórios git e foram usadas como estão: ${result.unchanged.join(', ')}.${copied}`)
      } else if (copied) {
        setNotice(`Andar criado.${copied}`)
      } else {
        close()
      }
    } catch (err) {
      // O main devolve a mensagem dentro de "Error invoking remote method ...: Error: <mensagem>"
      setError(String(err).replace(/^.*Error: /, ''))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="dialog" onSubmit={create} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h2 className="dialog__title">{mode === 'race' ? 'Corrida' : 'Novo andar'}</h2>
        <div className="segmented" role="tablist">
          <button type="button" className={`segmented__option${mode === 'floor' ? ' is-active' : ''}`} onClick={() => setMode('floor')}>
            Andar
          </button>
          <button type="button" className={`segmented__option${mode === 'race' ? ' is-active' : ''}`} onClick={() => setMode('race')}>
            Corrida
          </button>
        </div>
        {mode === 'race' ? (
          <RaceForm folders={folders} close={close} />
        ) : (
          <>
        <p className="dialog__subtitle">
          Uma cópia de <strong>{name}</strong> onde cada repositório git dos terminais ganha uma git worktree numa
          branch nova. Os agentes do andar trabalham nela sem mexer no código do workspace original.
        </p>

        <label className="field">
          <span className="field__label">Nome do andar</span>
          <input
            className="input"
            value={floorName}
            autoFocus
            placeholder="ex.: nova autenticação"
            onChange={(e) => setFloorName(e.target.value)}
          />
          <span className="field__hint">Vira o nome da branch (spacepart/…) e da pasta da worktree.</span>
        </label>

        <div className="field">
          <span className="field__label">Pastas dos terminais</span>
          {folders.length ? (
            <ul className="floor-folders">
              {folders.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          ) : (
            <span className="field__hint">Nenhum terminal local com pasta definida.</span>
          )}
          <span className="field__hint">A worktree parte do último commit: mudanças não commitadas não vão para o andar.</span>
        </div>

        {error && <p className="dialog__error">{error}</p>}
        {notice && <p className="dialog__notice">{notice}</p>}

        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            {notice ? 'Fechar' : 'Cancelar'}
          </button>
          {!notice && (
            <button type="submit" className="button button--primary" disabled={busy || !floorName.trim() || !folders.length}>
              {busy ? 'Criando…' : 'Criar andar'}
            </button>
          )}
        </div>
          </>
        )}
      </form>
    </div>
  )
}

// Corrida: a mesma tarefa para 2 a 4 agentes, cada um num andar só dele, já trabalhando. Depois,
// compare os andares na barra lateral (o que mudou e o teste) e aterrisse o melhor: os outros saem.
function RaceForm({ folders, close }: { folders: string[]; close(): void }): React.JSX.Element {
  const [task, setTask] = useState('')
  const [cwd, setCwd] = useState(folders[0] ?? '')
  const [kinds, setKinds] = useState<AgentKind[]>([])
  const [installed, setInstalled] = useState<AgentKind[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void window.spacepart.app.setupCheck().then((check) => {
      const list = RACE_KINDS.filter((k) => check.installed[k as keyof typeof check.installed])
      setInstalled(list)
      setKinds(list.slice(0, 2))
    })
  }, [])
  const toggle = (k: AgentKind): void =>
    setKinds((list) => (list.includes(k) ? list.filter((x) => x !== k) : list.length >= 4 ? list : [...list, k]))
  const start = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await startRace({ task: task.trim(), kinds, cwd })
      close()
    } catch (err) {
      setError(String(err).replace(/^.*Error: /, ''))
      setBusy(false)
    }
  }
  return (
    <>
      <p className="dialog__subtitle">
        A mesma tarefa para 2 a 4 agentes, cada um num andar só dele (worktree e branch próprias), já trabalhando. Compare na
        barra lateral o que cada um mudou e o teste, e aterrisse o melhor: os outros andares da corrida saem.
      </p>
      <label className="field">
        <span className="field__label">Tarefa</span>
        <textarea className="input" rows={4} value={task} autoFocus placeholder="ex.: corrija o redirect do login" onChange={(e) => setTask(e.target.value)} />
      </label>
      <div className="field">
        <span className="field__label">Agentes</span>
        <div className="input-row">
          {installed.map((k) => (
            <label key={k} className="check">
              <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggle(k)} />
              <span>{AGENT_LABELS[k]}</span>
            </label>
          ))}
        </div>
        {installed.length < 2 && <span className="field__hint">Precisa de pelo menos dois agentes instalados.</span>}
      </div>
      <label className="field">
        <span className="field__label">Repositório</span>
        <select className="input" value={cwd} onChange={(e) => setCwd(e.target.value)}>
          {folders.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <span className="field__hint">A pasta precisa estar num repositório git. A worktree parte do último commit.</span>
      </label>
      {error && <p className="dialog__error">{error}</p>}
      <div className="dialog__actions">
        <button type="button" className="button" onClick={close}>
          Cancelar
        </button>
        <button
          type="button"
          className="button button--primary"
          disabled={busy || !task.trim() || kinds.length < 2 || !cwd}
          onClick={() => void start()}
        >
          {busy ? 'Criando os andares…' : `Começar a corrida (${kinds.length})`}
        </button>
      </div>
    </>
  )
}
