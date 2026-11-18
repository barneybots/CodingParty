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
      { id: 'new-agent', group: 'Criar', label: 'Novo agente', hint: 'Ctrl+Shift+T', run: () => ws.openNewAgentDialog() },
      { id: 'new-team', group: 'Criar', label: 'Equipe pronta', run: () => ws.setTeamsDialogOpen(true) },
      { id: 'new-note', group: 'Criar', label: 'Nova nota', hint: 'Ctrl+Shift+N', run: () => ws.addNote(viewportCenter(rf)) },
      { id: 'home', group: 'Ver', label: 'Início: resumo dos workspaces e dos agentes', hint: 'Ctrl+Shift+H', run: () => ws.setDashboardOpen(true) },
      { id: 'activity', group: 'Ver', label: 'Atividade entre os agentes', hint: 'Ctrl+Shift+L', run: () => ws.setActivityOpen(true) },
      { id: 'new-group', group: 'Criar', label: 'Novo grupo', run: () => ws.addGroup(viewportCenter(rf)) },
      { id: 'group-sel', group: 'Criar', label: 'Agrupar seleção', hint: 'Ctrl+Shift+G', run: () => ws.groupSelection() },
      { id: 'new-portal', group: 'Criar', label: 'Novo portal (página web)', run: () => ws.addPortal(viewportCenter(rf)) },
      { id: 'new-execution', group: 'Criar', label: 'Nova execução', run: () => useWorkspace.setState({ executionDialogOpen: true }) },
      { id: 'new-board', group: 'Criar', label: 'Novo quadro de tarefas (fluxo)', run: () => ws.addBoard(viewportCenter(rf)) },
      { id: 'new-generator', group: 'Criar', label: 'Novo gerador de imagens (ComfyUI)', run: () => ws.addGenerator(viewportCenter(rf)) },
      {
        id: 'new-tree',
        group: 'Criar',
        label: 'Nova árvore de arquivos',
        run: () => void addTreeFromPicker(viewportCenter(rf))
      },
      { id: 'prompts', group: 'Agentes', label: 'Prompts salvos', run: () => ws.setPromptsDialogOpen(true) },
      { id: 'routines', group: 'Agentes', label: 'Rotinas: prompts de tempos em tempos', run: () => ws.setRoutinesDialogOpen(true) },
      { id: 'quit-app', group: 'App', label: 'Parar tudo e sair', run: () => void window.spacepart.window.control('quit') },
      ...(useWorkspace.getState().floor
        ? [{ id: 'land', group: 'Workspace', label: 'Aterrissar este andar', run: () => ws.setLandDialogOpen(true) }]
        : []),
      { id: 'images-folder', group: 'Ver', label: 'Abrir a pasta das imagens geradas', run: () => window.spacepart.generator.openFolder() },
      {
        id: 'new-band',
        group: 'Criar',
        label: 'Juntar os terminais selecionados numa banda',
        hint: 'Ctrl+Shift+B',
        run: () => ws.createBand(useWorkspace.getState().nodes.filter((n) => n.selected && n.type === 'terminal').map((n) => n.id))
      },
      { id: 'shortcuts', group: 'App', label: 'Atalhos do teclado e ajuda', hint: 'F1', run: () => openShortcuts() },
      { id: 'undo', group: 'Canvas', label: 'Desfazer a última mudança no canvas', hint: 'Ctrl+Z', run: () => undo() },
      { id: 'redo', group: 'Canvas', label: 'Refazer', hint: 'Ctrl+Y', run: () => redo() },
      { id: 'backups', group: 'Workspace', label: 'Voltar a uma cópia deste workspace…', run: () => ws.setBackupsDialogOpen(true) },
      { id: 'team-panel', group: 'Ver', label: 'Equipe: todos os agentes do workspace', hint: 'Ctrl+Shift+E', run: () => ws.setTeamPanelOpen(true) },
      { id: 'partitura-open', group: 'Partituras', label: 'Abrir partitura (arquivo .spacepart)…', run: () => void openPartituraFile() },
      { id: 'partitura-export', group: 'Partituras', label: 'Exportar este workspace como partitura', run: () => ws.setPartituraExport({}) },
      { id: 'economy-panel', group: 'Ver', label: 'Economia: consumo de cada agente', run: () => ws.setSidePanel('economy') },
      { id: 'brain-panel', group: 'Ver', label: 'Notas do segundo cérebro', run: () => ws.setSidePanel('brain') },
      { id: 'draw-rect', group: 'Desenhar', label: 'Retângulo', run: () => ws.setDrawTool('rect') },
      { id: 'draw-ellipse', group: 'Desenhar', label: 'Elipse', run: () => ws.setDrawTool('ellipse') },
      { id: 'draw-arrow', group: 'Desenhar', label: 'Seta', run: () => ws.setDrawTool('arrow') },
      { id: 'draw-pen', group: 'Desenhar', label: 'Caneta', run: () => ws.setDrawTool('pen') },
      { id: 'draw-text', group: 'Desenhar', label: 'Texto', run: () => ws.setDrawTool('text') },
      { id: 'overview', group: 'Ver', label: 'Visão geral', hint: 'Ctrl+Shift+0', run: () => fitAll(rf) },
      useWorkspace.getState().mesa
        ? { id: 'mesa', group: 'Ver', label: 'Voltar ao mapa', hint: 'Ctrl+Shift+M', run: () => closeMesa() }
        : { id: 'mesa', group: 'Ver', label: 'Abrir na Mesa (agentes em grade, tamanho real)', hint: 'Ctrl+Shift+M', run: () => openMesaSmart(currentTerminalId()) },
      { id: 'roles', group: 'Papéis', label: 'Gerenciar papéis', run: () => ws.setRolesDialogOpen(true) },
      { id: 'settings', group: 'App', label: 'Configurações', run: () => ws.setSettingsOpen(true) },
      { id: 'onboarding', group: 'App', label: 'Primeiros passos: agentes instalados', run: () => ws.setOnboardingOpen(true) },
      { id: 'report', group: 'App', label: 'Reportar problema (gera um relatório)', run: () => void window.spacepart.app.reportProblem() },
      { id: 'logs', group: 'App', label: 'Abrir pasta de logs', run: () => window.spacepart.log.openFolder() },
      {
        id: 'floor',
        group: 'Workspace',
        label: 'Novo andar (cópia em git worktree)',
        run: () => ws.setFloorDialogOpen(true)
      },
      { id: 'ws-next', group: 'Workspace', label: 'Próximo workspace', hint: 'Ctrl+Shift+PageDown', run: () => cycleWorkspace(1) },
      { id: 'ws-prev', group: 'Workspace', label: 'Workspace anterior', hint: 'Ctrl+Shift+PageUp', run: () => cycleWorkspace(-1) }
    ]
    for (const w of workspaces) {
      if (w.id !== currentWs) {
        list.push({ id: `ws-${w.id}`, group: 'Workspace', label: `Ir para o workspace ${w.name}`, run: () => switchWorkspace(w.id) })
      }
      if (workspaces.length > 1) {
        list.push({ id: `unload-${w.id}`, group: 'Workspace', label: `Descarregar o workspace ${w.name} (libera memória)`, run: () => void unloadWorkspace(w.id) })
      }
    }
    for (const n of nodes) {
      if (n.type === 'terminal') {
        list.push(
          {
            id: `go-${n.id}`,
            group: 'Terminais',
            label: `Ir para ${n.data.title}`,
            hint: AGENT_LABELS[n.data.kind],
            run: () => focusTerminal(rf, n.id)
          },
          {
            id: `compose-${n.id}`,
            group: 'Terminais',
            label: `Escrever para ${n.data.title}`,
            hint: 'Composer',
            run: () => ws.openComposer(n.id)
          }
        )
      } else if (n.type === 'frame' && terminalsInside(n, nodes).length) {
        list.push(
          { id: `go-${n.id}`, group: 'Grupos', label: `Ir para ${n.data.title}`, run: () => focusNode(rf, n.id) },
          { id: `mesa-${n.id}`, group: 'Grupos', label: `Abrir ${n.data.title} na Mesa`, hint: 'Mesa', run: () => openMesaForGroup(n.id) }
        )
      } else if (n.type !== 'shape') {
        list.push({
          id: `go-${n.id}`,
          group: { note: 'Notas', frame: 'Grupos', portal: 'Portals', board: 'Quadros', band: 'Bandas', file: 'Arquivos', generator: 'Geradores', tree: 'Arquivos' }[n.type],
          label: `Ir para ${n.data.title}`,
          run: () => focusNode(rf, n.id)
        })
      }
      if (n.type === 'frame' && terminalsInside(n, nodes).length > 0) {
        list.push(
          {
            id: `compose-${n.id}`,
            group: 'Grupos',
            label: `Escrever para todos do grupo ${n.data.title}`,
            run: () => ws.openComposer(n.id)
          },
          {
            id: `partitura-${n.id}`,
            group: 'Partituras',
            label: `Exportar o grupo ${n.data.title} como partitura`,
            run: () => ws.setPartituraExport({ groupId: n.id })
          },
          {
            id: `conductor-${n.id}`,
            group: 'Grupos',
            label: `Adicionar regente ao grupo ${n.data.title}`,
            run: () => ensureRole('regente').then(() => ws.addConductor(n.id))
          }
        )
      }
    }
    return list
  }, [nodes, workspaces, currentWs, rf, ws])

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
          placeholder="Digite um comando, um terminal ou um workspace…"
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
          {filtered.length === 0 && <div className="palette__empty">Nada encontrado.</div>}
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
