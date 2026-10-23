import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@xterm/xterm/css/xterm.css'
import '@xyflow/react/dist/style.css'
import './styles/theme.css'
import './styles/app.css'
import './styles/panels.css'
import './styles/canvas-items.css'
import './styles/polish.css'
import { App } from './App'
import { initWorkspace } from './store/persistence'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

initWorkspace()
