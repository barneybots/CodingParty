import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { SETUP_AGENTS, type AgentUpdate } from '@shared/ipc'

// Versão nova dos agentes instalados pelo npm (OpenCode, Codex, Freebuff, ZCode). Compara a
// versão instalada (o package.json na pasta global do npm) com a publicada (npm view). O Claude
// Code fica de fora: o instalador dele já se atualiza sozinho.

const CACHE_MS = 6 * 60 * 60 * 1000
const NPM_TIMEOUT_MS = 20000

let cache: { at: number; result: AgentUpdate[] } | undefined
let running: Promise<AgentUpdate[]> | undefined

// Roda o npm pelo cmd (o npm do Windows é um .cmd) e devolve a saída, ou '' se falhar
function npm(npmPath: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      process.env.ComSpec || 'cmd.exe',
      ['/d', '/s', '/c', `"${[`"${npmPath}"`, ...args].join(' ')}"`],
      { timeout: NPM_TIMEOUT_MS, windowsHide: true, windowsVerbatimArguments: true, encoding: 'utf8' },
      (err, stdout) => resolve(err ? '' : String(stdout).trim())
    )
  })
}

// "3.17.2-45" > "3.17.2-38"; "1.19.5" > "1.19.4". Partes que não são número contam como 0.
export function isNewer(latest: string, current: string): boolean {
  const parts = (v: string): number[] => v.split(/[.+-]/).map((p) => Number.parseInt(p, 10) || 0)
  const a = parts(latest)
  const b = parts(current)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x > y
  }
  return false
}

async function check(findExecutable: (name: string) => string | null): Promise<AgentUpdate[]> {
  const npmPath = findExecutable('npm')
  if (!npmPath) return []
  const root = await npm(npmPath, ['root', '-g'])
  if (!root) return []
  const found = await Promise.all(
    SETUP_AGENTS.filter((a) => a.npmPackage).map(async (a): Promise<AgentUpdate | null> => {
      const pkg = a.npmPackage!
      let current: string
      try {
        current = JSON.parse(await readFile(join(root, ...pkg.split('/'), 'package.json'), 'utf8')).version
      } catch {
        return null // não instalado pelo npm
      }
      const latest = await npm(npmPath, ['view', pkg, 'version'])
      if (!current || !/^\d/.test(latest) || !isNewer(latest, current)) return null
      return { id: a.id, label: a.label, current, latest, command: `npm.cmd install -g ${pkg}@latest` }
    })
  )
  return found.filter((u): u is AgentUpdate => u !== null)
}

export function agentUpdates(findExecutable: (name: string) => string | null, force = false): Promise<AgentUpdate[]> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return Promise.resolve(cache.result)
  running ??= check(findExecutable)
    .then((result) => {
      cache = { at: Date.now(), result }
      return result
    })
    .finally(() => {
      running = undefined
    })
  return running
}
