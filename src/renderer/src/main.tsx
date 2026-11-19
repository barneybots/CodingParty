import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@xterm/xterm/css/xterm.css'
import '@xyflow/react/dist/style.css'
import './styles/theme.css'
import './styles/app.css'
import './styles/panels.css'
import './styles/canvas-items.css'
import './styles/polish.css'
import './styles/reading.css'
import './styles/flow.css'
import './styles/acabamento.css'
import './styles/gerador.css'
import './styles/cartoes.css'
import './styles/visual.css'
import './styles/mesa.css'
import './styles/movimento.css'
import './styles/janela.css'
import './styles/dashboard.css'
import './styles/execution.css'
import './styles/complementos.css'
import './styles/themes.css'
import './i18n'
import { App } from './App'
import { syncMotionClass } from './motion'
import { initWorkspace } from './store/persistence'
import { useWorkspace } from './store/workspace'
import { terminalText } from './terminal/TerminalView'

// Arquivo solto fora de uma área que aceita arquivos: o Electron abriria o arquivo na janela
for (const type of ['dragover', 'drop'] as const) {
  window.addEventListener(type, (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
  })
}

// Acesso de depuração (console do DevTools e verificação automática em tests/e2e)
Object.assign(window, { __spacepart: { terminalText, store: useWorkspace } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

// Animações ligadas ou não (Configurações e "efeitos de animação" do Windows)
syncMotionClass()

// Quando o workspace estiver na tela, a janela principal pode aparecer
initWorkspace().finally(() => requestAnimationFrame(() => requestAnimationFrame(() => window.spacepart.app.ready())))
