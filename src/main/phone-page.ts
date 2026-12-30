import { t, type Key } from '@shared/i18n'

// Página do celular (servida por phone.ts). Sem bibliotecas: o navegador só libera o crypto.subtle
// em HTTPS, então o SHA-256 e o HMAC que assinam cada pedido estão aqui em JavaScript puro.
// O segredo vem no QR depois do "#" (nunca vai pela rede) e fica guardado no celular.
// Os textos vêm de phonePage(), no idioma do app: __CP_LANG__ e __CP_LOADING__ no HTML e o objeto L
// (var L = {};) no script. PHONE_PAGE é o modelo, sem os textos.

const PAGE_TEXTS = {
  loading: 'backend.phonePage.loading',
  error: 'backend.phonePage.error',
  needsYou: 'backend.phonePage.needsYou',
  draft: 'backend.phonePage.draft',
  blocked: 'backend.phonePage.blocked',
  uncertain: 'backend.phonePage.uncertain',
  returned: 'backend.phonePage.returned',
  review: 'backend.phonePage.review',
  integration: 'backend.phonePage.integration',
  progress: 'backend.phonePage.progress',
  completed: 'backend.phonePage.completed',
  testRunning: 'backend.phonePage.testRunning',
  testPass: 'backend.phonePage.testPass',
  testFail: 'backend.phonePage.testFail',
  testInterrupted: 'backend.phonePage.testInterrupted',
  working: 'backend.phonePage.working',
  waiting: 'backend.phonePage.waiting',
  done: 'backend.phonePage.done',
  idle: 'backend.phonePage.idle',
  workCenter: 'backend.phonePage.workCenter',
  viewDelivery: 'backend.phonePage.viewDelivery',
  viewAgent: 'backend.phonePage.viewAgent',
  empty: 'backend.phonePage.empty',
  loadingChanges: 'backend.phonePage.loadingChanges',
  test: 'backend.phonePage.test',
  testPending: 'backend.phonePage.testPending',
  noTestCommand: 'backend.phonePage.noTestCommand',
  noDiff: 'backend.phonePage.noDiff',
  truncated: 'backend.phonePage.truncated',
  approve: 'backend.phonePage.approve',
  confirmApprove: 'backend.phonePage.confirmApprove',
  loadingScreen: 'backend.phonePage.loadingScreen',
  interrupt: 'backend.phonePage.interrupt',
  confirmInterrupt: 'backend.phonePage.confirmInterrupt',
  messageFor: 'backend.phonePage.messageFor',
  send: 'backend.phonePage.send',
  emptyScreen: 'backend.phonePage.emptyScreen',
  openQr: 'backend.phonePage.openQr',
  asks: 'backend.phonePage.asks',
  wantsTo: 'backend.phonePage.wantsTo',
  plan: 'backend.phonePage.plan',
  allow: 'backend.phonePage.allow',
  deny: 'backend.phonePage.deny',
  why: 'backend.phonePage.why',
  other: 'backend.phonePage.other',
  answer: 'backend.phonePage.answer',
  onComputer: 'backend.phonePage.onComputer'
} satisfies Record<string, Key>

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// A página pronta, com os textos no idioma atual do app
export function phonePage(): string {
  const texts = Object.fromEntries(Object.entries(PAGE_TEXTS).map(([name, key]) => [name, t(key)]))
  // Dentro do <script>: o "<" escapado impede um "</script>" no meio do texto
  const json = JSON.stringify(texts).replace(/</g, '\\u003c')
  return PHONE_PAGE.replace('__CP_LANG__', () => escapeHtml(t('backend.phonePage.htmlLang')))
    .replace('__CP_LOADING__', () => escapeHtml(texts.loading))
    .replace('var L = {};', () => 'var L = ' + json + ';')
}

export const PHONE_PAGE = String.raw`<!doctype html>
<html lang="__CP_LANG__">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#111113">
<title>CodingParty</title>
<style>
:root { color-scheme: dark; --bg: #111113; --panel: #1a1a1d; --line: #2a2a2e; --text: #ececee; --muted: #9a9aa2; --accent: #e5484d; --ok: #3fb27f; --warn: #f0a33a; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
header { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 10px; padding: 12px 16px; background: var(--bg); border-bottom: 1px solid var(--line); }
header h1 { flex: 1; margin: 0; font-size: 16px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
button { font: inherit; color: var(--text); background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 9px 12px; }
button:active { background: #26262a; }
.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
main { padding: 12px 16px 24px; }
.ws { margin: 14px 0 6px; color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: .06em; }
.agent { display: flex; align-items: center; gap: 10px; width: 100%; margin-bottom: 8px; padding: 12px; text-align: left; }
.dot { flex: none; width: 10px; height: 10px; border-radius: 50%; background: #55555c; }
.dot.working { background: var(--ok); }
.dot.waiting { background: var(--warn); }
.dot.done { background: #8fa3cf; }
.agent .name { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.agent .state { color: var(--muted); font-size: 13px; white-space: nowrap; }
pre { margin: 0; padding: 10px; min-height: 40vh; max-height: 58vh; overflow: auto; background: #0b0b0c; border: 1px solid var(--line); border-radius: 10px; font: 11.5px/1.35 ui-monospace, "Cascadia Mono", Consolas, monospace; white-space: pre-wrap; word-break: break-word; }
.keys { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; }
.keys button { flex: 1 0 auto; padding: 8px 10px; font-size: 13px; }
textarea { width: 100%; min-height: 76px; padding: 10px; color: var(--text); background: var(--panel); border: 1px solid var(--line); border-radius: 10px; font: inherit; resize: vertical; }
.row { display: flex; gap: 8px; margin-top: 8px; }
.row .primary { flex: 1; }
.note { color: var(--muted); font-size: 13px; }
.error { color: var(--accent); font-size: 13px; margin: 8px 0; }
.task { margin-bottom: 8px; padding: 12px; border: 1px solid var(--line); border-radius: 10px; overflow-wrap: anywhere; }
.task p { margin: 4px 0; }
.ask { border-color: var(--warn); }
.ask pre { min-height: 0; max-height: 40vh; margin: 8px 0; }
.ask fieldset { margin: 8px 0; padding: 0; border: 0; }
.ask legend { padding: 0; font-weight: 600; }
.ask label { display: flex; gap: 10px; padding: 8px 0; }
.ask input[type="text"] { width: 100%; padding: 9px 10px; color: var(--text); background: var(--panel); border: 1px solid var(--line); border-radius: 10px; font: inherit; }
.row button { flex: 1; }
.empty { padding: 32px 8px; color: var(--muted); text-align: center; }
</style>
</head>
<body>
<header><button id="back" hidden>‹</button><h1 id="title">CodingParty</h1><span id="sub" class="note"></span></header>
<main id="main"><p class="empty">__CP_LOADING__</p></main>
<script>
(function () {
  'use strict';
  var L = {};
  function f(text, vars) { return text.replace(/\{(\w+)\}/g, function (all, k) { return k in vars ? String(vars[k]) : all; }); }
  // ---------- SHA-256 e HMAC (FIPS 180-4 / RFC 2104) ----------
  var K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
  function sha256(msg) {
    var len = msg.length, total = ((len + 9 + 63) >> 6) << 6, buf = new Uint8Array(total);
    buf.set(msg); buf[len] = 0x80;
    var view = new DataView(buf.buffer), bits = len * 8;
    view.setUint32(total - 4, bits >>> 0); view.setUint32(total - 8, Math.floor(bits / 4294967296));
    var h = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
    var w = new Uint32Array(64);
    for (var o = 0; o < total; o += 64) {
      for (var i = 0; i < 16; i++) w[i] = view.getUint32(o + i * 4);
      for (i = 16; i < 64; i++) {
        var a15 = w[i - 15], a2 = w[i - 2];
        w[i] = (w[i - 16] + (rotr(a15, 7) ^ rotr(a15, 18) ^ (a15 >>> 3)) + w[i - 7] + (rotr(a2, 17) ^ rotr(a2, 19) ^ (a2 >>> 10))) >>> 0;
      }
      var A = h[0], B = h[1], C = h[2], D = h[3], E = h[4], F = h[5], G = h[6], H = h[7];
      for (i = 0; i < 64; i++) {
        var t1 = (H + (rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25)) + ((E & F) ^ (~E & G)) + K[i] + w[i]) >>> 0;
        var t2 = ((rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22)) + ((A & B) ^ (A & C) ^ (B & C))) >>> 0;
        H = G; G = F; F = E; E = (D + t1) >>> 0; D = C; C = B; B = A; A = (t1 + t2) >>> 0;
      }
      h[0] += A; h[1] += B; h[2] += C; h[3] += D; h[4] += E; h[5] += F; h[6] += G; h[7] += H;
    }
    var out = new Uint8Array(32), ov = new DataView(out.buffer);
    for (i = 0; i < 8; i++) ov.setUint32(i * 4, h[i]);
    return out;
  }
  function concat(a, b) { var c = new Uint8Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; }
  function hmac(key, msg) {
    if (key.length > 64) key = sha256(key);
    var k = new Uint8Array(64); k.set(key);
    var ipad = new Uint8Array(64), opad = new Uint8Array(64);
    for (var i = 0; i < 64; i++) { ipad[i] = k[i] ^ 0x36; opad[i] = k[i] ^ 0x5c; }
    return sha256(concat(opad, sha256(concat(ipad, msg))));
  }
  function hex(bytes) { var s = ''; for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16); return s; }
  function unhex(s) { var b = new Uint8Array(s.length / 2); for (var i = 0; i < b.length; i++) b[i] = parseInt(s.substr(i * 2, 2), 16); return b; }
  function randomHex(n) { var b = new Uint8Array(n); crypto.getRandomValues(b); return hex(b); }
  window.__cpSelfTest = function (keyHex, msg) { return hex(hmac(unhex(keyHex), new TextEncoder().encode(msg))); };

  // ---------- Pareamento ----------
  var STORE = 'codingparty-dispositivo';
  var credentialPattern = /^[0-9a-f]{24}\.[0-9a-f]{64}$/;
  var fromLink = location.hash.slice(1), credential = '';
  if (credentialPattern.test(fromLink)) {
    credential = fromLink;
    try { localStorage.setItem(STORE, credential); } catch (e) {}
    history.replaceState(null, '', location.pathname);
  } else {
    try { credential = localStorage.getItem(STORE) || ''; } catch (e) {}
  }
  var device = credential.split('.')[0], secret = credential.split('.')[1];

  function api(body) {
    var text = JSON.stringify(body), t = String(Date.now()), nonce = randomHex(16);
    var sig = hex(hmac(unhex(secret), new TextEncoder().encode(device + '.' + t + '.' + nonce + '.' + text)));
    return fetch('/api', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Time': t, 'X-Nonce': nonce, 'X-Sig': sig, 'X-Device': device }, body: text })
      .then(function (r) { return r.json().then(function (data) { if (!r.ok) throw new Error(data.error || f(L.error, { status: r.status })); return data; }); });
  }

  var main = document.getElementById('main'), title = document.getElementById('title'), sub = document.getElementById('sub'), back = document.getElementById('back');
  var current = null, timer = null, draft = '';
  var labels = { permission: L.needsYou, waiting: L.needsYou, draft: L.draft, blocked: L.blocked,
    uncertain: L.uncertain, returned: L.returned, review: L.review, integration: L.integration,
    progress: L.progress, completed: L.completed };
  var tests = { running: L.testRunning, pass: L.testPass, fail: L.testFail, interrupted: L.testInterrupted };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function stateOf(a) { return a.state === 'working' ? ['working', L.working] : a.reason === 'waiting' ? ['waiting', L.waiting] : a.reason === 'done' ? ['done', L.done] : ['', L.idle]; }
  function fail(err) { main.replaceChildren(el('p', 'error', err.message)); }
  function screen(item, caption) {
    clearInterval(timer);
    current = item;
    back.hidden = !item;
    title.textContent = caption;
    sub.textContent = '';
    main.replaceChildren();
  }

  // O que um agente está pedindo
  function askCard(ask, name, canAnswer, after) {
    var card = el('section', 'task ask'), error = el('p', 'error');
    card.appendChild(el('strong', '', name));
    card.appendChild(el('p', 'note', ask.kind === 'plan' ? L.plan : ask.kind === 'question' ? L.asks : f(L.wantsTo, { tool: ask.tool })));
    if (ask.why) card.appendChild(el('p', '', ask.why));
    if (ask.plan || (ask.kind === 'permission' && ask.what)) card.appendChild(el('pre', '', ask.plan || ask.what));
    if (ask.change && ask.change.lines.length) card.appendChild(el('pre', '', ask.change.lines.join('\n')));
    var picked = {};
    (ask.questions || []).forEach(function (q, n) {
      var set = el('fieldset');
      set.appendChild(el('legend', '', q.text));
      picked[q.key] = function () {
        var values = Array.prototype.map.call(set.querySelectorAll('input:checked'), function (i) { return i.value; });
        var other = set.querySelector('input[type="text"]');
        return other && other.value.trim() ? (q.many ? values.concat(other.value.trim()) : [other.value.trim()]) : values;
      };
      q.options.forEach(function (o) {
        var label = el('label'), input = el('input');
        input.type = q.many ? 'checkbox' : 'radio'; input.name = ask.id + n; input.value = o.value;
        label.appendChild(input); label.appendChild(el('span', '', o.label + (o.hint ? ' · ' + o.hint : '')));
        set.appendChild(label);
      });
      if (q.open) { var text = el('input'); text.type = 'text'; text.placeholder = L.other; set.appendChild(text); }
      card.appendChild(set);
    });
    if (!canAnswer) { card.appendChild(el('p', 'note', L.onComputer)); return card; }
    var row = el('div', 'row'), no = el('button', '', L.deny), yes = el('button', 'primary', ask.kind === 'question' ? L.answer : L.allow);
    function reply(allow, reason) {
      var answers = {};
      Object.keys(picked).forEach(function (key) { answers[key] = picked[key](); });
      no.disabled = yes.disabled = true;
      api({ op: 'answer', id: ask.id, allow: allow, reason: reason, answers: answers }).then(after)
        .catch(function (e) { error.textContent = e.message; no.disabled = yes.disabled = false; });
    }
    no.onclick = function () { var reason = prompt(L.why); if (reason !== null) reply(false, reason); };
    yes.onclick = function () { reply(true); };
    row.appendChild(no); row.appendChild(yes); card.appendChild(row); card.appendChild(error);
    return card;
  }

  function showList() {
    screen(null, 'CodingParty');
    var last = '', lastAsks = '', asks = el('div', '');
    var load = function () {
      api({ op: 'list' }).then(function (data) {
        if (current) return;
        var next = JSON.stringify(data);
        if (next === last) return;
        last = next;
        // Os pedidos só são refeitos quando mudam: o que a pessoa já marcou fica
        var nextAsks = JSON.stringify([data.asks, data.permissions.answer]);
        if (nextAsks !== lastAsks) {
          lastAsks = nextAsks;
          asks.replaceChildren();
          data.asks.forEach(function (ask) {
            var from = data.agents.find(function (a) { return a.id === ask.agentId; });
            if (from) asks.appendChild(askCard(ask, from.title, data.permissions.answer, load));
          });
        }
        while (main.lastChild && main.lastChild !== asks) main.lastChild.remove();
        if (main.firstChild !== asks) main.replaceChildren(asks);
        if (data.items.length) main.appendChild(el('h2', 'ws', L.workCenter));
        data.items.forEach(function (item) {
          var card = el('section', 'task');
          card.appendChild(el('p', 'note', item.project + ' · ' + labels[item.kind]));
          card.appendChild(el('strong', '', item.title));
          card.appendChild(el('p', '', item.detail));
          if (item.kind === 'review' && item.deliveryId) {
            var review = el('button', '', L.viewDelivery);
            review.onclick = function () { showReview(item, data.permissions.approve); };
            card.appendChild(review);
          } else if (item.kind === 'waiting' || item.kind === 'permission') {
            var agent = data.agents.find(function (a) { return a.id === item.nodeId; });
            if (agent) {
              var open = el('button', '', L.viewAgent);
              open.onclick = function () { showAgent(agent, data.permissions); };
              card.appendChild(open);
            }
          }
          main.appendChild(card);
        });
        var groups = new Map();
        data.agents.forEach(function (a) {
          if (!groups.has(a.workspace)) groups.set(a.workspace, []);
          groups.get(a.workspace).push(a);
        });
        groups.forEach(function (agents, ws) {
          main.appendChild(el('h2', 'ws', ws));
          agents.forEach(function (a) {
            var s = stateOf(a), button = el('button', 'agent');
            button.appendChild(el('span', 'dot ' + s[0]));
            button.appendChild(el('span', 'name', a.title));
            button.appendChild(el('span', 'state', s[1]));
            button.onclick = function () { showAgent(a, data.permissions); };
            main.appendChild(button);
          });
        });
        if (!data.items.length && !data.agents.length) main.appendChild(el('p', 'empty', L.empty));
      }).catch(function (error) { if (!current) { last = ''; fail(error); } });
    };
    load(); timer = setInterval(load, 3000);
  }

  function showReview(item, canApprove) {
    screen(item, item.title);
    main.appendChild(el('p', 'note', L.loadingChanges));
    api({ op: 'review', id: item.id, receipt: item.deliveryId }).then(function (data) {
      if (current !== item) return;
      main.replaceChildren();
      main.appendChild(el('p', 'note', item.project + ' · ' + item.commit));
      main.appendChild(el('p', '', f(L.test, { state: data.test ? tests[data.test] : data.requiresTest ? L.testPending : L.noTestCommand })));
      if (data.diff.stats) main.appendChild(el('p', 'note', data.diff.stats));
      main.appendChild(el('pre', '', data.diff.patch || L.noDiff));
      if (data.diff.truncated) main.appendChild(el('p', 'note', L.truncated));
      if (canApprove) {
        var button = el('button', 'primary', L.approve), error = el('p', 'error');
        button.disabled = data.requiresTest && data.test !== 'pass';
        button.onclick = function () {
          if (!confirm(f(L.confirmApprove, { commit: item.commit.slice(0, 12) }))) return;
          button.disabled = true;
          api({ op: 'approve', id: item.id, receipt: item.deliveryId }).then(showList).catch(function (e) {
            if (current === item) { error.textContent = e.message; button.disabled = false; }
          });
        };
        main.appendChild(button); main.appendChild(error);
      }
    }).catch(function (error) { if (current === item) fail(error); });
  }

  function showAgent(a, permissions) {
    screen(a, a.title);
    var pre = el('pre', '', L.loadingScreen), error = el('p', 'error'), actions = el('div', 'row'), composer = el('div', '');
    var asks = el('div', ''), lastAsks = '';
    main.appendChild(asks);
    main.appendChild(pre);
    var stop = el('button', '', L.interrupt);
    stop.onclick = function () {
      if (confirm(f(L.confirmInterrupt, { name: a.title }))) api({ op: 'interrupt', id: a.id }).then(refresh).catch(function (e) { error.textContent = e.message; });
    };
    actions.appendChild(stop);
    main.appendChild(actions);
    var box = el('textarea');
    box.placeholder = f(L.messageFor, { name: a.title });
    box.value = draft;
    box.oninput = function () { draft = box.value; };
    var send = el('button', 'primary', L.send);
    send.onclick = function () {
      var text = box.value.trim(); if (!text) return;
      send.disabled = true;
      api({ op: 'send', id: a.id, text: text }).then(function () { box.value = ''; draft = ''; error.textContent = ''; refresh(); })
        .catch(function (e) { error.textContent = e.message; }).then(function () { send.disabled = false; });
    };
    composer.appendChild(box); composer.appendChild(send); main.appendChild(composer); main.appendChild(error);
    function showPermissions(p) { actions.hidden = !p.interrupt; composer.hidden = !p.send; }
    showPermissions(permissions);
    var stick = true;
    pre.onscroll = function () { stick = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30; };
    function refresh() {
      if (current !== a) return;
      api({ op: 'screen', id: a.id, lines: 100 }).then(function (data) {
        if (current !== a) return;
        showPermissions(data.permissions);
        var nextAsks = JSON.stringify([data.asks, data.permissions.answer]);
        if (nextAsks !== lastAsks) {
          lastAsks = nextAsks;
          asks.replaceChildren.apply(asks, data.asks.map(function (ask) { return askCard(ask, a.title, data.permissions.answer, refresh); }));
        }
        sub.textContent = stateOf(data.agent)[1];
        if (pre.textContent !== data.screen) { pre.textContent = data.screen || L.emptyScreen; if (stick) pre.scrollTop = pre.scrollHeight; }
      }).catch(function (e) { if (current === a) error.textContent = e.message; });
    }
    refresh(); timer = setInterval(refresh, 2000);
  }

  back.onclick = showList;
  if (credentialPattern.test(credential)) showList();
  else main.replaceChildren(el('p', 'empty', L.openQr));
})();
</script>
</body>
</html>
`
