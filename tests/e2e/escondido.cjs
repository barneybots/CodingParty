// Testes sem atrapalhar quem usa o computador: a janela fica fora da tela, nunca pega o teclado,
// não aparece na barra de tarefas e não toca nem avisa nada. CP_VISIVEL=1 mostra a janela.
const { app, Notification } = require('electron')

app.commandLine.appendSwitch('mute-audio')
Notification.isSupported = () => false

const FAR = -20000
app.on('browser-window-created', (_event, win) => {
  const quiet = win.showInactive.bind(win)
  const place = () => {
    if (win.isDestroyed()) return
    const { width, height } = win.getBounds()
    win.setBounds({ x: FAR, y: FAR, width, height })
  }
  let shown = false
  win.setSkipTaskbar(true)
  win.setFocusable(false)
  place()
  win.show = () => {
    shown = true
    win.webContents.setBackgroundThrottling(false)
    place()
    quiet()
    place()
  }
  win.showInactive = win.show
  const hide = win.hide.bind(win)
  win.hide = () => {
    shown = false
    win.webContents.setBackgroundThrottling(true)
    hide()
  }
  // Para o app, a janela mostrada é a que está em uso
  win.focus = () => {}
  win.isFocused = () => shown
  win.flashFrame = () => {}
  win.setSkipTaskbar = () => {}
})
