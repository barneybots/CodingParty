import { lstatSync } from 'node:fs'
import { join } from 'node:path'

// Acha um programa no PATH olhando as pastas direto, sem abrir outro processo. O "where" do
// Windows levava uma fração de segundo por procura e, enquanto isso, o app inteiro ficava parado
// (todos os terminais, não só o que estava abrindo).

// Na ordem do Windows. Só executáveis de verdade: o atalho .ps1 que o npm cria é bloqueado pela
// política padrão de execução do PowerShell.
const EXTENSIONS = ['.com', '.exe', '.bat', '.cmd']

// lstat: os atalhos da Microsoft Store (WindowsApps) são links que o stat comum não consegue seguir
function isFile(path: string): boolean {
  try {
    return !lstatSync(path).isDirectory()
  } catch {
    return false
  }
}

function folders(path: string, env: NodeJS.ProcessEnv): string[] {
  return path
    .split(';')
    .map((dir) => dir.trim().replace(/^"|"$/g, '').replace(/%([^%]+)%/g, (all, name: string) => env[name] ?? all))
    .filter(Boolean)
}

export function createFinder(path: string, env: NodeJS.ProcessEnv = process.env): (name: string) => string | null {
  const dirs = folders(path, env)
  // Só guarda o que achou: um agente instalado com o app aberto precisa ser encontrado depois
  const found = new Map<string, string>()
  return (name) => {
    const known = found.get(name)
    if (known && isFile(known)) return known
    const names = EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext)) ? [name] : EXTENSIONS.map((ext) => name + ext)
    for (const dir of dirs) {
      for (const candidate of names) {
        const file = join(dir, candidate)
        if (!isFile(file)) continue
        found.set(name, file)
        return file
      }
    }
    found.delete(name)
    return null
  }
}
