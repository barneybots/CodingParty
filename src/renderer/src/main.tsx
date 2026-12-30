import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@xterm/xterm/css/xterm.css'
import './styles/theme.css'
import './styles/dialogs.css'
import './shell/shell.css'
import './i18n'
import './chime'
import { syncMotionClass } from './motion'
import { Shell } from './shell/Shell'
import './shell/tools'
import { openFolder } from './shell/projects'
import { ALONE, usePanes } from './shell/panes'
import { useShell } from './shell/state'
import { initTalkWindow, TalkWindow } from './shell/TalkWindow'
import { useWork } from './shell/work'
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
Object.assign(window, { __spacepart: { terminalText, store: useWorkspace, shell: useShell, panes: usePanes, work: useWork, openFolder } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {ALONE ? <TalkWindow /> : <Shell />}
  </StrictMode>
)

// Animações ligadas ou não (Configurações e "efeitos de animação" do Windows)
syncMotionClass()

// Com a lista de projetos na tela, a janela principal pode aparecer
if (ALONE) void initTalkWindow()
else initWorkspace().finally(() => requestAnimationFrame(() => requestAnimationFrame(() => window.spacepart.app.ready())))
