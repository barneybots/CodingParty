import { useEffect } from 'react'
import { useReactFlow } from '@xyflow/react'
import { useWorkspace, type AppNode } from '../store/workspace'
import { redo, undo } from '../store/history'
import { cycleWorkspace } from '../store/persistence'
import { currentTerminalId, fitAll, focusNode, focusTerminal, openFocus, viewportCenter } from './actions'
import { toggleShortcuts } from '../dialogs/ShortcutsDialog'
import { closeMesa, focusMesaPane, openMesaSmart } from './MesaView'

const inTerminal = (): boolean => Boolean(document.activeElement?.closest('.xterm'))
// Campos de texto têm o próprio desfazer (o do navegador)
const inTextField = (): boolean => {
  const el = document.activeElement as HTMLElement | null
  return Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))
}

// Atalhos globais. Quase todos usam Ctrl+Shift para não roubar teclas dos programas
// que rodam nos terminais (Ctrl+C, Ctrl+K etc. continuam indo para o shell).
export function useShortcuts(): void {
  const rf = useReactFlow<AppNode>()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const ws = useWorkspace.getState()

      // F1: atalhos e ajuda
      if (e.key === 'F1' && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        e.stopPropagation()
        toggleShortcuts()
        return
      }
      // Ctrl+K abre a paleta só fora dos terminais (lá ele apaga até o fim da linha)
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.code === 'KeyK' && !inTerminal()) {
        e.preventDefault()
        ws.setPaletteOpen(true)
        return
      }
      // Desfazer e refazer no canvas: fora dos terminais e dos campos de texto
      if (e.ctrlKey && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY') && !inTerminal() && !inTextField()) {
        e.preventDefault()
        if (e.code === 'KeyZ' && !e.shiftKey) undo()
        else redo()
        return
      }
      // Na mesa: Ctrl+Alt+setas passa de um painel para outro e Ctrl+Alt+1…9 vai direto
      if (ws.mesa && e.ctrlKey && e.altKey && !e.shiftKey) {
        const ids = ws.mesa.ids
        const at = ids.indexOf(currentTerminalId() ?? '')
        let next: string | undefined
        if (e.code === 'ArrowRight' || e.code === 'ArrowDown') next = ids[(at + 1) % ids.length]
        else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') next = ids[(at - 1 + ids.length) % ids.length]
        else if (/^Digit[1-9]$/.test(e.code)) next = ids[Number(e.code.slice(5)) - 1]
        if (next) {
          e.preventDefault()
          e.stopPropagation()
          focusMesaPane(next)
          return
        }
      }
      if (!e.ctrlKey || !e.shiftKey || e.altKey) return

      let handled = true
      switch (e.code) {
        case 'KeyP':
          ws.setPaletteOpen(!ws.paletteOpen)
          break
        case 'KeyH':
          ws.setDashboardOpen(!ws.dashboardOpen)
          break
        case 'KeyT':
          ws.openNewAgentDialog()
          break
        case 'KeyN':
          ws.addNote(viewportCenter(rf))
          break
        case 'KeyG':
          ws.groupSelection()
          break
        case 'KeyL':
          ws.setActivityOpen(!ws.activityOpen)
          break
        case 'Space': {
          const id = currentTerminalId() ?? ws.nodes.find((n) => n.type === 'terminal')?.id
          if (id) ws.openComposer(id)
          break
        }
        case 'KeyA': {
          // Vai para o próximo agente que está pedindo atenção
          const id = Object.keys(ws.attention).find((a) => ws.nodes.some((n) => n.id === a))
          if (id) focusTerminal(rf, id)
          break
        }
        case 'PageDown':
          cycleWorkspace(1)
          break
        case 'PageUp':
          cycleWorkspace(-1)
          break
        case 'KeyM':
          // Mesa: os agentes do grupo atual em grade, em tamanho real; de novo, volta ao mapa
          if (ws.mesa) closeMesa()
          else openMesaSmart(currentTerminalId())
          break
        case 'KeyF': {
          // Abre o terminal atual grande ou volta ao canvas (na mesa: abre o painel sozinho)
          if (ws.mesa) {
            const id = currentTerminalId() ?? ws.mesa.max ?? ws.mesa.ids[0]
            ws.setMesa({ max: ws.mesa.max ? null : id })
            setTimeout(() => focusMesaPane(id), 30)
          } else if (ws.focused) ws.setFocused(null)
          else {
            const id = currentTerminalId()
            if (id) openFocus(id)
          }
          break
        }
        case 'KeyB': {
          // Junta os terminais selecionados numa banda
          const ids = ws.nodes.filter((n) => n.selected && n.type === 'terminal').map((n) => n.id)
          if (ids.length) ws.createBand(ids)
          break
        }
        case 'KeyE':
          ws.setTeamPanelOpen(!ws.teamPanelOpen)
          break
        case 'KeyS':
          // Barra lateral com os workspaces e os agentes
          ws.setPrefs({ sidebarOpen: ws.prefs.sidebarOpen === false })
          break
        case 'Digit0':
          fitAll(rf)
          break
        case 'Digit1': {
          const id = currentTerminalId() ?? ws.nodes.find((n) => n.selected)?.id
          if (id) focusNode(rf, id)
          break
        }
        default:
          handled = false
      }

      if (handled) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    // Fase de captura: o atalho é tratado antes de o xterm receber a tecla
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [rf])
}
