import { app, BrowserWindow } from 'electron'
import { localeOf, t } from '@shared/i18n'
import { getPrefs } from './app-settings'
import { mascotSvg, paletteCss, windowPalette, type WindowPalette } from './window-theme'

// Tela de atualização: janela própria, sem moldura, nas cores do tema escolhido (window-theme.ts). Mostra a
// versão nova separada em "Novidades" e "Correções", pergunta se quer atualizar agora e, se sim,
// mostra o download e a instalação na própria janela. A página não tem acesso ao Node: as escolhas
// voltam pelo console ("cp-update:agora" / "cp-update:depois").

export interface UpdateSection {
  kind: 'new' | 'fix' | 'other'
  title: string
  items: string[]
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// "Título curto: explicação" vira o título em destaque e o resto embaixo
function itemHtml(text: string): string {
  const m = /^([^:]{3,48}):\s+(.+)$/s.exec(text)
  return m
    ? `<li><b>${esc(m[1])}</b><span>${esc(m[2].charAt(0).toUpperCase() + m[2].slice(1))}</span></li>`
    : `<li><span class="solo">${esc(text)}</span></li>`
}

const ICONS = {
  new: '<svg viewBox="0 0 24 24"><path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>',
  fix: '<svg viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3.6 17.2a1.6 1.6 0 0 0 2.3 2.3l5.7-5.7a4 4 0 0 0 5.2-5.4l-2.4 2.4-2.2-.5-.5-2.2z"/></svg>',
  other: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16h.01"/></svg>'
}

function pageHtml(o: { version: string; current: string; sections: UpdateSection[]; portable: boolean }, p: WindowPalette): string {
  const sections = o.sections.length
    ? o.sections
        .map(
          (s) => `<section class="${s.kind}">
      <h2><i>${ICONS[s.kind]}</i>${esc(s.title)}<em>${s.items.length}</em></h2>
      <ul>${s.items.map(itemHtml).join('')}</ul></section>`
        )
        .join('')
    : `<p class="empty">${esc(t('main.update.empty'))}</p>`
  const foot = o.portable ? t('main.update.portableNote') : t('main.update.quickNote')
  return `<!doctype html>
<html lang="${localeOf()}"><head><meta charset="utf-8"><title>${esc(t('main.update.windowTitle'))}</title>
<style>
  ${paletteCss(p)}
  html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; user-select: none; }
  body { display: grid; place-items: center; font-family: 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; color: var(--text); }
  .card {
    position: relative; width: 560px; height: 620px; box-sizing: border-box; border-radius: 14px; overflow: hidden;
    display: flex; flex-direction: column;
    background: var(--card); border: 1px solid var(--border);
    box-shadow: 0 24px 64px rgba(0,0,0,${p.light ? '.16' : '.5'});
    animation: in 300ms cubic-bezier(.2,.9,.3,1.1);
  }
  header { position: relative; display: flex; gap: 16px; align-items: center; padding: 24px 28px 20px; border-bottom: 1px solid var(--border); -webkit-app-region: drag; }
  .mascot { flex: none; width: 56px; height: 56px; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 2px 9px; border-radius: 99px; font-size: 11px; font-weight: 600;
    color: var(--muted); background: var(--raised); border: 1px solid var(--border); }
  .pill::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--accent); animation: pulse 1.6s ease-in-out infinite; }
  h1 { margin: 8px 0 2px; font: 600 22px 'Segoe UI Variable Display', 'Segoe UI', sans-serif; }
  .from { color: var(--muted); font-size: 13px; }
  .from code { font-family: 'Cascadia Mono', Consolas, monospace; font-size: 12px; color: var(--text); background: var(--raised); padding: 1px 6px; border-radius: 5px; }
  main { flex: 1; overflow-y: auto; padding: 18px 28px 8px; scrollbar-width: thin; scrollbar-color: var(--border) transparent; }
  main::-webkit-scrollbar { width: 8px; } main::-webkit-scrollbar-thumb { background: var(--border); border-radius: 8px; }
  section { margin-bottom: 20px; animation: rise 360ms cubic-bezier(.16,1,.3,1) backwards; }
  section:nth-child(2) { animation-delay: 80ms; } section:nth-child(3) { animation-delay: 160ms; }
  h2 { display: flex; align-items: center; gap: 10px; margin: 0 0 10px; font-size: 13.5px; font-weight: 600; }
  h2 i { display: grid; place-items: center; width: 26px; height: 26px; border-radius: 7px; color: var(--muted); background: var(--raised); }
  h2 svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
  h2 em { font-style: normal; font-size: 11px; font-weight: 600; padding: 1px 8px; border-radius: 99px; background: var(--raised); color: var(--muted); }
  .new h2 i { color: var(--accent); }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  li { position: relative; padding: 10px 12px 10px 26px; border-radius: 9px; background: var(--bg); border: 1px solid var(--border); font-size: 13px; line-height: 1.45; color: var(--muted); }
  li::before { content: ''; position: absolute; left: 12px; top: 17px; width: 6px; height: 6px; border-radius: 50%; background: var(--dim); }
  .new li::before { background: var(--accent); }
  li b { display: block; color: var(--text); font-weight: 600; margin-bottom: 1px; }
  li .solo { color: var(--text); }
  .empty { color: var(--muted); font-size: 13px; }
  footer { padding: 16px 28px 20px; border-top: 1px solid var(--border); }
  .note { color: var(--dim); font-size: 12px; margin-bottom: 12px; }
  .actions { display: flex; justify-content: flex-end; gap: 10px; }
  button { font: 600 13px 'Segoe UI', sans-serif; border-radius: 8px; padding: 8px 18px; cursor: pointer; border: 1px solid transparent; transition: transform 120ms ease, filter 120ms ease, background 120ms ease; }
  button:active { transform: scale(.97); }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .later { background: transparent; color: var(--text); border-color: var(--border); } .later:hover { background: var(--raised); }
  .now { color: var(--accent-contrast); background: var(--accent); } .now:hover { filter: brightness(1.08); }
  .progress { display: none; }
  body.baixando footer > .actions, body.baixando .note, body.erro footer > .actions, body.erro .note { display: none; }
  body.baixando .progress { display: block; }
  .ptext { display: flex; justify-content: space-between; font-size: 12.5px; color: var(--muted); margin-bottom: 8px; }
  .ptext b { font-family: 'Cascadia Mono', Consolas, monospace; color: var(--text); font-weight: 600; }
  .bar { height: 5px; border-radius: 5px; background: var(--raised); overflow: hidden; }
  .bar div { height: 100%; width: 0; border-radius: 5px; background: var(--accent); transition: width 240ms ease; }
  body.indeterminado .bar div { width: 40%; animation: sweep 1.15s ease-in-out infinite; }
  body.erro .progress { display: none; }
  .error { display: none; } body.erro .error { display: block; }
  .error p { margin: 0 0 12px; font-size: 12.5px; color: var(--danger); line-height: 1.45; }
  @keyframes in { from { opacity: 0; transform: scale(.96); } }
  @keyframes rise { from { opacity: 0; transform: translateY(6px); } }
  @keyframes pulse { 50% { opacity: .35; } }
  @keyframes sweep { from { transform: translateX(-110%); } to { transform: translateX(260%); } }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
</style></head>
<body>
  <div class="card" role="dialog" aria-labelledby="t">
    <header>
      ${mascotSvg('mascot')}
      <div>
        <div class="pill">${esc(t('main.update.newVersion'))}</div>
        <h1 id="t">CodingParty ${esc(o.version)}</h1>
        <div class="from">${esc(t('main.update.from')).replace('{version}', `<code>${esc(o.current)}</code>`)}</div>
      </div>
    </header>
    <main>${sections}</main>
    <footer>
      <div class="note">${esc(foot)}</div>
      <div class="actions">
        <button class="later" id="later">${esc(t('main.update.later'))}</button>
        <button class="now" id="now" autofocus>${esc(o.portable ? t('main.update.openPage') : t('main.update.now'))}</button>
      </div>
      <div class="progress"><div class="ptext"><span id="ptext">${esc(t('main.update.downloading'))}</span><b id="pct"></b></div><div class="bar"><div id="fill"></div></div></div>
      <div class="error"><p id="etext"></p><div class="actions"><button class="now" id="cont">${esc(t('main.update.continue'))}</button></div></div>
    </footer>
  </div>
  <script>
    const say = (c) => console.log('cp-update:' + c)
    document.getElementById('now').onclick = () => say('agora')
    document.getElementById('later').onclick = () => say('depois')
    document.getElementById('cont').onclick = () => say('continuar')
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.body.className) say('depois') })
    window.setProgress = (text, pct) => {
      document.body.className = 'baixando' + (pct == null ? ' indeterminado' : '')
      document.getElementById('ptext').textContent = text
      document.getElementById('pct').textContent = pct == null ? '' : pct + '%'
      if (pct != null) document.getElementById('fill').style.width = pct + '%'
    }
    window.setError = (text) => { document.body.className = 'erro'; document.getElementById('etext').textContent = text; document.getElementById('cont').focus() }
  </script>
</body></html>`
}

export class UpdateWindow {
  private win: BrowserWindow
  private listeners = new Set<(choice: string) => void>()

  constructor(o: { version: string; current: string; sections: UpdateSection[]; portable: boolean; parent?: BrowserWindow | null }) {
    const parent = o.parent && !o.parent.isDestroyed() ? o.parent : undefined
    this.win = new BrowserWindow({
      width: 600,
      height: 660,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      show: false,
      center: true,
      parent,
      modal: Boolean(parent?.isVisible()),
      backgroundColor: '#00000000',
      title: t('main.update.windowTitle'),
      icon: app.isPackaged ? undefined : `${__dirname}/../../build/icon.png`,
      webPreferences: { sandbox: true, contextIsolation: true }
    })
    this.win.webContents.on('console-message', (...args: unknown[]) => {
      const details = args[0] as { message?: string }
      const message = String(details?.message ?? args[2] ?? '')
      if (message.startsWith('cp-update:')) for (const fn of this.listeners) fn(message.slice(10))
    })
    // Fechar a janela por fora (Alt+F4) vale como "Depois"
    this.win.on('closed', () => {
      for (const fn of this.listeners) fn('depois')
    })
    this.win.once('ready-to-show', () => this.win.show())
    this.win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(pageHtml(o, windowPalette(getPrefs())))}`)
  }

  // Espera um dos botões
  next(): Promise<string> {
    return new Promise((resolve) => {
      const fn = (choice: string): void => {
        this.listeners.delete(fn)
        resolve(choice)
      }
      this.listeners.add(fn)
    })
  }

  private run(js: string): void {
    if (!this.win.isDestroyed()) this.win.webContents.executeJavaScript(js).catch(() => undefined)
  }

  progress(text: string, percent?: number): void {
    this.run(`window.setProgress(${JSON.stringify(text)}, ${percent == null ? 'null' : Math.round(percent)})`)
  }

  error(text: string): void {
    this.run(`window.setError(${JSON.stringify(text)})`)
  }

  close(): void {
    this.listeners.clear()
    if (!this.win.isDestroyed()) this.win.destroy()
  }
}
