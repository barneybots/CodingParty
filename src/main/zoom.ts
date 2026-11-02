import type { Input, WebContents } from 'electron'

// Zoom da interface pelo teclado. O menu padrão do Electron diminui com Ctrl+-, mas só aumenta
// com o "+" que precisa de Shift: Ctrl e a tecla =/+ sozinha não voltavam o zoom. Aqui as teclas
// são tratadas antes do menu, e valem também as do teclado numérico.
const STEP = 0.5
const MIN_LEVEL = -4
const MAX_LEVEL = 5

function zoomKey(input: Input): 'in' | 'out' | 'reset' | null {
  if (input.type !== 'keyDown' || !input.control || input.alt || input.meta) return null
  // Ctrl+Shift+número são atalhos do canvas, mesmo nos teclados em que Shift+número dá + ou =
  if (input.shift && input.code.startsWith('Digit')) return null
  if (input.key === '+' || (input.key === '=' && !input.shift)) return 'in'
  if (input.key === '-' && !input.shift) return 'out'
  if (input.key === '0' && !input.shift) return 'reset'
  return null
}

// As teclas apertadas em source mudam o zoom de target (com o cursor num portal, o zoom é o da janela)
export function handleZoomKeys(source: WebContents, target: WebContents = source): void {
  source.on('before-input-event', (event, input) => {
    const key = zoomKey(input)
    if (!key) return
    event.preventDefault()
    if (key === 'reset') target.setZoomLevel(0)
    else target.setZoomLevel(Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, target.getZoomLevel() + (key === 'in' ? STEP : -STEP))))
  })
}
