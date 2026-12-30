import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'
import { AgentScreen } from '../../src/core/agent-screen'
import { PtyHostClient } from '../../src/core/pty-host-client'
import { PtyManager } from '../../src/main/pty-manager'

// Os terminais da fase 2: a tela pronta, o que vai para a janela e o processo separado (este com
// terminais do Windows de verdade). Nada abre janela.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (what, check, limit = 15000) => {
  const end = Date.now() + limit
  while (!check()) {
    if (Date.now() > end) assert.fail('demorou demais: ' + what)
    await sleep(15)
  }
}
const put = (screen, data) => new Promise((resolve) => screen.write(data, resolve))
const quiet = async (run) => {
  const original = console.error
  console.error = () => {}
  try {
    return await run()
  } finally {
    console.error = original
  }
}

// Tudo que se vê (e o histórico), célula por célula
function picture(screen) {
  const term = screen.term
  const read = (buffer) => {
    const lines = []
    for (let y = 0; y < buffer.length; y++) {
      const line = buffer.getLine(y)
      const cells = []
      for (let x = 0; x < term.cols; x++) {
        const c = line.getCell(x)
        // Metade que sobrou de um caractere largo apagado
        if (c.getWidth() === 0 && !(x > 0 && line.getCell(x - 1).getWidth() === 2)) {
          cells.push(' ,1,0,-1,0,-1,false,false,false,false,false,false')
          continue
        }
        cells.push([c.getChars() || ' ', c.getWidth(), c.getFgColorMode(), c.getFgColor(), c.getBgColorMode(), c.getBgColor(), Boolean(c.isBold()), Boolean(c.isDim()),
          Boolean(c.isItalic()), Boolean(c.isUnderline()), Boolean(c.isInverse()), Boolean(c.isStrikethrough())].join())
      }
      // Na primeira, "continua a de cima" não quer dizer nada: a de cima já saiu
      lines.push((line.isWrapped && y > 0 ? '+' : '') + cells.join('|'))
    }
    return lines
  }
  const { active, normal } = term.buffer
  const { mouseTrackingMode, bracketedPasteMode, applicationCursorKeysMode, sendFocusMode, wraparoundMode, insertMode } = term.modes
  return {
    type: active.type, x: Math.min(active.cursorX, term.cols - 1), y: active.cursorY, lines: read(active), under: read(normal),
    modes: { mouseTrackingMode, bracketedPasteMode, applicationCursorKeysMode, sendFocusMode, wraparoundMode, insertMode }
  }
}

// Só a primeira diferença (a tela inteira daria milhares de linhas)
function same(copy, original, name) {
  const [a, b] = [picture(copy), picture(original)]
  for (const key of ['under', 'lines']) {
    for (let y = 0; y < Math.max(a[key].length, b[key].length); y++) {
      if (a[key][y] === b[key][y]) continue
      const [ca, cb] = [(a[key][y] ?? 'nada').split('|'), (b[key][y] ?? 'nada').split('|')]
      const x = cb.findIndex((cell, i) => cell !== ca[i])
      assert.fail(`${name}: ${key}, linha ${y} de ${b[key].length} (veio ${a[key].length}), coluna ${x}: veio ${ca[x]}, era ${cb[x]}`)
    }
  }
  assert.deepEqual([a.type, a.x, a.y, a.modes], [b.type, b.x, b.y, b.modes], name)
}

async function copyOf(screen, cols, rows) {
  const copy = new AgentScreen(cols, rows, () => {})
  await put(copy, 'lixo que já estava lá \x1b[31m\r\n')
  await put(copy, screen.snapshot())
  return copy
}

const cases = {
  'texto, cores e histórico': Array.from({ length: 60 }, (_, i) => `\x1b[3${i % 8}mlinha ${i}\x1b[0m \x1b[48;5;${i + 20}mfundo\x1b[0m \x1b[38;2;${i};200;9;1;4mrgb\x1b[0m`).join('\r\n'),
  'linhas que quebram e emojis': 'a'.repeat(95) + '\r\n' + '📁✅é'.repeat(20) + '\r\n' + 'x'.repeat(39) + '漢字' + '\r\nfim',
  'fundo pintado até o fim da linha': '\x1b[44mtopo\x1b[K\r\n\x1b[0mnormal\r\n\x1b[7minvertido\x1b[0m',
  'cursor no meio e cor ligada': 'um\r\ndois\r\ntrês\x1b[2;2H\x1b[1;35m',
  'tela cheia com mouse (como o Freebuff)': 'por baixo\r\n\x1b[?1049h\x1b[?1002h\x1b[?1006h\x1b[?2004h\x1b[?25l\x1b[2J\x1b[5;10H\x1b[32mbotão\x1b[0m\x1b[3;8r\x1b[4;3H',
  'depois da tela cheia': 'antes\r\n\x1b[?1049h\x1b[Hdentro\x1b[?1049ldepois',
  'exatamente a largura': 'b'.repeat(40) + '\r\n' + 'c'.repeat(40),
  'linha apagada que continuava': 'd'.repeat(70) + '\x1b[1A\x1b[20G\x1b[K\x1b[1Be',
  'vazia': ''
}

test('7: a tela pronta é igual à original, e a continuação também', async () => {
  for (const [name, data] of Object.entries(cases)) {
    const original = new AgentScreen(40, 10, () => {})
    await put(original, data)
    const copy = await copyOf(original, 40, 10)
    same(copy, original, name)
    const next = 'segue\r\n\r\n\x1b[Kmais\x1b[S\nfim' + '\r\n'.repeat(4) + 'z'
    await put(original, next)
    await put(copy, next)
    same(copy, original, name + ' (continuação)')
  }
})

test('7: 1500 telas sorteadas ficam iguais', async () => {
  let seed = 7
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n
  const pieces = ['olá ', '📁', '漢', 'palavra comprida ', '\r\n', '\r\n\r\n', '\x1b[31m', '\x1b[0m', '\x1b[1;44m', '\x1b[38;5;200m', '\x1b[38;5;0m', '\x1b[48;2;1;2;3m', '\x1b[K', '\x1b[1K', '\x1b[2J', '\x1b[3;5H',
    '\x1b[10;1H', '\x1b[A', '\x1b[2C', '\x1b[L', '\x1b[M', '\x1b[2P', '\x1b[3@', '\x1b[?25l', '\x1b[?25h', '\x1b[?1049h', '\x1b[?1049l', '\x1b[2;6r', '\x1b[r', '\t', '\b', 'e\u0301', '─'.repeat(30), '\x1b[7m', '\x1b[m', '\x1b7', '\x1b8', '\x1bM', '\x1b[2S']
  const check = async (data) => {
    const original = new AgentScreen(30, 8, () => {})
    await put(original, data.join(''))
    const copy = await copyOf(original, 30, 8)
    same(copy, original, JSON.stringify(data))
    await put(original, '\r\nseguinte')
    await put(copy, '\r\nseguinte')
    same(copy, original, 'continuação de ' + JSON.stringify(data))
    original.dispose()
    copy.dispose()
  }
  for (let round = 0; round < 15; round++) {
    await Promise.all(Array.from({ length: 100 }, () => check(Array.from({ length: 10 + random(80) }, () => pieces[random(pieces.length)]))))
  }
})

test('7: histórico cheio cabe numa troca de aba', async () => {
  const screen = new AgentScreen(120, 40, () => {})
  const line = (i) => `\x1b[36m${String(i).padStart(6)}\x1b[0m \x1b[1mconst\x1b[0m valor = \x1b[33m"${'texto '.repeat(8)}"\x1b[0m \x1b[90m// nota\x1b[0m`
  const before = process.memoryUsage()
  await put(screen, Array.from({ length: 12000 }, (_, i) => line(i)).join('\r\n'))
  const after = process.memoryUsage()
  screen.snapshot()
  const at = performance.now()
  const text = screen.snapshot()
  const took = performance.now() - at
  const copy = new AgentScreen(120, 40, () => {})
  const drawAt = performance.now()
  await put(copy, text)
  const draw = performance.now() - drawAt
  const usedMb = (after.arrayBuffers + after.heapUsed - before.arrayBuffers - before.heapUsed) / 1e6
  console.log(`# 10 mil linhas: montar ${took.toFixed(0)} ms, ler ${draw.toFixed(0)} ms, ${(text.length / 1e6).toFixed(1)} milhões de caracteres, ${usedMb.toFixed(0)} MB por terminal cheio`)
  assert.match(copy.lastLines(10040), /^ {2}1960 const/)
  assert.ok(took < 1000)
})

test('outro agente lê as últimas linhas, sem as vazias do fim', async () => {
  const screen = new AgentScreen(40, 10, () => {})
  await put(screen, 'um\r\n\r\ndois\r\ntrês\r\n\r\n')
  assert.equal(screen.lastLines(3), '\ndois\ntrês')
  assert.equal(screen.lastLines(40), 'um\n\ndois\ntrês')
})

// ---------- O que vai para a janela ----------

function fakeManager() {
  const procs = []
  const sent = []
  const exits = []
  const lost = []
  const manager = new PtyManager({
    baseEnv: {}, env: {}, signalCmd: '', imagesDir: '', agentInstructions: '', remoteInstructions: '',
    findRole: () => undefined, findExecutable: () => null, trust: { has: () => false, prepare: () => [] }, tokenFor: () => 'x', linkFor: () => '', getPrefs: () => ({})
  }, {
    output: (items) => sent.push(...items), status() {}, exit: (id, code) => exits.push([id, code]), lost: (id, ws) => lost.push([id, ws])
  }, () => {
    const proc = {
      written: [], paused: 0, resumed: 0, onData: (cb) => { proc.data = cb; return { dispose() {} } }, onExit: (cb) => { proc.exit = cb; return { dispose() {} } },
      write: (d) => proc.written.push(d), resize() {}, pause: () => proc.paused++, resume: () => proc.resumed++, kill() {}
    }
    procs.push(proc)
    return proc
  })
  const open = async (id) => {
    await manager.spawn({ id, workspaceId: 'w', kind: 'shell', cwd: '', cols: 60, rows: 12 })
    const s = manager.sessions.get(id)
    s.startedAt -= 60_000
    return { proc: procs.at(-1), s }
  }
  return { manager, sent, exits, lost, open }
}

test('6 e 7: só o terminal à vista recebe; ao voltar, recebe a tela pronta e não perde nada', async () => {
  const { manager, sent, open } = fakeManager()
  const { proc, s } = await open('a')
  const { proc: other } = await open('b')
  const window = new AgentScreen(60, 12, () => {})
  const draw = async () => {
    await sleep(60)
    for (const item of sent.splice(0)) {
      assert.equal(item.id, 'a')
      await put(window, item.data)
      manager.drawn('a', 1, item.data.length)
    }
  }
  proc.data('antes de ter tela\r\n')
  manager.attach('a', 1, true)
  proc.data('logo depois\r\n')
  other.data('ninguém vê\r\n')
  await draw()
  same(window, s.screen, 'janela')

  manager.setVisible('a', 1, false)
  await sleep(30)
  sent.length = 0
  for (let i = 0; i < 300; i++) proc.data(`escondido ${i}\r\n`)
  await sleep(60)
  assert.equal(sent.length, 0)
  manager.setVisible('a', 1, true)
  proc.data('de volta')
  await sleep(60)
  assert.equal(sent.filter((item) => item.whole).length, 1)
  await draw()
  same(window, s.screen, 'janela')
  assert.match(window.lastLines(400), /antes de ter tela[\s\S]*escondido 0\n[\s\S]*escondido 299\nde volta$/)

  // Sem novidade, voltar não manda nada
  manager.setVisible('a', 1, false)
  manager.setVisible('a', 1, true)
  await sleep(40)
  assert.equal(sent.length, 0)

  // Outra tela pegou o agente: a antiga não interfere mais
  manager.attach('a', 2, true)
  manager.detach('a', 1)
  manager.setVisible('a', 1, false)
  proc.data('!')
  await sleep(60)
  assert.ok(sent.length)
  assert.match(sent.map((item) => item.data).join(''), /!/)
  manager.shutdown()
})

test('6: janela atrasada pula o meio, não segura o agente e termina igual', async () => {
  const { manager, sent, open } = fakeManager()
  const { proc, s } = await open('a')
  manager.attach('a', 1, true)
  const chunk = Array.from({ length: 400 }, (_, i) => `enxurrada ${i} ${'='.repeat(20)}`).join('\r\n') + '\r\n'
  for (let i = 0; i < 200; i++) {
    proc.data(chunk)
    if (i % 10 === 0) await sleep(1)
  }
  await until('entrar na cópia', () => s.pending === 0)
  await sleep(60)
  const size = sent.reduce((sum, item) => sum + item.data.length, 0)
  assert.ok(size < 1_500_000, 'mandou ' + size)
  assert.equal(proc.paused, proc.resumed)
  const window = new AgentScreen(60, 12, () => {})
  for (let round = 0; round < 5; round++) {
    for (const item of sent.splice(0)) {
      await put(window, item.data)
      manager.drawn('a', 1, item.data.length)
    }
    await sleep(80)
  }
  same(window, s.screen, 'janela')
  manager.shutdown()
})

test('6: saída maior do que o motor aguenta faz o programa esperar, e depois ele continua', async () => {
  const { manager, open } = fakeManager()
  const { proc, s } = await open('a')
  for (let i = 0; i < 30; i++) proc.data('y'.repeat(99_998) + '\r\n')
  assert.equal(proc.paused, 1)
  await until('voltar', () => proc.resumed === 1)
  await until('esvaziar', () => s.pending === 0)
  manager.shutdown()
})

test('o agente que sai fora da vista deixa a última tela, antes do aviso de saída', async () => {
  const { manager, sent, exits, open } = fakeManager()
  const { proc } = await open('a')
  manager.attach('a', 1, false)
  proc.data('últimas palavras')
  proc.exit({ exitCode: 3 })
  assert.equal(manager.has('a'), false)
  await until('sair', () => exits.length)
  assert.deepEqual(exits, [['a', 3]])
  assert.match(sent.at(-1).data, /últimas palavras/)
})

test('sem tela à vista, o motor responde às perguntas do programa; com tela, quem responde é ela', async () => {
  const { manager, open } = fakeManager()
  const { proc } = await open('a')
  proc.data('\x1b[6n')
  await sleep(30)
  assert.deepEqual(proc.written, ['\x1b[1;1R'])
  manager.attach('a', 1, true)
  proc.data('\x1b[6n')
  await sleep(30)
  assert.equal(proc.written.length, 1)
  manager.shutdown()
})

// ---------- O processo separado, com terminais de verdade ----------

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'ELECTRON_RUN_AS_NODE'))
const options = { name: 'xterm-256color', cols: 80, rows: 24, cwd: tmpdir(), env }
const hosts = []
after(() => hosts.forEach((host) => host.stop()))
const newHost = () => {
  const host = new PtyHostClient(globalThis.cpTerminalHost)
  hosts.push(host)
  host.start()
  return host
}
const run = (host, file, args) => {
  const proc = host.spawn(file, args, options)
  const seen = { text: '', exit: undefined, proc }
  proc.onData((data) => (seen.text += data))
  proc.onExit((event) => (seen.exit = event))
  return seen
}
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('processo separado: abre, escreve, muda de tamanho, sai com o código certo e avisa o que não abriu', async () => {
  const host = newHost()
  const cmd = run(host, 'cmd.exe', ['/q', '/k', 'chcp 65001 >nul'])
  await cmd.proc.started
  cmd.proc.write('echo ação-%SPACEPART_TESTE%-[%ELECTRON_RUN_AS_NODE%]\r')
  await until('eco', () => cmd.text.includes('ação-%SPACEPART_TESTE%-[%ELECTRON_RUN_AS_NODE%]\r\n'))
  cmd.proc.resize(100, 30)
  cmd.proc.write('mode con\r')
  await until('tamanho', () => /\b100\b/.test(cmd.text))
  cmd.proc.write('exit 7\r')
  await until('sair', () => cmd.exit)
  assert.deepEqual(cmd.exit, { exitCode: 7 })
  await assert.rejects(host.spawn('nao-existe-mesmo.exe', [], options).started)
  await assert.rejects(host.spawn('cmd.exe', [], { ...options, cwd: 'C:\\pasta-que-nao-existe' }).started)
  const again = run(host, 'cmd.exe', ['/c', 'echo ainda funciona'])
  await until('depois da falha', () => again.exit)
  assert.match(again.text, /ainda funciona/)
})

test('processo separado: se ele cai, o app continua, todos são avisados e dá para religar', async () => {
  const host = newHost()
  const lost = []
  const exits = []
  const manager = new PtyManager({
    baseEnv: env, env: {}, signalCmd: '', imagesDir: '', agentInstructions: '', remoteInstructions: '',
    findRole: () => undefined, findExecutable: () => null, trust: { has: () => false, prepare: () => [] }, tokenFor: () => 'x', linkFor: () => '', getPrefs: () => ({})
  }, { output() {}, status() {}, exit: (id) => exits.push(id), lost: (id, ws) => lost.push([id, ws]) }, host.spawn)
  const base = { workspaceId: 'w', kind: 'shell', cwd: tmpdir(), cols: 80, rows: 24 }
  await Promise.all(['a', 'b'].map((id) => manager.spawn({ ...base, id })))
  await quiet(async () => {
    host.child.kill()
    await until('avisar', () => lost.length === 2 && exits.length === 2)
  })
  assert.deepEqual(lost, [['a', 'w'], ['b', 'w']])
  assert.equal(manager.has('a'), false)
  await manager.spawn({ ...base, id: 'a' })
  await manager.submit('a', 'echo voltei')
  await until('voltar', () => /\nvoltei/.test(manager.readScreen('a', 40)))
  await assert.rejects(manager.spawn({ ...base, id: 'c', cwd: 'C:\\pasta-que-nao-existe' }), /C:\\pasta-que-nao-existe/)
  assert.equal(manager.has('c'), false)
  manager.shutdown()
})

test('processo separado: fechar o app não deixa nada rodando', async () => {
  const host = newHost()
  const term = run(host, 'powershell.exe', ['-NoLogo', '-NoProfile', '-Command', 'Write-Host "pid=$PID;"; Start-Sleep 60'])
  await until('pid', () => /pid=\d+;/.test(term.text))
  const pid = Number(/pid=(\d+);/.exec(term.text)[1])
  const hostPid = host.child.pid
  assert.ok(alive(pid) && alive(hostPid))
  host.stop()
  await until('encerrar tudo', () => !alive(pid) && !alive(hostPid), 8000)
})

test('meta: 12 terminais escrevendo ao mesmo tempo e a digitação continua rápida', async () => {
  const host = newHost()
  const idle = run(host, 'cmd.exe', ['/q', '/k', 'prompt $g'])
  await idle.proc.started
  await until('pronto', () => idle.text.includes('>'))
  const echo = async () => {
    const times = []
    for (const key of 'abcdefghijklmnopqrst') {
      const from = idle.text.length
      const at = performance.now()
      idle.proc.write(key)
      while (!idle.text.slice(from).includes(key)) {
        if (performance.now() - at > 5000) assert.fail('a tecla não apareceu')
        await new Promise((resolve) => setImmediate(resolve))
      }
      times.push(performance.now() - at)
      await sleep(40)
    }
    return times.sort((a, b) => a - b)
  }
  const calm = await echo()
  const script = "let i=0;const t=setInterval(()=>{let s='';for(let k=0;k<20;k++)s+='\\x1b[3'+(i%8)+'mlinha '+(i++)+' trabalho do agente\\x1b[0m\\r\\n';process.stdout.write(s)},10);setTimeout(()=>{clearInterval(t);process.stdout.write('FIM '+i+'\\r\\n')},6000)"
  const busy = Array.from({ length: 12 }, () => run(host, process.execPath, ['-e', script]))
  await until('todos escrevendo', () => busy.every((term) => term.text.length > 2000))
  const loaded = await echo()
  await until('terminar', () => busy.every((term) => term.exit), 20000)
  const total = busy.reduce((sum, term) => sum + term.text.length, 0)
  console.log(`# tecla de volta: parado ${calm[10].toFixed(0)} ms (pior ${calm[19].toFixed(0)}), com 12 escrevendo ${loaded[10].toFixed(0)} ms (pior ${loaded[19].toFixed(0)}); ${(total / 1e6).toFixed(1)} milhões de caracteres`)
  for (const term of busy) assert.match(term.text, /FIM \d+/)
  assert.ok(loaded[10] < 100, 'mediana ' + loaded[10])
})

// ---------- Abrir o OpenCode 1 e o 2 ----------

test('OpenCode: cada versão abre com as opções que ela conhece', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'codingparty-opencode-'))
  try {
    const opened = async (version, { mini = false, resume = false, bypass = false, prompt = undefined } = {}) => {
      const exe = join(dir, 'opencode.cmd')
      writeFileSync(exe, `@echo opencode v${version}\r\n`)
      let command, asked
      const manager = new PtyManager({
        baseEnv: {}, env: {}, signalCmd: '', imagesDir: '', agentInstructions: '', remoteInstructions: '',
        findRole: () => undefined, findExecutable: () => exe, trust: { has: () => false, prepare: () => [] }, tokenFor: () => 'x', linkFor: () => '', briefingFileFor: () => 'b.md',
        getPrefs: () => ({ openCodeMini: mini, resumeConversations: true, securityGuard: true }), openCodeSessions: { get: () => 'ses_1' },
        openCodeConfigFor: (_id, _file, major, permission) => { asked = { major, permission }; return 'c.json' }
      }, { output() {}, status() {}, exit() {} }, (_file, args) => {
        command = args.at(-1).split('opencode.cmd\' ')[1] ?? ''
        return { onData: () => ({ dispose() {} }), onExit: () => ({ dispose() {} }), write() {}, resize() {}, pause() {}, resume() {}, kill() {}, started: Promise.resolve() }
      })
      await manager.spawn({ id: 'a', workspaceId: 'w', kind: 'opencode', cwd: dir, cols: 80, rows: 24, resume, bypass, prompt })
      return { command, ...asked }
    }
    assert.equal((await opened('1.18.30', { mini: true, prompt: 'oi' })).command, `--mini --prompt 'oi'`)
    assert.equal((await opened('1.18.30', { bypass: true })).command, '--auto')
    assert.equal((await opened('1.18.30')).major, 1)
    assert.equal((await opened('2.6.7', { mini: true, prompt: 'oi' })).command, `mini --standalone --prompt 'oi'`)
    assert.equal((await opened('2.6.7', { mini: true, resume: true })).command, `mini --standalone --session 'ses_1'`)
    assert.equal((await opened('2.6.7', { bypass: true })).command, '--standalone --auto')
    // A interface mínima da 2 não tem --auto: a configuração é que deixa de perguntar
    const free = await opened('2.6.7', { mini: true, bypass: true })
    assert.deepEqual([free.command, free.major, JSON.stringify(free.permission).includes('ask')], ['mini --standalone', 2, false])
    assert.ok(JSON.stringify((await opened('2.6.7', { mini: true })).permission).includes('ask'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
