// Soma os tokens que cada agente gastou hoje e nos últimos 7 dias, lendo só os registros de uso
// que os próprios agentes guardam neste computador (nunca credenciais). Roda num processo à parte
// (pode demorar com históricos grandes) e devolve o resultado em JSON. Nada sai do computador.
//
// Conta entrada, saída e escrita de cache. Leitura de cache fica de fora: repete o mesmo contexto
// a cada resposta e faria os números parecerem dezenas de vezes maiores.

const { createReadStream, existsSync, readdirSync, statSync } = require('node:fs')
const { homedir } = require('node:os')
const { join } = require('node:path')
const readline = require('node:readline')

const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const DEADLINE = Date.now() + 45_000
const MAX_MODELS = 4

const now = new Date()
const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
const weekAgo = now.getTime() - WEEK_MS

function newTotals() {
  return { today: 0, week: 0, models: {} }
}

function add(totals, at, tokens, model) {
  if (!(at >= weekAgo) || !(tokens > 0)) return
  totals.week += tokens
  if (at >= today) totals.today += tokens
  if (model) totals.models[model] = (totals.models[model] ?? 0) + tokens
}

function finish(totals) {
  const models = Object.entries(totals.models)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_MODELS)
    .map(([name, tokens]) => ({ name, tokens }))
  return { today: totals.today, week: totals.week, models }
}

// Arquivos .jsonl mexidos nos últimos 7 dias, em qualquer profundidade
function recentFiles(dir, found = []) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return found
  }
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) recentFiles(path, found)
    else if (entry.name.endsWith('.jsonl')) {
      try {
        if (statSync(path).mtimeMs >= weekAgo) found.push(path)
      } catch {
        // o arquivo sumiu no meio da leitura
      }
    }
  }
  return found
}

async function eachLine(path, marker, handle) {
  const lines = readline.createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity })
  for await (const line of lines) {
    if (Date.now() > DEADLINE) {
      lines.close()
      return
    }
    if (!line.includes(marker)) continue
    try {
      handle(JSON.parse(line))
    } catch {
      // linha cortada: o agente ainda estava escrevendo
    }
  }
}

async function scanClaude() {
  const dir = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects')
  if (!existsSync(dir)) return null
  const totals = newTotals()
  // A mesma resposta aparece em várias linhas, uma por bloco de conteúdo
  const seen = new Set()
  for (const file of recentFiles(dir)) {
    await eachLine(file, '"usage"', (entry) => {
      const message = entry.message
      const usage = message?.usage
      if (entry.type !== 'assistant' || !usage) return
      const key = message.id ? `${message.id}:${entry.requestId ?? ''}` : null
      if (key) {
        if (seen.has(key)) return
        seen.add(key)
      }
      const tokens = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.output_tokens ?? 0)
      add(totals, Date.parse(entry.timestamp), tokens, message.model === '<synthetic>' ? undefined : message.model)
    })
  }
  return finish(totals)
}

async function scanCodex() {
  const dir = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions')
  if (!existsSync(dir)) return null
  const totals = newTotals()
  for (const file of recentFiles(dir)) {
    let model
    // O mesmo total pode ser repetido: só conta quando ele muda
    let lastTotal = -1
    await eachLine(file, '"payload"', (entry) => {
      const payload = entry.payload
      if (entry.type === 'turn_context' && payload?.model) model = payload.model
      if (payload?.type !== 'token_count' || !payload.info) return
      const { last_token_usage: last, total_token_usage: total } = payload.info
      if (!last || total?.total_tokens === lastTotal) return
      lastTotal = total?.total_tokens ?? -1
      const tokens = (last.input_tokens ?? 0) - (last.cached_input_tokens ?? 0) + (last.output_tokens ?? 0)
      add(totals, Date.parse(entry.timestamp), tokens, model)
    })
  }
  return finish(totals)
}

function scanOpenCode() {
  const base = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  const file = join(base, 'opencode', 'opencode.db')
  if (!existsSync(file)) return null
  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(file, { readOnly: true, timeout: 3000 })
  try {
    const totals = newTotals()
    // Só a tabela de mensagens, e dela só o modelo, os tokens e a hora
    const rows = db
      .prepare(
        `SELECT json_extract(data, '$.modelID') AS model, json_extract(data, '$.tokens') AS tokens, time_created AS at
         FROM message WHERE time_created >= ? AND json_extract(data, '$.role') = 'assistant'`
      )
      .all(weekAgo)
    for (const row of rows) {
      const t = row.tokens ? JSON.parse(row.tokens) : null
      if (t) add(totals, row.at, (t.input ?? 0) + (t.output ?? 0) + (t.reasoning ?? 0) + (t.cache?.write ?? 0), row.model)
    }
    return finish(totals)
  } finally {
    db.close()
  }
}

async function attempt(scan) {
  try {
    return await scan()
  } catch {
    return null
  }
}

async function main() {
  const [claude, codex, opencode] = [await attempt(scanClaude), await attempt(scanCodex), await attempt(scanOpenCode)]
  process.stdout.write(JSON.stringify({ claude, codex, opencode }))
}

main()
