import { spawn } from 'node:child_process'
import { stopChildTree } from './stop-child'

// O Git como as fotos e a aba Mudanças usam: saída inteira, entrada opcional, sem janela, sem
// perguntar senha no meio e sem herdar o repositório de quem abriu o app.

const LIMIT = 64 * 1024 * 1024

export interface GitOptions {
  env?: Record<string, string>
  input?: string
  timeout?: number
  // Saídas que não são erro (git diff --no-index devolve 1 quando há diferença)
  accept?: number[]
}

export function run(program: string, args: string[], cwd: string, { env = {}, input, timeout = 60_000, accept = [0] }: GitOptions = {}): Promise<string> {
  const base: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GH_PROMPT_DISABLED: '1' }
  for (const name of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE']) delete base[name]
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd, windowsHide: true, env: { ...base, ...env }, stdio: ['pipe', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    let size = 0
    let errors = ''
    let late = false
    const timer = setTimeout(() => {
      late = true
      stopChildTree(child)
    }, timeout)
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size <= LIMIT) out.push(chunk)
    })
    child.stderr.on('data', (chunk: Buffer) => (errors = (errors + chunk.toString('utf8')).slice(-4000)))
    child.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (!late && accept.includes(code ?? -1)) return resolve(Buffer.concat(out).toString('utf8'))
      reject(Object.assign(new Error(late ? `${program}: timeout` : errors.trim() || `${program}: ${code}`), { late }))
    })
    child.stdin.on('error', () => undefined)
    child.stdin.end(input ?? '')
  })
}

export const git = (cwd: string, args: string[], options?: GitOptions): Promise<string> => run('git', ['-c', 'core.quotepath=off', ...args], cwd, {
  // "[id].tsx" é um nome, não uma busca
  ...options, env: { GIT_LITERAL_PATHSPECS: '1', ...options?.env }
})

export const topLevel = (folder: string): Promise<string | undefined> => git(folder, ['rev-parse', '--show-toplevel']).then((out) => out.trim() || undefined, () => undefined)
