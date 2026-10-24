import { closeSync, openSync, readSync, statSync } from 'node:fs'
import type { AgentUsage } from '@shared/ipc'

// Quanto do contexto cada agente já usou, para o painel de economia.
// Claude Code: a última resposta registrada na conversa (arquivo .jsonl do Claude Code).
// OpenCode: o contador que ele mostra no rodapé ("53.7K (27%)").

const TAIL_BYTES = 1024 * 1024
// Ferramentas de "mão na massa": editar arquivos e rodar comandos
const HANDS_ON = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell'])
const RECENT_MS = 15 * 60 * 1000

function readTail(path: string, bytes: number): string {
  const size = statSync(path).size
  const start = Math.max(0, size - bytes)
  const fd = openSync(path, 'r')
  try {
    const buf = Buffer.alloc(size - start)
    readSync(fd, buf, 0, buf.length, start)
    const text = buf.toString('utf8')
    // Começou no meio de uma linha: descarta o pedaço
    return start > 0 ? text.slice(text.indexOf('\n') + 1) : text
  } finally {
    closeSync(fd)
  }
}

// Janela de contexto: 200 mil tokens; quem já passou disso está num modelo de 1 milhão
const windowFor = (tokens: number): number => (tokens > 200_000 ? 1_000_000 : 200_000)

type Measure = Omit<AgentUsage, 'id' | 'kind'>

export function claudeUsage(transcript: string, now = Date.now()): Measure | undefined {
  let text: string
  try {
    text = readTail(transcript, TAIL_BYTES)
  } catch {
    return undefined
  }
  let last: Measure | undefined
  let output = 0
  let handsOn = 0
  for (const line of text.split('\n')) {
    if (!line.includes('"type":"assistant"')) continue
    let entry: {
      timestamp?: string
      message?: {
        model?: string
        usage?: { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number }
        content?: { type: string; name?: string }[]
      }
    }
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    const u = entry.message?.usage
    if (u) {
      const tokens = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
      output += u.output_tokens ?? 0
      last = { tokens, percent: Math.min(100, Math.round((tokens / windowFor(tokens)) * 100)), model: entry.message?.model }
    }
    const at = entry.timestamp ? Date.parse(entry.timestamp) : 0
    if (now - at <= RECENT_MS) {
      for (const c of entry.message?.content ?? []) if (c.type === 'tool_use' && c.name && HANDS_ON.has(c.name)) handsOn++
    }
  }
  return last ? { ...last, output, handsOn } : undefined
}

// Remove as sequências de cor e posição do terminal, para ler o texto
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[@-Z\\-_]/g

export function openCodeUsage(buffer: string): Measure | undefined {
  const text = buffer.slice(-40_000).replace(ANSI, ' ')
  const matches = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s?([KkMm]?)\s+\((\d{1,3})%\)/g)]
  const m = matches.at(-1)
  if (!m) return undefined
  const mult = /k/i.test(m[2]) ? 1_000 : /m/i.test(m[2]) ? 1_000_000 : 1
  return { tokens: Math.round(parseFloat(m[1].replace(',', '.')) * mult), percent: Math.min(100, Number(m[3])) }
}
