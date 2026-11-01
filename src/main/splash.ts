import { app, BrowserWindow } from 'electron'
import { CREATOR } from '@shared/ipc'

// Tela de carregamento: aparece assim que o app abre e some quando a janela principal está
// pronta (workspace carregado). É uma janela própria, sem moldura, com o HTML embutido.

const MIN_VISIBLE_MS = 1200
const FADE_MS = 260

const splashHtml = (version: string): string => `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>SpacePart</title>
<style>
  html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; user-select: none; }
  body { display: grid; place-items: center; font-family: 'Segoe UI Variable Display', 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; }
  .card {
    position: relative;
    width: 400px; height: 280px; box-sizing: border-box; border-radius: 14px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
    background: radial-gradient(120% 90% at 50% 0%, #1d1b26 0%, #111115 55%, #0c0c0d 100%);
    border: 1px solid #2b2b2f;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
    animation: in 380ms cubic-bezier(.2,.9,.3,1.2);
    transition: opacity ${FADE_MS}ms ease, transform ${FADE_MS}ms ease;
  }
  body.saindo .card { opacity: 0; transform: scale(0.97); }
  svg { width: 88px; height: 88px; }
  .pane { animation: pane 520ms cubic-bezier(.16,1,.3,1) backwards; transform-box: fill-box; transform-origin: center; }
  .p2 { animation-delay: 90ms; } .p3 { animation-delay: 180ms; }
  .dot { animation: pulse 1.6s ease-in-out 700ms infinite; transform-box: fill-box; transform-origin: center; }
  h1 {
    margin: 4px 0 0; font-size: 24px; font-weight: 600; letter-spacing: 0.01em; color: #ededef;
  }
  .sub { color: #a1a1a9; font-size: 12.5px; }
  .bar { position: relative; width: 220px; height: 3px; margin-top: 12px; border-radius: 3px; background: #1f1f22; overflow: hidden; }
  .bar::after {
    content: ''; position: absolute; inset: 0; width: 40%; border-radius: 3px;
    background: linear-gradient(90deg, transparent, #ededef, transparent);
    animation: sweep 1.15s ease-in-out infinite;
  }
  .status { min-height: 16px; color: #a1a1a9; font-size: 12px; }
  .creator { position: absolute; left: 16px; bottom: 12px; color: #6a6a72; font-size: 10.5px; }
  .creator b { color: #a1a1a9; font-weight: 600; }
  .version { position: absolute; right: 16px; bottom: 12px; color: #6a6a72; font-size: 10.5px; font-family: 'Cascadia Mono', Consolas, monospace; }
  @keyframes sweep { from { transform: translateX(-110%); } to { transform: translateX(260%); } }
  @keyframes pulse { 50% { transform: scale(1.35); opacity: 0.75; } }
  @keyframes pane { from { opacity: 0; transform: translateY(6px) scale(0.9); } }
  @keyframes in { from { opacity: 0; transform: scale(0.94); } }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
</style></head>
<body>
  <div class="card">
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22e5ff"/>
        </linearGradient>
      </defs>
      <!-- os painéis chegam um de cada vez; o ponto de estado pulsa -->
      <g class="pane p1"><rect x="9" y="11" width="22" height="42" rx="4.5" fill="url(#g)"/>
        <path d="M15 26l6 6-6 6M23.5 39H27" fill="none" stroke="#101018" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></g>
      <rect class="pane p2" x="35" y="11" width="20" height="18" rx="4.5" fill="#ececf2"/>
      <g class="pane p3"><rect x="36.2" y="34.2" width="17.6" height="17.6" rx="3.3" fill="none" stroke="#6fe9ff" stroke-width="2.4"/>
        <circle class="dot" cx="45" cy="43" r="3.6" fill="#ff2bd6"/></g>
    </svg>
    <h1>SpacePart</h1>
    <div class="sub">Canvas para orquestrar agentes de IA</div>
    <div class="bar"></div>
    <div class="status" id="status">Iniciando…</div>
    <div class="creator">por <b>${CREATOR.name}</b> · ${CREATOR.site}</div>
    <div class="version">v${version}</div>
  </div>
  <script>window.setStatus = (t) => { document.getElementById('status').textContent = t }</script>
</body></html>`

export class Splash {
  private win: BrowserWindow | null
  private shownAt = Date.now()

  constructor() {
    this.win = new BrowserWindow({
      width: 440,
      height: 320,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      skipTaskbar: false,
      show: false,
      center: true,
      backgroundColor: '#00000000',
      title: 'SpacePart',
      icon: app.isPackaged ? undefined : `${__dirname}/../../build/icon.png`,
      webPreferences: { sandbox: true, contextIsolation: true }
    })
    this.win.once('ready-to-show', () => {
      this.shownAt = Date.now()
      this.win?.show()
    })
    this.win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHtml(app.getVersion()))}`)
  }

  // Janela da tela de carregamento (para a pergunta de atualização aparecer em cima dela)
  get window(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null
  }

  status(text: string): void {
    if (!this.win || this.win.isDestroyed()) return
    this.win.webContents.executeJavaScript(`window.setStatus && window.setStatus(${JSON.stringify(text)})`).catch(() => undefined)
  }

  // Espera o tempo mínimo (para não piscar), esmaece e fecha. Chama onHidden quando a
  // janela principal já pode aparecer.
  close(onHidden: () => void): void {
    const win = this.win
    this.win = null
    if (!win || win.isDestroyed()) return onHidden()
    const wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - this.shownAt))
    setTimeout(() => {
      onHidden()
      win.webContents.executeJavaScript(`document.body.classList.add('saindo')`).catch(() => undefined)
      setTimeout(() => {
        if (!win.isDestroyed()) win.destroy()
      }, FADE_MS)
    }, wait)
  }
}
