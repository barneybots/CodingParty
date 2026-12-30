import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ActivityEntry } from '@shared/ipc'

// O que aconteceu em cada projeto (mensagens entre agentes, notas, tarefas, imagens), uma linha por
// vez em atividade\<projeto>.jsonl. Vale também para os projetos que não estão na tela.

export const ACTIVITY_KEPT = 300

export class ActivityLog {
  constructor(private dir: () => string) {}

  private file(id: string): string {
    if (!/^[\w-]+$/.test(id)) throw new Error(`id de projeto inválido: ${id}`)
    return join(this.dir(), `${id}.jsonl`)
  }

  add(id: string, entry: ActivityEntry): void {
    try {
      mkdirSync(this.dir(), { recursive: true })
      // A quebra vem antes: se a última linha foi cortada por uma queda, esta não gruda nela
      appendFileSync(this.file(id), `\n${JSON.stringify(entry)}`, 'utf8')
    } catch (err) {
      console.error('Falha ao guardar a atividade:', err)
    }
  }

  // Do mais novo para o mais antigo
  read(id: string): ActivityEntry[] {
    const file = this.file(id)
    if (!existsSync(file)) return []
    try {
      const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean)
      const kept = lines.slice(-ACTIVITY_KEPT)
      if (lines.length > ACTIVITY_KEPT * 2) writeFileSync(file, kept.join('\n'), 'utf8')
      return kept.flatMap((line) => {
        try {
          return [JSON.parse(line) as ActivityEntry]
        } catch {
          // Linha cortada por uma queda
          return []
        }
      }).reverse()
    } catch (err) {
      console.error('Falha ao ler a atividade:', err)
      return []
    }
  }

  forget(id: string): void {
    rmSync(this.file(id), { force: true })
  }
}
