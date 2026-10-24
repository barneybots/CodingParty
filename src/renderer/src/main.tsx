import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@xterm/xterm/css/xterm.css'
import '@xyflow/react/dist/style.css'
import './styles/theme.css'
import './styles/app.css'
import './styles/panels.css'
import './styles/canvas-items.css'
import './styles/polish.css'
import './styles/reading.css'
import './styles/flow.css'
import './styles/themes.css'
import { App } from './App'
import { initWorkspace } from './store/persistence'
import { useWorkspace } from './store/workspace'
import { terminalText } from './terminal/TerminalView'

// Acesso de depuração (console do DevTools e verificação automática em tests/e2e)
Object.assign(window, { __spacepart: { terminalText, store: useWorkspace } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

// Quando o workspace estiver na tela, a janela principal pode aparecer
initWorkspace().finally(() => requestAnimationFrame(() => requestAnimationFrame(() => window.spacepart.app.ready())))
