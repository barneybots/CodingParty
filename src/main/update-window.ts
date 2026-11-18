import { app, BrowserWindow } from 'electron'

// Tela de atualização: janela própria, sem moldura, no visual da tela de carregamento. Mostra a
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

function pageHtml(o: { version: string; current: string; sections: UpdateSection[]; portable: boolean }): string {
  const sections = o.sections.length
    ? o.sections
        .map(
          (s) => `<section class="${s.kind}">
      <h2><i>${ICONS[s.kind]}</i>${esc(s.title)}<em>${s.items.length}</em></h2>
      <ul>${s.items.map(itemHtml).join('')}</ul></section>`
        )
        .join('')
    : '<p class="empty">Melhorias e correções.</p>'
  const foot = o.portable
    ? 'A versão portátil não se atualiza sozinha: baixe a nova na página de versões.'
    : 'Leva menos de um minuto e o app reabre sozinho.'
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Atualização do CodingParty</title>
<style>
  html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; user-select: none; }
  body { display: grid; place-items: center; font-family: 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; color: #ededef; }
  .card {
    position: relative; width: 560px; height: 620px; box-sizing: border-box; border-radius: 16px; overflow: hidden;
    display: flex; flex-direction: column;
    background: radial-gradient(120% 60% at 50% 0%, #2b1752 0%, #170e2d 50%, #100a22 100%);
    border: 1px solid #3a2a5e; box-shadow: 0 24px 64px rgba(0,0,0,.6);
    animation: in 380ms cubic-bezier(.2,.9,.3,1.2);
  }
  header { position: relative; padding: 26px 28px 20px; -webkit-app-region: drag; }
  header::after { content: ''; position: absolute; left: 28px; right: 28px; bottom: 0; height: 1px; background: linear-gradient(90deg, #ff4fa3aa, #ffd23f66, transparent); }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 99px; font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase;
    color: #ffd23f; background: #ffd23f14; border: 1px solid #ffd23f40; }
  .pill::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: #ffd23f; box-shadow: 0 0 8px #ffd23f; animation: pulse 1.6s ease-in-out infinite; }
  h1 { margin: 12px 0 4px; font: 600 26px 'Segoe UI Variable Display', 'Segoe UI', sans-serif; letter-spacing: .005em; }
  h1 span { background: linear-gradient(90deg, #ff6fb5, #ffd23f); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .from { color: #a99fc4; font-size: 13px; }
  .from code { font-family: 'Cascadia Mono', Consolas, monospace; font-size: 12px; color: #c9c3e0; background: #ffffff0d; padding: 1px 6px; border-radius: 5px; }
  .hat { position: absolute; right: 26px; top: 22px; width: 64px; height: 64px; animation: bob 3.4s ease-in-out infinite; }
  main { flex: 1; overflow-y: auto; padding: 18px 28px 8px; scrollbar-width: thin; scrollbar-color: #3a2a5e transparent; }
  main::-webkit-scrollbar { width: 8px; } main::-webkit-scrollbar-thumb { background: #3a2a5e; border-radius: 8px; }
  section { margin-bottom: 20px; animation: rise 420ms cubic-bezier(.16,1,.3,1) backwards; }
  section:nth-child(2) { animation-delay: 90ms; } section:nth-child(3) { animation-delay: 180ms; }
  h2 { display: flex; align-items: center; gap: 10px; margin: 0 0 10px; font-size: 14px; font-weight: 600; }
  h2 i { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; }
  h2 svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; }
  h2 em { font-style: normal; font-size: 11px; font-weight: 600; padding: 1px 8px; border-radius: 99px; background: #ffffff0f; color: #a99fc4; }
  .new h2 i { color: #ff6fb5; background: #ff4fa31f; } .new li::before { background: #ff6fb5; }
  .fix h2 i { color: #5ce8ff; background: #5ce8ff1a; } .fix li::before { background: #5ce8ff; }
  .other h2 i { color: #9b8afb; background: #9b8afb1f; } .other li::before { background: #9b8afb; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  li { position: relative; padding: 10px 12px 10px 26px; border-radius: 10px; background: #ffffff08; border: 1px solid #ffffff0d; font-size: 13px; line-height: 1.45; color: #c4bcd9; }
  li::before { content: ''; position: absolute; left: 12px; top: 17px; width: 6px; height: 6px; border-radius: 50%; }
  li b { display: block; color: #ededef; font-weight: 600; margin-bottom: 1px; }
  li .solo { color: #dcd6ea; }
  .empty { color: #a99fc4; font-size: 13px; }
  footer { padding: 16px 28px 20px; border-top: 1px solid #ffffff10; background: #0d081c99; }
  .note { color: #8f87a8; font-size: 12px; margin-bottom: 12px; }
  .actions { display: flex; justify-content: flex-end; gap: 10px; }
  button { font: 600 13px 'Segoe UI', sans-serif; border-radius: 9px; padding: 9px 18px; cursor: pointer; border: 1px solid transparent; transition: transform 120ms ease, filter 120ms ease, background 120ms ease; }
  button:active { transform: scale(.97); }
  button:focus-visible { outline: 2px solid #ffd23f; outline-offset: 2px; }
  .later { background: transparent; color: #c4bcd9; border-color: #ffffff1f; } .later:hover { background: #ffffff0d; }
  .now { color: #1a0f2e; background: linear-gradient(90deg, #ff6fb5, #ffd23f); box-shadow: 0 6px 20px #ff4fa340; } .now:hover { filter: brightness(1.08); }
  .progress { display: none; }
  body.baixando footer > .actions, body.baixando .note, body.erro footer > .actions, body.erro .note { display: none; }
  body.baixando .progress { display: block; }
  .ptext { display: flex; justify-content: space-between; font-size: 12.5px; color: #c4bcd9; margin-bottom: 8px; }
  .ptext b { font-family: 'Cascadia Mono', Consolas, monospace; color: #ffd23f; font-weight: 600; }
  .bar { height: 6px; border-radius: 6px; background: #2a1f44; overflow: hidden; }
  .bar div { height: 100%; width: 0; border-radius: 6px; background: linear-gradient(90deg, #ff4fa3, #ffd23f); transition: width 240ms ease; }
  body.indeterminado .bar div { width: 40%; animation: sweep 1.15s ease-in-out infinite; }
  body.erro .progress { display: none; }
  .error { display: none; } body.erro .error { display: block; }
  .error p { margin: 0 0 12px; font-size: 12.5px; color: #ffb4b4; line-height: 1.45; }
  @keyframes in { from { opacity: 0; transform: scale(.95); } }
  @keyframes rise { from { opacity: 0; transform: translateY(8px); } }
  @keyframes pulse { 50% { opacity: .35; } }
  @keyframes bob { 50% { transform: translateY(-4px) rotate(-3deg); } }
  @keyframes sweep { from { transform: translateX(-110%); } to { transform: translateX(260%); } }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
</style></head>
<body>
  <div class="card" role="dialog" aria-labelledby="t">
    <header>
      <div class="pill">Nova versão</div>
      <h1 id="t">CodingParty <span>${esc(o.version)}</span></h1>
      <div class="from">Você está na <code>${esc(o.current)}</code>. Veja o que muda:</div>
      <svg class="hat" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="8" cy="20" r="2" fill="#ffd23f"/><circle cx="58" cy="44" r="1.8" fill="#5ce8ff"/><circle cx="12" cy="50" r="1.5" fill="#ff6fb5"/>
        <path d="M34 6L18 50l34-6z" fill="#ff4fa3"/>
        <path d="M30.4 16l8.7-1.4 1.6 5.6-12.6 2zM25.8 28.6l13.8-2.2 1.7 5.7-17.9 2.9z" fill="#ffd23f"/>
        <circle cx="34" cy="6" r="4.4" fill="#fff6c8"/>
      </svg>
    </header>
    <main>${sections}</main>
    <footer>
      <div class="note">${esc(foot)}</div>
      <div class="actions">
        <button class="later" id="later">Depois</button>
        <button class="now" id="now" autofocus>${o.portable ? 'Abrir a página' : 'Atualizar agora'}</button>
      </div>
      <div class="progress"><div class="ptext"><span id="ptext">Baixando a atualização…</span><b id="pct"></b></div><div class="bar"><div id="fill"></div></div></div>
      <div class="error"><p id="etext"></p><div class="actions"><button class="now" id="cont">Continuar na versão atual</button></div></div>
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
      title: 'Atualização do CodingParty',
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
    this.win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(pageHtml(o))}`)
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
