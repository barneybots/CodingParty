import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import type { BrainNote, SecondBrainInfo } from '@shared/ipc'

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

// ---------- Painel do segundo cérebro ----------

// Notas mais recentes da pasta (as que os agentes acabaram de registrar aparecem primeiro)
export function recentNotes(dir: string, limit = 40): BrainNote[] {
  if (!dir || !existsSync(dir)) return []
  const found: BrainNote[] = []
  const walk = (folder: string, budget = { left: MAX_SCAN }): void => {
    let entries: string[] = []
    try {
      entries = readdirSync(folder)
    } catch {
      return
    }
    for (const name of entries) {
      if (budget.left-- <= 0 || name.startsWith('.')) continue
      const full = join(folder, name)
      try {
        const st = statSync(full)
        if (st.isDirectory()) walk(full, budget)
        else if (name.toLowerCase().endsWith('.md')) {
          found.push({ path: relative(dir, full), name: name.replace(/\.md$/i, ''), modified: st.mtimeMs, size: st.size })
        }
      } catch {
        // inacessível: ignora
      }
    }
  }
  walk(dir)
  return found.sort((a, b) => b.modified - a.modified).slice(0, limit)
}

// Caminho dentro da pasta (nada de ..\ saindo dela)
export function insideBrain(dir: string, rel: string): string | undefined {
  const full = resolve(dir, rel)
  const base = resolve(dir)
  return full.toLowerCase().startsWith(base.toLowerCase() + sep.toLowerCase()) && full.toLowerCase().endsWith('.md') ? full : undefined
}

const MAX_NOTE_BYTES = 200 * 1024

export function readNote(dir: string, rel: string): string {
  const full = insideBrain(dir, rel)
  if (!full || !existsSync(full)) return ''
  return readFileSync(full, 'utf8').slice(0, MAX_NOTE_BYTES)
}
