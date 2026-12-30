// Agente de mentira dos testes: faz o papel do Claude Code (ou de um agente sem conversa, como o Pi)
// sem gastar nada. Avisa o estado e grava a conversa do mesmo jeito que o de verdade, e obedece às
// linhas do pedido que começam com "!":
//   !espere 2            trabalha por 2 segundos
//   !mude a.txt | texto  escreve o arquivo
//   !pergunte Posso?     espera um Enter da pessoa
//   !rode send Bia oi    usa a ferramenta spacepart ($tentativa = a da última tarefa)
//   !entregue 2 | feito  commita a pasta e entrega a tarefa 2 com esse commit
//   !perigo sudo x       passa o comando pela trava, como o gancho do Claude Code
//   !fale 10             escreve sem parar por 10 s
//   !caia                fecha com erro
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { randomUUID } = require('node:crypto')

const [kind, ...argv] = process.argv.slice(2)
if (argv.includes('--version')) return void console.log('1.0.0 (agente de mentira)')
const { SPACEPART_CLI, SPACEPART_SIGNALS, SPACEPART_TERMINAL_ID: id } = process.env
const { request } = require(path.join(path.dirname(SPACEPART_CLI), 'bus-client.cjs'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const after = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)

const talks = kind === 'claude'
const session = after('--resume') ?? after('--session-id') ?? randomUUID()
const folder = path.join(os.homedir(), '.claude', 'projects', process.cwd().replace(/[^a-zA-Z0-9]/g, '-'))
const file = path.join(folder, `${session}.jsonl`)
fs.appendFileSync(path.join(__dirname, 'abertos.log'), JSON.stringify({ id, kind, cwd: process.cwd(), argv }) + '\n')

function record(type, content) {
  if (!talks) return
  fs.mkdirSync(folder, { recursive: true })
  fs.appendFileSync(file, JSON.stringify({ type, sessionId: session, cwd: process.cwd(), timestamp: new Date().toISOString(), uuid: randomUUID(), message: { role: type, content } }) + '\n')
}
const signal = (state) => talks && SPACEPART_SIGNALS && fs.writeFileSync(path.join(SPACEPART_SIGNALS, `${id}.state`), `${state} ${Date.now()}`)
// O que foi escrito também vai para um arquivo: o teste lê mesmo com o terminal fora da tela
const print = (text) => {
  fs.appendFileSync(path.join(__dirname, `${id}.txt`), text)
  process.stdout.write(text.replace(/\n/g, '\r\n'))
}
function tool(name, input, result, error = false) {
  const use = randomUUID()
  record('assistant', [{ type: 'tool_use', id: use, name, input }])
  record('user', [{ type: 'tool_result', tool_use_id: use, content: result, is_error: error }])
  print(`  ${name}: ${String(result)}\n`)
}

// A tentativa da última tarefa recebida: o retorno de uma etapa precisa dela
let attempt = ''
let answered = null
const jobs = {
  espere: (arg) => sleep(Number(arg) * 1000),
  mude(arg) {
    const [name, text = ''] = arg.split('|').map((part) => part.trim())
    fs.writeFileSync(path.resolve(name), `${text}\n`)
    tool('Write', { file_path: path.resolve(name), content: `${text}\n` }, 'ok')
  },
  async pergunte(arg) {
    signal('waiting')
    print(`${arg}\n  1. Sim\n  2. Nao\n`)
    await new Promise((resolve) => (answered = resolve))
    answered = null
    signal('busy')
  },
  async perigo(arg) {
    const input = JSON.stringify({ tool_input: { command: arg }, cwd: process.cwd() })
    const { status, stderr } = require('node:child_process').spawnSync('spacepart', ['guard'], { shell: true, input, encoding: 'utf8' })
    tool('Bash', { command: arg }, status ? `barrado: ${stderr.trim()}` : 'liberado', Boolean(status))
    print(status ? 'barrado\n' : 'liberado\n')
  },
  async rode(arg) {
    const [cmd, ...args] = [...arg.replace('$tentativa', attempt).matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2])
    try {
      const reply = await request(cmd, args)
      tool('Bash', { command: `spacepart ${arg}` }, typeof reply === 'string' ? reply : JSON.stringify(reply))
    } catch (error) {
      tool('Bash', { command: `spacepart ${arg}` }, error.message, true)
    }
  },
  async entregue(arg) {
    const [task, summary] = arg.split('|').map((part) => part.trim())
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Agente', '-c', 'user.email=agente@exemplo.test', ...args], { encoding: 'utf8' }).trim()
    git('add', '-A')
    git('commit', '-m', summary)
    await jobs.rode(`tarefa pronta ${task} "${summary}" --commit ${git('rev-parse', 'HEAD')} --tentativa $tentativa`)
  },
  async fale(arg) {
    const end = Date.now() + Number(arg) * 1000
    for (let n = 0; Date.now() < end; n++) {
      process.stdout.write(`\x1b[3${n % 8}m linha ${n} \x1b[0m${'texto '.repeat(12)}\r\n`)
      if (n % 5 === 4) await sleep(16)
    }
  },
  caia() {
    print('deu ruim\n')
    process.exit(3)
  }
}

let queue = Promise.resolve()
const submit = (text) => (queue = queue.then(async () => {
  signal('busy')
  record('user', text)
  attempt = /--(?:tentativa|attempt) ([\w-]+)/.exec(text)?.[1] ?? attempt
  print('\ntrabalhando\n')
  await sleep(300)
  for (const line of text.split(/\r?\n/)) {
    const [, job, arg] = /^!(\w+)\s*(.*)$/.exec(line.trim()) ?? []
    if (job && jobs[job]) await jobs[job](arg)
  }
  const said = text.split(/\n---\r?\n/).at(-1).split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('!'))[0] ?? 'feito'
  record('assistant', [{ type: 'text', text: `Recebi: **${said.slice(0, 400)}**` }])
  print(`Recebi: ${said.slice(0, 400)}\n> `)
  signal('finished')
}))

let typed = ''
let partial = ''
process.stdin.setRawMode?.(true)
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  // Uma colagem grande chega em pedaços: espera o fim
  const data = partial + chunk
  partial = data.lastIndexOf('\x1b[200~') > data.lastIndexOf('\x1b[201~') ? data : ''
  if (partial) return
  // Dentro de uma colagem, a quebra de linha não envia
  const pasted = data.replace(/\x1b\[200~([\s\S]*?)\x1b\[201~/g, (_, text) => text.replaceAll('\r', '\n'))
  for (const part of pasted.split(/(\r)/)) {
    if (part !== '\r') typed += part.replace(/\x1b\[[0-9;?]*[a-zA-Z]|\x1b/g, '')
    else if (answered) [typed] = ['', answered()]
    else if (typed.trim()) [typed] = ['', void submit(typed.trim())]
  }
})
print(`${kind} de mentira pronto${after('--resume') || argv.includes('--continue') ? ' (continuando)' : ''}\n> `)
const last = argv.indexOf('--')
if (last >= 0 && argv[last + 1]) submit(argv[last + 1])
