// Starts the Codex CLI with literal arguments, outside PowerShell profiles and npm .cmd quoting.
'use strict'

const { spawn } = require('node:child_process')
const { existsSync, readFileSync, realpathSync } = require('node:fs')
const { createRequire } = require('node:module')
const { dirname, join, resolve } = require('node:path')

function nativeExecutable(executable) {
  if (!/\.(cmd|bat)$/i.test(executable)) return executable
  const directory = dirname(realpathSync(executable))
  // npm and pnpm shims place the official package next to the launcher.
  let entry = join(directory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
  if (!existsSync(entry)) {
    try {
      const packageFile = createRequire(join(directory, 'package.json')).resolve('@openai/codex/package.json')
      entry = join(dirname(packageFile), 'bin', 'codex.js')
    } catch {
      // An unknown custom shim must not receive shell-interpreted prompts.
    }
  }
  if (!existsSync(entry)) throw Error('O atalho do Codex não aponta para a instalação oficial. Selecione o executável codex.exe no PATH.')
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
  const target = arch + '-pc-windows-msvc'
  const requireFromCodex = createRequire(entry)
  let vendor = join(dirname(entry), '..', 'vendor')
  try {
    vendor = join(dirname(requireFromCodex.resolve('@openai/codex-win32-' + process.arch + '/package.json')), 'vendor')
  } catch {
    // Older versions ship the binary in the main package.
  }
  const candidates = ['bin', 'codex'].map((folder) => join(vendor, target, folder, 'codex.exe'))
  const native = candidates.find(existsSync)
  if (!native) throw Error('O executável nativo do Codex está ausente. Reinstale o Codex CLI.')
  return native
}

function toml(value) {
  if (Array.isArray(value)) return '[' + value.map(toml).join(', ') + ']'
  if (value && typeof value === 'object') {
    return '{ ' + Object.entries(value).map(([key, item]) => JSON.stringify(key) + ' = ' + toml(item)).join(', ') + ' }'
  }
  return JSON.stringify(value)
}

function launchArguments(config) {
  const args = ['--no-daemon', '--cd', config.cwd, '--no-alt-screen']
  const override = (key, value) => args.push('-c', key + '=' + toml(value))
  const instructions = readFileSync(config.instructionsFile, 'utf8')
  override('developer_instructions', instructions.length > 12000
    ? 'Leia as instruções completas deste agente em ' + JSON.stringify(config.instructionsFile) + ' antes de trabalhar.'
    : instructions)
  for (const [key, value] of Object.entries(config.mcp)) {
    if (['command', 'args', 'env'].includes(key)) override('mcp_servers.spacepart.' + key, value)
  }
  override('mcp_servers.spacepart.enabled', true)
  for (const [key, value] of Object.entries(config.shellEnv)) override('shell_environment_policy.set.' + key, value)
  if (config.notify) args.push('-c', config.notify)
  if (config.bypass) args.push('--dangerously-bypass-approvals-and-sandbox')
  if (config.taskFile) {
    const task = readFileSync(config.taskFile, 'utf8')
    const size = args.join(' ').length + task.length
    args.push('--', size > 24000
      ? 'Leia a tarefa completa em ' + JSON.stringify(config.taskFile) + ' e execute o pedido. Responda ao líder pelo CodingParty.'
      : task)
  }
  return args
}

function main(file) {
  const config = JSON.parse(readFileSync(file, 'utf8'))
  const executable = nativeExecutable(config.executable)
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(executable, launchArguments(config), { cwd: config.cwd, env, stdio: 'inherit', windowsHide: true })
  child.on('error', (error) => { console.error('Não foi possível abrir o Codex:', error.message); process.exitCode = 1 })
  child.on('exit', (code) => { process.exitCode = code ?? 1 })
  process.on('SIGINT', () => { if (!child.killed) child.kill('SIGINT') })
  process.on('SIGTERM', () => { if (!child.killed) child.kill('SIGTERM') })
}

if (require.main === module) {
  try { main(resolve(process.argv[2])) }
  catch (error) { console.error('Não foi possível abrir o Codex:', error.message); process.exitCode = 1 }
}

module.exports = { nativeExecutable, launchArguments }
