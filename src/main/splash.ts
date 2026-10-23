import { app, BrowserWindow } from 'electron'

// Tela de carregamento: aparece assim que o app abre e some quando a janela principal está
// pronta (workspace carregado). É uma janela própria, sem moldura, com o HTML embutido.

const MIN_VISIBLE_MS = 1200
const FADE_MS = 260

const splashHtml = (version: string): string => `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>SpacePart</title>
<style>
  html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; user-select: none; }
  body { display: grid; place-items: center; font-family: 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; }
  .card {
    position: relative;
    width: 400px; height: 280px; box-sizing: border-box; border-radius: 22px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
    background:
      radial-gradient(circle at 50% 28%, rgba(168, 85, 247, 0.22), transparent 60%),
      radial-gradient(circle at 80% 100%, rgba(34, 229, 255, 0.12), transparent 55%),
      #0b0b16;
    border: 1px solid rgba(168, 85, 247, 0.35);
    box-shadow: 0 0 0 1px rgba(34, 229, 255, 0.08) inset;
    animation: in 380ms cubic-bezier(.2,.9,.3,1.2);
    transition: opacity ${FADE_MS}ms ease, transform ${FADE_MS}ms ease;
  }
  body.saindo .card { opacity: 0; transform: scale(0.97); }
  svg { width: 104px; height: 104px; filter: drop-shadow(0 0 16px rgba(168, 85, 247, 0.55)); }
  .planet { animation: pulse 2.4s ease-in-out infinite; transform-origin: 32px 32px; }
  h1 {
    margin: 4px 0 0; font-size: 26px; font-weight: 700; letter-spacing: 0.02em;
    background: linear-gradient(90deg, #22e5ff, #a855f7, #ff2bd6); -webkit-background-clip: text; color: transparent;
  }
  .sub { color: #8b8ba7; font-size: 12.5px; }
  .bar { position: relative; width: 220px; height: 3px; margin-top: 12px; border-radius: 3px; background: #1b1b2e; overflow: hidden; }
  .bar::after {
    content: ''; position: absolute; inset: 0; width: 40%; border-radius: 3px;
    background: linear-gradient(90deg, transparent, #22e5ff, #a855f7, transparent);
    animation: sweep 1.15s ease-in-out infinite;
  }
  .status { min-height: 16px; color: #c9c9de; font-size: 12px; }
  .version { position: absolute; right: 16px; bottom: 12px; color: #5a5a78; font-size: 10.5px; font-family: 'Cascadia Mono', Consolas, monospace; }
  @keyframes sweep { from { transform: translateX(-110%); } to { transform: translateX(260%); } }
  @keyframes pulse { 50% { transform: scale(1.05); } }
  @keyframes in { from { opacity: 0; transform: scale(0.94); } }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
</style></head>
<body>
  <div class="card">
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22e5ff"/><stop offset="1" stop-color="#a855f7"/></linearGradient>
        <linearGradient id="r" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff2bd6"/><stop offset="1" stop-color="#22e5ff"/></linearGradient>
      </defs>
      <g transform="rotate(-25 32 32)"><path d="M8 32a24 7.5 0 0 1 48 0" fill="none" stroke="url(#r)" stroke-width="3"/></g>
      <circle class="planet" cx="32" cy="32" r="14" fill="url(#p)"/>
      <g transform="rotate(-25 32 32)">
        <path d="M56 32a24 7.5 0 0 1-48 0" fill="none" stroke="url(#r)" stroke-width="3"/>
        <!-- satélites orbitando o anel -->
        <circle r="3.2" fill="#ff2bd6"><animateMotion dur="3.2s" repeatCount="indefinite" path="M8 32a24 7.5 0 1 0 48 0a24 7.5 0 1 0-48 0"/></circle>
        <circle r="3.2" fill="#22e5ff"><animateMotion dur="3.2s" begin="-1.6s" repeatCount="indefinite" path="M8 32a24 7.5 0 1 0 48 0a24 7.5 0 1 0-48 0"/></circle>
      </g>
    </svg>
    <h1>SpacePart</h1>
    <div class="sub">Canvas para orquestrar agentes de IA</div>
    <div class="bar"></div>
    <div class="status" id="status">Iniciando…</div>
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
