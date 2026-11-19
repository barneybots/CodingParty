import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { AGENT_LABELS } from '@shared/ipc'
import { AGENT_STYLE } from '../agents'
import { goToAgent } from '../canvas/actions'
import { openMesaForGroup } from '../canvas/MesaView'
import { fold } from '../composer/mentions'
import { createWorkspace, deleteWorkspace, renameWorkspace, switchWorkspace, unloadWorkspace } from '../store/persistence'
import { FloorStats, useFloorStatus } from './FloorStats'
import { terminalsInside, useWorkspace, type TerminalFlowNode } from '../store/workspace'
import { AgentGlyph } from './AgentGlyph'
import { Icon } from './Icon'
import { Logo } from './Logo'
import { askConfirm, showAlert } from '../dialogs/ConfirmDialog'
import { useT } from '../i18n'

// Barra lateral: os workspaces (trocar, criar, renomear, apagar, andares e cópias) e, embaixo,
// os agentes do workspace aberto por grupo, com o estado de cada um. Clicar num agente leva até
// ele; num grupo, abre na Mesa. O alto da barra arrasta a janela. Recolhe com Ctrl+Shift+S.
export function Sidebar(): React.JSX.Element | null {
  const { t } = useT()
  const open = useWorkspace((s) => s.prefs.sidebarOpen !== false)
  const home = useWorkspace((s) => s.dashboardOpen)
  const [filter, setFilter] = useState('')
  if (!open) return null
  const needle = fold(filter.trim())
  return (
    <aside className="sidebar" aria-label={t('shell.sidebar.label')}>
      <header className="sidebar__brand">
        <Logo className="sidebar__logo" />
        <span className="sidebar__name">CodingParty</span>
        <button
          className="icon-button sidebar__collapse"
          data-tip={`${t('shell.sidebar.collapseTip')} · Ctrl+Shift+S`}
          data-tip-pos="right"
          aria-label={t('shell.sidebar.collapse')}
          onClick={() => useWorkspace.getState().setPrefs({ sidebarOpen: false })}
        >
          <Icon name="sidebar" size={15} />
        </button>
      </header>
      <label className="sidebar__filter">
        <Icon name="search" size={13} />
        <input placeholder={t('shell.sidebar.filter')} value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setFilter('')} />
      </label>
      <div className="sidebar__scroll">
        <button
          className={`sidebar__home${home ? ' is-active' : ''}`}
          title={`${t('shell.sidebar.homeTip')} · Ctrl+Shift+H`}
          onClick={() => useWorkspace.getState().setDashboardOpen(!home)}
        >
          <Icon name="home" size={14} /> {t('shell.home')}
        </button>
        <Workspaces needle={needle} />
        <Agents needle={needle} />
      </div>
      <footer className="sidebar__footer">
        <button className="icon-button" aria-label={t('shell.newFloor')} data-tip={t('shell.sidebar.newFloorTip')} data-tip-pos="top" onClick={() => useWorkspace.getState().setFloorDialogOpen(true)}>
          <span className="sidebar__floor-glyph">⎇</span>
        </button>
        <button className="icon-button" aria-label={t('shell.floors3d')} data-tip={t('shell.sidebar.floors3dTip')} data-tip-pos="top" onClick={() => useWorkspace.getState().setFloorsOverviewOpen(true)}>
          <Icon name="layers" size={15} />
        </button>
        <span className="node-spacer" />
        <button className="icon-button" aria-label={t('shell.quit')} data-tip={t('shell.quit')} data-tip-pos="top" onClick={() => void window.spacepart.window.control('quit')}>
          <Icon name="power" size={15} />
        </button>
        <button className="icon-button" aria-label={t('shell.savedPrompts')} data-tip={t('shell.savedPrompts')} data-tip-pos="top" onClick={() => useWorkspace.getState().setPromptsDialogOpen(true)}>
          <Icon name="sparkles" size={15} />
        </button>
        <button className="icon-button" aria-label={t('shell.routines')} data-tip={t('shell.routinesLong')} data-tip-pos="top" onClick={() => useWorkspace.getState().setRoutinesDialogOpen(true)}>
          <Icon name="clock" size={15} />
        </button>
        <button className="icon-button" aria-label={t('shell.sidebar.backups')} data-tip={t('shell.sidebar.backupsTip')} data-tip-pos="top" onClick={() => useWorkspace.getState().setBackupsDialogOpen(true)}>
          <Icon name="history" size={15} />
        </button>
      </footer>
    </aside>
  )
}

const RUNNING_POLL_MS = 5000

function Workspaces({ needle }: { needle: string }): React.JSX.Element {
  const { t } = useT()
  const workspaces = useWorkspace((s) => s.workspaces)
  const currentId = useWorkspace((s) => s.workspaceId)
  const agents = useWorkspace((s) => s.nodes.filter((n) => n.type === 'terminal').length)
  const floor = useWorkspace((s) => s.floor)
  const [editing, setEditing] = useState<{ id: string | null; value: string } | null>(null)
  // Quantos processos cada workspace tem rodando (para saber o que dá para descarregar)
  const [running, setRunning] = useState<Record<string, number>>({})
  // O que mudou em cada andar, conflitos entre andares e o teste do projeto
  const floorStatus = useFloorStatus(workspaces.some((w) => w.floor))
  useEffect(() => {
    const read = (): void => void window.spacepart.workspace.running().then(setRunning)
    read()
    const timer = setInterval(read, RUNNING_POLL_MS)
    return () => clearInterval(timer)
  }, [currentId])

  const commit = async (): Promise<void> => {
    if (!editing) return
    const value = editing.value.trim()
    if (value) {
      if (editing.id) await renameWorkspace(editing.id, value)
      else await createWorkspace(value)
    }
    setEditing(null)
  }

  const remove = async (id: string, name: string, isFloor: boolean): Promise<void> => {
    if (!(await askConfirm({ title: t('shell.ws.deleteTitle', { name: name }), message: t('shell.ws.deleteMessage'), confirm: t('shell.ws.deleteConfirm'), danger: true }))) return
    // Num andar, pergunta também pelas worktrees (as branches ficam, podem ter trabalho para juntar)
    const removeWorktrees = isFloor && (await askConfirm({ title: t('shell.ws.worktreesTitle'), message: t('shell.ws.worktreesMessage'), confirm: t('shell.ws.worktreesConfirm'), cancel: t('shell.ws.worktreesKeep'), danger: true, icon: 'tree' }))
    const failures = await deleteWorkspace(id, removeWorktrees)
    if (failures.length) await showAlert(t('shell.ws.worktreesFailed'), `${t('shell.ws.worktreesFailedDetail')}\n\n${failures.join('\n')}`)
  }

  const shown = workspaces.filter((w) => !needle || fold(w.name).includes(needle))
  return (
    <section className="sidebar__section">
      <h2 className="sidebar__heading">
        {t('shell.sidebar.workspaces')}
        <span className="node-spacer" />
        <button className="sidebar__add" aria-label={t('shell.newWorkspace')} data-tip={t('shell.newWorkspace')} data-tip-pos="left" onClick={() => setEditing({ id: null, value: '' })}>
          <Icon name="plus" size={13} />
        </button>
      </h2>
      {shown.map((w, i) =>
        editing?.id === w.id ? (
          <NameInput key={w.id} editing={editing} setEditing={setEditing} commit={commit} />
        ) : (
          <div
            key={w.id}
            className={`sidebar__ws${w.id === currentId ? ' is-active' : ''}`}
            role="button"
            tabIndex={0}
            title={i < 9 ? t('shell.sidebar.cycleTip') : undefined}
            onClick={() => switchWorkspace(w.id)}
            onKeyDown={(e) => e.key === 'Enter' && switchWorkspace(w.id)}
            onDoubleClick={() => setEditing({ id: w.id, value: w.name })}
          >
            <span className="sidebar__ws-icon">{w.floor ? '⎇' : <Icon name="folder" size={14} />}</span>
            <span className="sidebar__ws-name">
              {w.name}
              {w.id === currentId && floor && (
                <span className="floor-badge sidebar__ws-branch" title={t('shell.floorBranch', { branch: floor.branch })}>
                  ⎇ {floor.branch.replace(/^spacepart\//, '')}
                </span>
              )}
              {w.id === currentId && floor && (
                <button
                  className="sidebar__land"
                  title={t('shell.landTip')}
                  onClick={(e) => {
                    e.stopPropagation()
                    useWorkspace.getState().setLandDialogOpen(true)
                  }}
                >
                  <Icon name="land" size={12} /> {t('shell.sidebar.land')}
                </button>
              )}
              {w.floor && <FloorStats repos={floorStatus[w.id]} current={w.id === currentId} />}
            </span>
            {w.id === currentId ? (
              <span className="sidebar__ws-count">{agents}</span>
            ) : (
              (running[w.id] ?? 0) > 0 && (
                <span className="sidebar__ws-count sidebar__ws-count--running" title={t('shell.sidebar.running')}>
                  {running[w.id]}
                </span>
              )
            )}
            <span className="sidebar__ws-actions">
              {(running[w.id] ?? 0) > 0 && (
                <button
                  className="icon-button"
                  aria-label={t('shell.sidebar.unloadAria', { n: running[w.id] })}
                  title={t('shell.sidebar.unloadTip', { n: running[w.id] })}
                  onClick={(e) => {
                    e.stopPropagation()
                    void unloadWorkspace(w.id).then(() => window.spacepart.workspace.running().then(setRunning))
                  }}
                >
                  <Icon name="power" size={13} />
                </button>
              )}
              <button
                className="icon-button"
                aria-label={t('common.rename')}
                onClick={(e) => {
                  e.stopPropagation()
                  setEditing({ id: w.id, value: w.name })
                }}
              >
                <Icon name="pencil" size={13} />
              </button>
              {workspaces.length > 1 && (
                <button
                  className="icon-button icon-button--danger"
                  aria-label={t('shell.delete')}
                  onClick={(e) => {
                    e.stopPropagation()
                    void remove(w.id, w.name, Boolean(w.floor))
                  }}
                >
                  <Icon name="close" size={13} />
                </button>
              )}
            </span>
          </div>
        )
      )}
      {editing?.id === null && <NameInput editing={editing} setEditing={setEditing} commit={commit} />}
    </section>
  )
}

function NameInput({
  editing,
  setEditing,
  commit
}: {
  editing: { id: string | null; value: string }
  setEditing(e: { id: string | null; value: string } | null): void
  commit(): void
}): React.JSX.Element {
  const { t } = useT()
  return (
    <input
      className="sidebar__input"
      autoFocus
      placeholder={t('shell.workspaceName')}
      value={editing.value}
      onChange={(e) => setEditing({ ...editing, value: e.target.value })}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setEditing(null)
      }}
    />
  )
}

type AgentState = 'attention' | 'working' | 'idle'

// Agentes do workspace aberto: por grupo (na ordem do mapa), depois os soltos
function Agents({ needle }: { needle: string }): React.JSX.Element | null {
  const { t } = useT()
  const nodes = useWorkspace(useShallow((s) => s.nodes.filter((n) => n.type === 'terminal' || n.type === 'frame')))
  const status = useWorkspace((s) => s.status)
  const attention = useWorkspace((s) => s.attention)
  const [closed, setClosed] = useState<Set<string>>(new Set())

  const sections = useMemo(() => {
    const terminals = nodes.filter((n): n is TerminalFlowNode => n.type === 'terminal')
    const placed = new Set<string>()
    const list: { id: string | null; title: string; members: TerminalFlowNode[] }[] = []
    const groups = nodes.filter((n) => n.type === 'frame').sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
    for (const g of groups) {
      const members = terminalsInside(g, terminals).filter((t) => !placed.has(t.id))
      if (!members.length) continue
      members.forEach((m) => placed.add(m.id))
      list.push({ id: g.id, title: String(g.data.title), members })
    }
    const loose = terminals.filter((t) => !placed.has(t.id))
    if (loose.length) list.push({ id: null, title: list.length ? t('shell.sidebar.loose') : t('common.agents'), members: loose })
    return list
  }, [nodes, t])

  if (!sections.length) return null
  const stateOf = (id: string): AgentState => (attention[id] ? 'attention' : status[id] === 'working' ? 'working' : 'idle')
  const toggle = (key: string): void =>
    setClosed((c) => {
      const next = new Set(c)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  return (
    <section className="sidebar__section">
      <h2 className="sidebar__heading">{t('shell.sidebar.inWorkspace')}</h2>
      {sections.map((sec) => {
        const key = sec.id ?? 'soltos'
        const members = sec.members.filter((m) => !needle || fold(`${m.data.title} ${AGENT_LABELS[m.data.kind]}`).includes(needle))
        if (!members.length) return null
        const isClosed = closed.has(key) && !needle
        const busy = members.filter((m) => stateOf(m.id) !== 'idle').length
        return (
          <div key={key} className="sidebar__group">
            <div className="sidebar__group-row">
              <button className={`sidebar__caret${isClosed ? ' is-closed' : ''}`} aria-label={isClosed ? t('common.open') : t('common.close')} onClick={() => toggle(key)}>
                <Icon name="chevronDown" size={12} />
              </button>
              <span className="sidebar__group-name">{sec.title}</span>
              {busy > 0 && <span className="sidebar__group-busy">{busy}</span>}
              {sec.id && members.length > 1 && (
                <button
                  className="sidebar__group-mesa"
                  aria-label={t('shell.palette.openGroupMesa', { name: sec.title })}
                  data-tip={t('shell.openInMesa')}
                  data-tip-pos="left"
                  onClick={() => openMesaForGroup(sec.id!)}
                >
                  <Icon name="mesa" size={13} />
                </button>
              )}
            </div>
            {!isClosed &&
              members.map((m) => {
                const state = stateOf(m.id)
                return (
                  <button
                    key={m.id}
                    className={`sidebar__agent sidebar__agent--${state}`}
                    style={{ '--agent-color': AGENT_STYLE[m.data.kind].color } as React.CSSProperties}
                    title={`${m.data.title} · ${AGENT_LABELS[m.data.kind]}`}
                    onClick={() => goToAgent(m.id)}
                  >
                    <span className={`status-dot status-dot--${state}`} />
                    <AgentGlyph kind={m.data.kind} size={13} className="sidebar__agent-glyph" />
                    <span className="sidebar__agent-name">{m.data.title}</span>
                  </button>
                )
              })}
          </div>
        )
      })}
    </section>
  )
}
