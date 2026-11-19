import { useMemo, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { AGENT_LABELS } from '@shared/ipc'
import { redo, undo } from '../store/history'
import { terminalsInside, useWorkspace, type AppNode } from '../store/workspace'
import { cycleWorkspace, ensureRole, switchWorkspace, unloadWorkspace } from '../store/persistence'
import { openPartituraFile } from './PartituraDialogs'
import { fold } from '../composer/mentions'
import { addTreeFromPicker, currentTerminalId, fitAll, focusNode, focusTerminal, viewportCenter } from './actions'
import { closeMesa, openMesaForGroup, openMesaSmart } from './MesaView'
import { openShortcuts } from '../dialogs/ShortcutsDialog'
import { useT } from '../i18n'

interface Command {
  id: string
  label: string
  hint?: string
  group: string
  run(): void
}

export function CommandPalette(): React.JSX.Element | null {
  const open = useWorkspace((s) => s.paletteOpen)
  return open ? <Palette /> : null
}

function Palette(): React.JSX.Element {
  const { t } = useT()
  const rf = useReactFlow<AppNode>()
  const nodes = useWorkspace((s) => s.nodes)
  const workspaces = useWorkspace((s) => s.workspaces)
  const currentWs = useWorkspace((s) => s.workspaceId)
  const ws = useWorkspace.getState()
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const close = (): void => ws.setPaletteOpen(false)

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [
      { id: 'new-agent', group: t('shell.palette.group.create'), label: t('shell.toolbar.newAgent'), hint: 'Ctrl+Shift+T', run: () => ws.openNewAgentDialog() },
      { id: 'new-team', group: t('shell.palette.group.create'), label: t('shell.toolbar.readyTeam'), run: () => ws.setTeamsDialogOpen(true) },
      { id: 'new-note', group: t('shell.palette.group.create'), label: t('shell.toolbar.newNote'), hint: 'Ctrl+Shift+N', run: () => ws.addNote(viewportCenter(rf)) },
      { id: 'home', group: t('shell.palette.group.view'), label: t('shell.palette.homeLong'), hint: 'Ctrl+Shift+H', run: () => ws.setDashboardOpen(true) },
      { id: 'activity', group: t('shell.palette.group.view'), label: t('shell.hud.activity'), hint: 'Ctrl+Shift+L', run: () => ws.setActivityOpen(true) },
      { id: 'new-group', group: t('shell.palette.group.create'), label: t('shell.palette.newGroup'), run: () => ws.addGroup(viewportCenter(rf)) },
      { id: 'group-sel', group: t('shell.palette.group.create'), label: t('shell.palette.groupSelection'), hint: 'Ctrl+Shift+G', run: () => ws.groupSelection() },
      { id: 'new-portal', group: t('shell.palette.group.create'), label: t('shell.toolbar.newPortal'), run: () => ws.addPortal(viewportCenter(rf)) },
      { id: 'new-execution', group: t('shell.palette.group.create'), label: t('shell.palette.newExecution'), run: () => useWorkspace.setState({ executionDialogOpen: true }) },
      { id: 'new-board', group: t('shell.palette.group.create'), label: t('shell.toolbar.newBoard'), run: () => ws.addBoard(viewportCenter(rf)) },
      { id: 'new-generator', group: t('shell.palette.group.create'), label: t('shell.toolbar.newGenerator'), run: () => ws.addGenerator(viewportCenter(rf)) },
      {
        id: 'new-tree',
        group: t('shell.palette.group.create'),
        label: t('shell.toolbar.newTree'),
        run: () => void addTreeFromPicker(viewportCenter(rf))
      },
      { id: 'prompts', group: t('common.agents'), label: t('shell.savedPrompts'), run: () => ws.setPromptsDialogOpen(true) },
      { id: 'routines', group: t('common.agents'), label: t('shell.routinesLong'), run: () => ws.setRoutinesDialogOpen(true) },
      { id: 'quit-app', group: t('shell.palette.group.app'), label: t('shell.quit'), run: () => void window.spacepart.window.control('quit') },
      ...(useWorkspace.getState().floor
        ? [{ id: 'land', group: t('common.workspace'), label: t('shell.palette.land'), run: () => ws.setLandDialogOpen(true) }]
        : []),
      { id: 'images-folder', group: t('shell.palette.group.view'), label: t('shell.palette.imagesFolder'), run: () => window.spacepart.generator.openFolder() },
      {
        id: 'new-band',
        group: t('shell.palette.group.create'),
        label: t('shell.palette.band'),
        hint: 'Ctrl+Shift+B',
        run: () => ws.createBand(useWorkspace.getState().nodes.filter((n) => n.selected && n.type === 'terminal').map((n) => n.id))
      },
      { id: 'shortcuts', group: t('shell.palette.group.app'), label: t('shell.palette.shortcuts'), hint: 'F1', run: () => openShortcuts() },
      { id: 'undo', group: t('shell.palette.group.canvas'), label: t('shell.palette.undo'), hint: 'Ctrl+Z', run: () => undo() },
      { id: 'redo', group: t('shell.palette.group.canvas'), label: t('shell.palette.redo'), hint: 'Ctrl+Y', run: () => redo() },
      { id: 'backups', group: t('common.workspace'), label: t('shell.palette.backups'), run: () => ws.setBackupsDialogOpen(true) },
      { id: 'team-panel', group: t('shell.palette.group.view'), label: t('shell.palette.teamPanel'), hint: 'Ctrl+Shift+E', run: () => ws.setTeamPanelOpen(true) },
      { id: 'partitura-open', group: t('shell.palette.group.scores'), label: t('shell.palette.openScore'), run: () => void openPartituraFile() },
      { id: 'partitura-export', group: t('shell.palette.group.scores'), label: t('shell.palette.exportScore'), run: () => ws.setPartituraExport({}) },
      { id: 'economy-panel', group: t('shell.palette.group.view'), label: t('shell.palette.economy'), run: () => ws.setSidePanel('economy') },
      { id: 'brain-panel', group: t('shell.palette.group.view'), label: t('shell.palette.brain'), run: () => ws.setSidePanel('brain') },
      { id: 'draw-rect', group: t('shell.palette.group.draw'), label: t('shell.draw.rect'), run: () => ws.setDrawTool('rect') },
      { id: 'draw-ellipse', group: t('shell.palette.group.draw'), label: t('shell.draw.ellipse'), run: () => ws.setDrawTool('ellipse') },
      { id: 'draw-arrow', group: t('shell.palette.group.draw'), label: t('shell.draw.arrow'), run: () => ws.setDrawTool('arrow') },
      { id: 'draw-pen', group: t('shell.palette.group.draw'), label: t('shell.draw.pen'), run: () => ws.setDrawTool('pen') },
      { id: 'draw-text', group: t('shell.palette.group.draw'), label: t('shell.draw.text'), run: () => ws.setDrawTool('text') },
      { id: 'overview', group: t('shell.palette.group.view'), label: t('shell.zoom.overview'), hint: 'Ctrl+Shift+0', run: () => fitAll(rf) },
      useWorkspace.getState().mesa
        ? { id: 'mesa', group: t('shell.palette.group.view'), label: t('shell.palette.backToMap'), hint: 'Ctrl+Shift+M', run: () => closeMesa() }
        : { id: 'mesa', group: t('shell.palette.group.view'), label: t('shell.palette.openMesa'), hint: 'Ctrl+Shift+M', run: () => openMesaSmart(currentTerminalId()) },
      { id: 'roles', group: t('shell.palette.group.roles'), label: t('shell.palette.roles'), run: () => ws.setRolesDialogOpen(true) },
      { id: 'settings', group: t('shell.palette.group.app'), label: t('shell.settings'), run: () => ws.setSettingsOpen(true) },
      { id: 'onboarding', group: t('shell.palette.group.app'), label: t('shell.palette.onboarding'), run: () => ws.setOnboardingOpen(true) },
      { id: 'report', group: t('shell.palette.group.app'), label: t('shell.palette.report'), run: () => void window.spacepart.app.reportProblem() },
      { id: 'logs', group: t('shell.palette.group.app'), label: t('shell.palette.logs'), run: () => window.spacepart.log.openFolder() },
      {
        id: 'floor',
        group: t('common.workspace'),
        label: t('shell.palette.floor'),
        run: () => ws.setFloorDialogOpen(true)
      },
      { id: 'ws-next', group: t('common.workspace'), label: t('shell.palette.nextWs'), hint: 'Ctrl+Shift+PageDown', run: () => cycleWorkspace(1) },
      { id: 'ws-prev', group: t('common.workspace'), label: t('shell.palette.prevWs'), hint: 'Ctrl+Shift+PageUp', run: () => cycleWorkspace(-1) }
    ]
    for (const w of workspaces) {
      if (w.id !== currentWs) {
        list.push({ id: `ws-${w.id}`, group: t('common.workspace'), label: t('shell.palette.goWs', { name: w.name }), run: () => switchWorkspace(w.id) })
      }
      if (workspaces.length > 1) {
        list.push({ id: `unload-${w.id}`, group: t('common.workspace'), label: t('shell.palette.unloadWs', { name: w.name }), run: () => void unloadWorkspace(w.id) })
      }
    }
    for (const n of nodes) {
      if (n.type === 'terminal') {
        list.push(
          {
            id: `go-${n.id}`,
            group: t('shell.palette.group.terminals'),
            label: t('shell.palette.goTo', { name: String(n.data.title) }),
            hint: AGENT_LABELS[n.data.kind],
            run: () => focusTerminal(rf, n.id)
          },
          {
            id: `compose-${n.id}`,
            group: t('shell.palette.group.terminals'),
            label: t('shell.palette.composeTo', { name: String(n.data.title) }),
            hint: t('shell.composer'),
            run: () => ws.openComposer(n.id)
          }
        )
      } else if (n.type === 'frame' && terminalsInside(n, nodes).length) {
        list.push(
          { id: `go-${n.id}`, group: t('shell.palette.group.groups'), label: t('shell.palette.goTo', { name: String(n.data.title) }), run: () => focusNode(rf, n.id) },
          { id: `mesa-${n.id}`, group: t('shell.palette.group.groups'), label: t('shell.palette.openGroupMesa', { name: String(n.data.title) }), hint: t('shell.mesa'), run: () => openMesaForGroup(n.id) }
        )
      } else if (n.type !== 'shape') {
        list.push({
          id: `go-${n.id}`,
          group: t(
            (
              {
                note: 'shell.notes',
                frame: 'shell.palette.group.groups',
                portal: 'shell.palette.group.portals',
                board: 'shell.palette.group.boards',
                band: 'shell.palette.group.bands',
                file: 'shell.palette.group.files',
                generator: 'shell.palette.group.generators',
                tree: 'shell.palette.group.files'
              } as const
            )[n.type]
          ),
          label: t('shell.palette.goTo', { name: String(n.data.title) }),
          run: () => focusNode(rf, n.id)
        })
      }
      if (n.type === 'frame' && terminalsInside(n, nodes).length > 0) {
        list.push(
          {
            id: `compose-${n.id}`,
            group: t('shell.palette.group.groups'),
            label: t('shell.palette.composeGroup', { name: String(n.data.title) }),
            run: () => ws.openComposer(n.id)
          },
          {
            id: `partitura-${n.id}`,
            group: t('shell.palette.group.scores'),
            label: t('shell.palette.exportGroup', { name: String(n.data.title) }),
            run: () => ws.setPartituraExport({ groupId: n.id })
          },
          {
            id: `conductor-${n.id}`,
            group: t('shell.palette.group.groups'),
            label: t('shell.palette.addConductor', { name: String(n.data.title) }),
            run: () => ensureRole('regente').then(() => ws.addConductor(n.id))
          }
        )
      }
    }
    return list
  }, [nodes, workspaces, currentWs, rf, ws, t])

  // Todas as palavras digitadas precisam aparecer (sem acento, sem maiúsculas)
  const filtered = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean)
    return commands.filter((c) => {
      const text = fold(`${c.group} ${c.label}`)
      return words.every((w) => text.includes(w))
    })
  }, [commands, query])

  const run = (c: Command | undefined): void => {
    if (!c) return
    close()
    c.run()
  }

  return (
    <div className="dialog-backdrop dialog-backdrop--top" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette">
        <input
          className="palette__input"
          autoFocus
          placeholder={t('shell.palette.placeholder')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const step = e.key === 'ArrowDown' ? 1 : -1
              setIndex((i) => (i + step + filtered.length) % Math.max(filtered.length, 1))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              run(filtered[index])
            } else if (e.key === 'Escape') {
              close()
            }
          }}
        />
        <div className="palette__list">
          {filtered.length === 0 && <div className="palette__empty">{t('shell.palette.empty')}</div>}
          {filtered.map((c, i) => (
            <button
              key={c.id}
              className={`palette__item${i === index ? ' is-active' : ''}`}
              onMouseEnter={() => setIndex(i)}
              onClick={() => run(c)}
              ref={i === index ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
            >
              <span className="palette__group">{c.group}</span>
              <span className="palette__label">{c.label}</span>
              {c.hint && <span className="palette__hint">{c.hint}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
