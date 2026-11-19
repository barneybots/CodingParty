import { existsSync, readFileSync, statSync } from 'node:fs'
import type { ChatEntry } from '@shared/ipc'

// Visão de conversa: lê a conversa que o Claude Code grava (.jsonl) e devolve só o que interessa
// a quem lê: o que foi pedido, as respostas, as ferramentas usadas (com um resumo do resultado)
// e as mensagens do CodingParty. Pensamentos e registros internos ficam de fora.

const MAX_ENTRIES = 200
const MAX_BYTES = 4 * 1024 * 1024
const RESULT_PREVIEW = 600

interface Block {
  type: string
  text?: string
  name?: string
  id?: string
  input?: Record<string, unknown>
  tool_use_id?: string
  content?: unknown
  is_error?: boolean
}

// Textos que o Claude Code grava como "do usuário" mas são avisos dele mesmo
const INTERNAL = /^<(local-command|command-|system-reminder|bash-|user-memory)/

function toolSummary(name: string, input: Record<string, unknown> = {}): string {
  const pick = (k: string): string | undefined => (typeof input[k] === 'string' ? (input[k] as string) : undefined)
  return (
    pick('command') ??
    pick('file_path') ??
    pick('path') ??
    pick('pattern') ??
    pick('query') ??
    pick('url') ??
    pick('message') ??
    pick('description') ??
    JSON.stringify(input).slice(0, 200)
  )
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((c) => (c && typeof c === 'object' && 'text' in c ? String((c as { text: unknown }).text) : ''))
      .filter(Boolean)
      .join('\n')
  }
  return ''
}

// Cache por arquivo: só relê quando o arquivo muda
const cache = new Map<string, { mtime: number; size: number; entries: ChatEntry[] }>()

export function readChat(transcript: string): ChatEntry[] {
  if (!existsSync(transcript)) return []
  const st = statSync(transcript)
  const known = cache.get(transcript)
  if (known && known.mtime === st.mtimeMs && known.size === st.size) return known.entries

  let text = readFileSync(transcript, 'utf8')
  if (text.length > MAX_BYTES) text = text.slice(text.indexOf('\n', text.length - MAX_BYTES) + 1)

  const entries: ChatEntry[] = []
  const tools = new Map<string, ChatEntry>()
  for (const line of text.split('\n')) {
    if (!line.startsWith('{')) continue
    let row: { type?: string; isMeta?: boolean; timestamp?: string; message?: { content?: string | Block[] } }
    try {
      row = JSON.parse(line)
    } catch {
      continue
    }
    if ((row.type !== 'user' && row.type !== 'assistant') || row.isMeta || !row.message) continue
    const at = row.timestamp ? Date.parse(row.timestamp) : 0
    const content = row.message.content
    const blocks: Block[] = typeof content === 'string' ? [{ type: 'text', text: content }] : (content ?? [])

    for (const b of blocks) {
      if (b.type === 'text' && b.text?.trim()) {
        const t = b.text.trim()
        if (row.type === 'user' && INTERNAL.test(t)) continue
        // O briefing digitado abre a primeira mensagem, em português ou em inglês (idioma do app na abertura)
        const role = row.type === 'assistant' ? 'assistant' : /^\[(CodingParty|SpacePart)\]/.test(t) || /^(Você está rodando dentro do|You are running inside) (CodingParty|SpacePart)/.test(t) ? 'spacepart' : 'user'
        // Respostas seguidas do assistente viram um bloco só
        const last = entries.at(-1)
        if (role === 'assistant' && last?.role === 'assistant') last.text += `\n\n${t}`
        else entries.push({ role, text: t, at })
      } else if (b.type === 'tool_use' && b.name) {
        const entry: ChatEntry = { role: 'tool', text: toolSummary(b.name, b.input), tool: b.name.replace(/^mcp__spacepart__/, ''), at }
        entries.push(entry)
        if (b.id) tools.set(b.id, entry)
      } else if (b.type === 'tool_result' && b.tool_use_id) {
        const tool = tools.get(b.tool_use_id)
        if (!tool) continue
        const result = resultText(b.content).trim()
        tool.result = result.length > RESULT_PREVIEW ? `${result.slice(0, RESULT_PREVIEW)}…` : result
        if (b.is_error) tool.error = true
      }
    }
  }
  const last = entries.slice(-MAX_ENTRIES)
  cache.set(transcript, { mtime: st.mtimeMs, size: st.size, entries: last })
  return last
}
