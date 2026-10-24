import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { SecondBrainInfo } from '@shared/ipc'

// Segundo cérebro: uma pasta de notas (normalmente um cofre do Obsidian) que agentes com o
// papel certo leem antes de planejar e onde registram o que foi feito.

// Notas de entrada procuradas na raiz da pasta, nesta ordem
const ENTRY_NOTES = ['Início.md', 'Inicio.md', 'Home.md', 'Index.md', 'README.md', 'Leia-me.md']
const MAX_SCAN = 5000

function countNotes(dir: string, budget = { left: MAX_SCAN }): number {
  let count = 0
  let entries: string[] = []
  try {
    entries = readdirSync(dir)
  } catch {
    return 0
  }
  for (const name of entries) {
    if (budget.left-- <= 0) break
    if (name.startsWith('.')) continue // .obsidian, .git, .trash
    const full = join(dir, name)
    try {
      if (statSync(full).isDirectory()) count += countNotes(full, budget)
      else if (name.toLowerCase().endsWith('.md')) count++
    } catch {
      // arquivo inacessível: ignora
    }
  }
  return count
}

export function inspectSecondBrain(dir: string): SecondBrainInfo {
  if (!dir || !existsSync(dir) || !statSync(dir).isDirectory()) return { exists: false, notes: 0 }
  const files = readdirSync(dir)
  const entry = ENTRY_NOTES.map((n) => files.find((f) => f.toLowerCase() === n.toLowerCase())).find(Boolean)
  return { exists: true, entry, notes: countNotes(dir) }
}

// Instruções para um agente que usa o segundo cérebro
export function secondBrainBriefing(dir: string, entry: string | undefined, onlyWritesThere: boolean): string {
  const start = entry ? `leia a nota ${entry} dessa pasta` : 'leia as notas principais dessa pasta'
  return [
    `O usuário mantém um segundo cérebro (notas do Obsidian) na pasta ${dir}, e você tem acesso a ela.`,
    `Antes de planejar uma tarefa nova, ${start} e siga o que ela indica (como o usuário gosta de trabalhar e a nota do projeto em questão); respeite essas regras.`,
    'Quando concluir algo relevante, registre no segundo cérebro seguindo o formato das notas que já existem (decisões, linha do tempo, nota do projeto), com a data de hoje.',
    'Não apague nem reorganize notas existentes; só acrescente ou atualize o necessário.',
    ...(onlyWritesThere ? ['Essa é a única pasta em que você mesmo escreve arquivos: o trabalho nos projetos é feito pelos outros agentes.'] : [])
  ].join(' ')
}
