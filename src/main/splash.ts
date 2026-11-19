import { app, BrowserWindow } from 'electron'
import { CREATOR } from '@shared/ipc'
import { localeOf, t } from '@shared/i18n'
import { getPrefs } from './app-settings'
import { mascotSvg, paletteCss, windowPalette, type WindowPalette } from './window-theme'

// Tela de carregamento: aparece assim que o app abre e some quando a janela principal está
// pronta (workspace carregado). É uma janela própria, sem moldura, com o HTML embutido, nas
// cores do tema escolhido (window-theme.ts).

const MIN_VISIBLE_MS = 1200
const FADE_MS = 260

const splashHtml = (version: string, palette: WindowPalette): string => `<!doctype html>
<html lang="${localeOf()}"><head><meta charset="utf-8"><title>CodingParty</title>
<style>
  ${paletteCss(palette)}
  html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; user-select: none; }
  body { display: grid; place-items: center; font-family: 'Segoe UI Variable Display', 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; }
  .card {
    position: relative;
    width: 400px; height: 280px; box-sizing: border-box; border-radius: 14px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
    background: var(--card);
    border: 1px solid var(--border);
    box-shadow: 0 24px 64px rgba(0, 0, 0, ${palette.light ? '0.16' : '0.5'});
    animation: in 380ms cubic-bezier(.2,.9,.3,1.2);
    transition: opacity ${FADE_MS}ms ease, transform ${FADE_MS}ms ease;
  }
  body.saindo .card { opacity: 0; transform: scale(0.97); }
  svg { width: 84px; height: 84px; }
  .pc { animation: rise 520ms cubic-bezier(.16,1,.3,1) backwards; }
  .hat { animation: drop 620ms cubic-bezier(.34,1.56,.64,1) 260ms backwards; transform-box: fill-box; transform-origin: 30% 100%; }
  .eyes { animation: blink 3.2s ease-in-out 1.2s infinite; transform-box: fill-box; transform-origin: center; }
  .c { animation: pop 700ms cubic-bezier(.16,1,.3,1) backwards; transform-box: fill-box; transform-origin: center; }
  .c1 { animation-delay: 560ms; } .c2 { animation-delay: 620ms; } .c3 { animation-delay: 680ms; } .c4 { animation-delay: 600ms; }
  h1 { margin: 4px 0 0; font-size: 23px; font-weight: 600; letter-spacing: 0.01em; color: var(--text); }
  .sub { color: var(--muted); font-size: 12.5px; }
  .bar { position: relative; width: 200px; height: 3px; margin-top: 12px; border-radius: 3px; background: var(--raised); overflow: hidden; }
  .bar::after {
    content: ''; position: absolute; inset: 0; width: 40%; border-radius: 3px;
    background: linear-gradient(90deg, transparent, var(--accent), transparent);
    animation: sweep 1.15s ease-in-out infinite;
  }
  .status { min-height: 16px; color: var(--muted); font-size: 12px; }
  .creator { position: absolute; left: 16px; bottom: 12px; color: var(--dim); font-size: 10.5px; }
  .creator b { color: var(--muted); font-weight: 600; }
  .version { position: absolute; right: 16px; bottom: 12px; color: var(--dim); font-size: 10.5px; font-family: 'Cascadia Mono', Consolas, monospace; }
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
    ${mascotSvg()}
    <h1>CodingParty</h1>
    <div class="sub">${t('main.splash.tagline')}</div>
    <div class="bar"></div>
    <div class="status" id="status">${t('main.splash.starting')}</div>
    <div class="creator">${t('main.splash.by', { name: `<b>${CREATOR.name}</b>`, site: CREATOR.site })}</div>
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
    this.win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHtml(app.getVersion(), windowPalette(getPrefs())))}`)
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
