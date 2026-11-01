import { app, BrowserWindow } from 'electron'
import { CREATOR } from '@shared/ipc'

// Tela de carregamento: aparece assim que o app abre e some quando a janela principal está
// pronta (workspace carregado). É uma janela própria, sem moldura, com o HTML embutido.

const MIN_VISIBLE_MS = 1200
const FADE_MS = 260

const splashHtml = (version: string): string => `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>CodingParty</title>
<style>
  html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; user-select: none; }
  body { display: grid; place-items: center; font-family: 'Segoe UI Variable Display', 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; }
  .card {
    position: relative;
    width: 400px; height: 280px; box-sizing: border-box; border-radius: 14px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
    background: radial-gradient(120% 90% at 50% 0%, #2b1752 0%, #170e2d 55%, #100a22 100%);
    border: 1px solid #3a2a5e;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
    animation: in 380ms cubic-bezier(.2,.9,.3,1.2);
    transition: opacity ${FADE_MS}ms ease, transform ${FADE_MS}ms ease;
  }
  body.saindo .card { opacity: 0; transform: scale(0.97); }
  svg { width: 88px; height: 88px; }
  .pc { animation: rise 520ms cubic-bezier(.16,1,.3,1) backwards; }
  .hat { animation: drop 620ms cubic-bezier(.34,1.56,.64,1) 260ms backwards; transform-box: fill-box; transform-origin: 30% 100%; }
  .eyes { animation: blink 3.2s ease-in-out 1.2s infinite; transform-box: fill-box; transform-origin: center; }
  .c { animation: pop 700ms cubic-bezier(.16,1,.3,1) backwards; transform-box: fill-box; transform-origin: center; }
  .c1 { animation-delay: 560ms; } .c2 { animation-delay: 620ms; } .c3 { animation-delay: 680ms; } .c4 { animation-delay: 600ms; } .c5 { animation-delay: 720ms; }
  h1 {
    margin: 4px 0 0; font-size: 24px; font-weight: 600; letter-spacing: 0.01em; color: #ededef;
  }
  .sub { color: #b4aacd; font-size: 12.5px; }
  .bar { position: relative; width: 220px; height: 3px; margin-top: 12px; border-radius: 3px; background: #2a1f44; overflow: hidden; }
  .bar::after {
    content: ''; position: absolute; inset: 0; width: 40%; border-radius: 3px;
    background: linear-gradient(90deg, transparent, #ff4fa3, #ffd23f, transparent);
    animation: sweep 1.15s ease-in-out infinite;
  }
  .status { min-height: 16px; color: #a1a1a9; font-size: 12px; }
  .creator { position: absolute; left: 16px; bottom: 12px; color: #6a6a72; font-size: 10.5px; }
  .creator b { color: #a1a1a9; font-weight: 600; }
  .version { position: absolute; right: 16px; bottom: 12px; color: #6a6a72; font-size: 10.5px; font-family: 'Cascadia Mono', Consolas, monospace; }
  @keyframes sweep { from { transform: translateX(-110%); } to { transform: translateX(260%); } }
  @keyframes rise { from { opacity: 0; transform: translateY(8px); } }
  @keyframes drop { from { opacity: 0; transform: translateY(-14px) rotate(-18deg); } }
  @keyframes blink { 0%, 92%, 100% { transform: scaleY(1); } 96% { transform: scaleY(0.2); } }
  @keyframes pop { 0% { opacity: 0; transform: scale(0); } 60% { transform: scale(1.5); } }
  @keyframes in { from { opacity: 0; transform: scale(0.94); } }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
</style></head>
<body>
  <div class="card">
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <defs><clipPath id="hat"><path d="M43 3.5L31.5 25.5L50.5 22.8z"/></clipPath></defs>
      <!-- confetes estouram, o monitor sobe, o chapéu cai na cabeça e o rosto pisca -->
      <g class="confetti">
        <circle class="c c1" cx="8" cy="14" r="1.9" fill="#ffd23f"/><circle class="c c2" cx="57" cy="18" r="1.6" fill="#5ce8ff"/>
        <circle class="c c3" cx="6" cy="37" r="1.4" fill="#ff6fb5"/><circle class="c c4" cx="58.5" cy="43" r="1.9" fill="#ffd23f"/>
        <circle class="c c5" cx="15" cy="6.5" r="1.3" fill="#9b8afb"/>
      </g>
      <g class="pc">
        <rect x="28" y="50" width="8" height="6" rx="1" fill="#c9c3e0"/><rect x="21" y="55" width="22" height="4" rx="2" fill="#c9c3e0"/>
        <rect x="9" y="23" width="46" height="28" rx="6" fill="#f1eefa"/><rect x="13.5" y="27" width="37" height="19.5" rx="3.5" fill="#150f2c"/>
        <g class="face" fill="none" stroke="#5ce8ff" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round">
          <path class="eyes" d="M20.5 36.5l3-3.3 3 3.3M37.5 36.5l3-3.3 3 3.3"/><path d="M27.4 38.4a4.6 4.6 0 0 0 9.2 0"/>
        </g>
        <circle cx="18.5" cy="41" r="2" fill="#ff6fb5" opacity=".7"/><circle cx="45.5" cy="41" r="2" fill="#ff6fb5" opacity=".7"/>
      </g>
      <g class="hat">
        <g clip-path="url(#hat)"><path d="M43 3.5L31.5 25.5L50.5 22.8z" fill="#ff4fa3"/>
          <g transform="rotate(5.53 43 3.5)" fill="#ffd23f"><rect x="20" y="8.1" width="46" height="4.6"/><rect x="20" y="17.3" width="46" height="4.6"/></g></g>
        <circle cx="43" cy="3.5" r="3.4" fill="#fff6c8"/>
      </g>
    </svg>
    <h1>CodingParty</h1>
    <div class="sub">Sua equipe de agentes de IA, toda junta num canvas</div>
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
      title: 'CodingParty',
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
