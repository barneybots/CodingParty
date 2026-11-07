// Página do celular (servida por phone.ts). Sem bibliotecas: o navegador só libera o crypto.subtle
// em HTTPS, então o SHA-256 e o HMAC que assinam cada pedido estão aqui em JavaScript puro.
// O segredo vem no QR depois do "#" (nunca vai pela rede) e fica guardado no celular.
export const PHONE_PAGE = String.raw`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#111113">
<title>CodingParty</title>
<style>
:root { color-scheme: dark; --bg: #111113; --panel: #1a1a1d; --line: #2a2a2e; --text: #ececee; --muted: #9a9aa2; --accent: #e5484d; --ok: #3fb27f; --warn: #f0a33a; }
* { box-sizing: border-box; }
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
.empty { padding: 32px 8px; color: var(--muted); text-align: center; }
</style>
</head>
<body>
<header><button id="back" hidden>‹</button><h1 id="title">CodingParty</h1><span id="sub" class="note"></span></header>
<main id="main"><p class="empty">Carregando…</p></main>
<script>
(function () {
  'use strict';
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
  var STORE = 'codingparty-pareamento';
  var fromLink = location.hash.slice(1);
  if (/^[0-9a-f]{64}$/.test(fromLink)) {
    try { localStorage.setItem(STORE, fromLink); } catch (e) {}
    history.replaceState(null, '', location.pathname);
  }
  var secret = '';
  try { secret = localStorage.getItem(STORE) || ''; } catch (e) {}
  if (!secret && /^[0-9a-f]{64}$/.test(fromLink)) secret = fromLink;
  var client = '';
  try { client = localStorage.getItem('codingparty-celular') || ''; if (!client) { client = randomHex(8); localStorage.setItem('codingparty-celular', client); } } catch (e) { client = randomHex(8); }

  function api(body) {
    var text = JSON.stringify(body), t = String(Date.now()), nonce = randomHex(16);
    var sig = hex(hmac(unhex(secret), new TextEncoder().encode(t + '.' + nonce + '.' + text)));
    return fetch('/api', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Time': t, 'X-Nonce': nonce, 'X-Sig': sig, 'X-Client': client }, body: text })
      .then(function (r) { return r.json().then(function (data) { if (!r.ok) throw new Error(data.error || 'Erro ' + r.status); return data; }); });
  }

  // ---------- Telas ----------
  var main = document.getElementById('main'), title = document.getElementById('title'), sub = document.getElementById('sub'), back = document.getElementById('back');
  var current = null, timer = null, draft = '';
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function stateOf(a) { return a.state === 'working' ? ['working', 'trabalhando'] : a.reason === 'waiting' ? ['waiting', 'espera você'] : a.reason === 'done' ? ['done', 'terminou'] : ['', 'parado']; }
  function fail(err) { main.innerHTML = ''; main.appendChild(el('p', 'error', err.message)); }

  function showList() {
    current = null; back.hidden = true; title.textContent = 'CodingParty';
    clearInterval(timer);
    var load = function () {
      api({ op: 'list' }).then(function (data) {
        if (current) return;
        main.innerHTML = '';
        var waiting = data.agents.filter(function (a) { return a.state !== 'working' && a.reason === 'waiting'; }).length;
        sub.textContent = waiting ? waiting + ' esperando você' : '';
        if (!data.agents.length) { main.appendChild(el('p', 'empty', 'Nenhum agente rodando. Abra um workspace no CodingParty.')); return; }
        var groups = {};
        data.agents.forEach(function (a) { (groups[a.workspace] = groups[a.workspace] || []).push(a); });
        Object.keys(groups).forEach(function (ws) {
          main.appendChild(el('div', 'ws', ws));
          groups[ws].forEach(function (a) {
            var s = stateOf(a), b = el('button', 'agent');
            var dot = el('span', 'dot ' + s[0]); b.appendChild(dot);
            b.appendChild(el('span', 'name', a.title)); b.appendChild(el('span', 'state', s[1]));
            b.onclick = function () { showAgent(a); };
            main.appendChild(b);
          });
        });
      }).catch(fail);
    };
    load(); timer = setInterval(load, 3000);
  }

  function showAgent(a) {
    current = a; back.hidden = false; title.textContent = a.title; sub.textContent = '';
    clearInterval(timer);
    main.innerHTML = '';
    var pre = el('pre', '', 'Carregando…'); main.appendChild(pre);
    var keys = el('div', 'keys');
    [['enter', 'Enter'], ['esc', 'Esc'], ['1', '1'], ['2', '2'], ['3', '3'], ['up', '↑'], ['down', '↓'], ['tab', 'Tab'], ['ctrlc', 'Ctrl+C']].forEach(function (k) {
      var b = el('button', '', k[1]);
      b.onclick = function () { api({ op: 'key', id: a.id, key: k[0] }).then(refresh).catch(function (e) { error.textContent = e.message; }); };
      keys.appendChild(b);
    });
    main.appendChild(keys);
    var box = el('textarea'); box.placeholder = 'Mensagem para ' + a.title + '…'; box.value = draft;
    box.oninput = function () { draft = box.value; };
    main.appendChild(box);
    var row = el('div', 'row'), send = el('button', 'primary', 'Enviar');
    var error = el('p', 'error', '');
    send.onclick = function () {
      var text = box.value.trim(); if (!text) return;
      send.disabled = true;
      api({ op: 'send', id: a.id, text: text }).then(function () { box.value = ''; draft = ''; error.textContent = ''; setTimeout(refresh, 800); })
        .catch(function (e) { error.textContent = e.message; }).then(function () { send.disabled = false; });
    };
    row.appendChild(send); main.appendChild(row); main.appendChild(error);
    main.appendChild(el('p', 'note', 'A mensagem entra como se você digitasse no PC (espera você terminar de escrever lá, se estiver escrevendo).'));
    var stick = true;
    pre.onscroll = function () { stick = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 30; };
    function refresh() {
      if (current !== a) return;
      api({ op: 'screen', id: a.id, lines: 100 }).then(function (data) {
        if (current !== a) return;
        var s = stateOf(data.agent); sub.textContent = s[1];
        if (pre.textContent !== data.screen) { pre.textContent = data.screen || '(tela vazia)'; if (stick) pre.scrollTop = pre.scrollHeight; }
      }).catch(function (e) { error.textContent = e.message; });
    }
    refresh(); timer = setInterval(refresh, 2000);
  }

  back.onclick = showList;
  if (!secret) {
    main.innerHTML = '';
    main.appendChild(el('p', 'empty', 'Abra esta página pelo QR code em Configurações → Celular, no CodingParty.'));
  } else {
    showList();
  }
})();
</script>
</body>
</html>
`
