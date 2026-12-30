// O que se lê nos textos do Git e dos terminais

export interface Hunk {
  // O trecho pronto para desfazer sozinho
  patch: string
  title: string
  lines: { sign: string; text: string; at: number }[]
}

export function hunksOf(patch: string): Hunk[] {
  const lines = patch.split('\n')
  const first = lines.findIndex((line) => line.startsWith('@@'))
  if (first < 0) return []
  const head = lines.slice(0, first).join('\n')
  const hunks: Hunk[] = []
  let raw: string[] = []
  let [before, after] = [0, 0]
  const close = (): void => {
    const hunk = hunks.at(-1)
    if (hunk) hunk.patch = `${head}\n${raw.join('\n')}\n`
  }
  for (const line of lines.slice(first)) {
    const start = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line)
    if (start) {
      close()
      raw = [line]
      ;[before, after] = [Number(start[1]), Number(start[2])]
      hunks.push({ patch: '', title: start[3].trim(), lines: [] })
    } else if (/^[ +-]/.test(line)) {
      raw.push(line)
      const sign = line[0]
      hunks.at(-1)!.lines.push({ sign, text: line.slice(1), at: sign === '-' ? before : after })
      if (sign !== '+') before++
      if (sign !== '-') after++
    } else if (line.startsWith('\\')) raw.push(line)
  }
  close()
  return hunks
}

export interface ScreenOption {
  key: string
  label: string
  marked: boolean
}

// "❯ 1. Yes" / "  2. No": a última lista numerada da tela, para quem não avisa por outro caminho
export function screenOptions(screen: string): ScreenOption[] {
  let list: ScreenOption[] = []
  for (const line of screen.split('\n')) {
    const match = /^[\s│|┃]*([❯›>▸▶●*]?)\s*([1-9])[.)]\s+(\S.*?)[\s│|┃]*$/.exec(line)
    if (!match) continue
    const [, mark, key, label] = match
    if (key === '1') list = []
    if (Number(key) === list.length + 1) list.push({ key, label: label.slice(0, 90), marked: Boolean(mark) })
  }
  // Sem marca nenhuma é só uma lista no texto da resposta
  return list.length > 1 && list.some((option) => option.marked) ? list : []
}
