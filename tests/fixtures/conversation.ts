import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ConversationReader, findCodexSession } from '../../src/core/conversation'

const root = mkdtempSync(join(tmpdir(), 'codingparty-conversa-'))
test.after(() => {
  try {
    rmSync(root, { recursive: true, force: true })
  } catch {
    // O leitor mantém o banco do OpenCode aberto enquanto o app vive
  }
})
const lines = (...rows) => rows.map((line) => JSON.stringify(line) + '\n').join('')
const shape = (chat) => chat.entries.map(({ role, text, tool, result, error, change }) => ({ role, text, ...(tool ? { tool, result, error: Boolean(error), change: change && [change.added, change.removed] } : {}) }))
const timestamp = '2026-12-29T12:00:00.000Z'

test('Claude Code: falas, ferramentas com o que mudou, e só o que é novo', () => {
  const file = join(root, 'claude.jsonl')
  const said = (type, content, more = {}) => ({ type, timestamp, message: { role: type, content }, ...more })
  writeFileSync(file, lines(
    said('user', 'Troque o preço'),
    said('user', 'interno', { isMeta: true }),
    said('assistant', [{ type: 'text', text: 'Vou trocar.' }, { type: 'tool_use', id: 'a', name: 'Edit', input: { file_path: 'p.txt', old_string: '10', new_string: '12\n13' } }]),
    said('user', [{ type: 'tool_result', tool_use_id: 'a', content: 'ok' }])
  ))
  const reader = new ConversationReader()
  const chat = reader.read('claude', file)
  assert.deepEqual(shape(chat), [
    { role: 'user', text: 'Troque o preço' }, { role: 'assistant', text: 'Vou trocar.' },
    { role: 'tool', text: chat.entries[2].text, tool: 'Edit', result: 'ok', error: false, change: [2, 1] }
  ])
  assert.equal(reader.read('claude', file, chat.rev), null)
  // Linha pela metade espera o resto
  const next = lines(said('assistant', 'Pronto.'))
  appendFileSync(file, next.slice(0, 30))
  assert.equal(reader.read('claude', file, chat.rev), null)
  appendFileSync(file, next.slice(30))
  assert.equal(reader.read('claude', file, chat.rev).entries.at(-1).text, 'Pronto.')
})

test('Codex: falas e patch; o contexto que ele injeta não vira fala da pessoa', () => {
  const file = join(root, 'codex.jsonl')
  const item = (payload) => ({ type: 'response_item', timestamp, payload })
  const patch = '*** Begin Patch\n*** Update File: preco.txt\n@@\n-10\n+12\n*** End Patch'
  writeFileSync(file, lines(
    { type: 'session_meta', timestamp, payload: { source: 'cli', cwd: root, timestamp } },
    item({ type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'regras' }] }),
    item({ type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>\n  <cwd>x</cwd>\n</environment_context>' }] }),
    item({ type: 'message', role: 'user', content: [{ type: 'input_text', text: '<image name=[Image #1]>' }, { type: 'input_image' }, { type: 'input_text', text: '</image>' }, { type: 'input_text', text: 'Troque o preço' }] }),
    item({ type: 'custom_tool_call', call_id: 'c', name: 'apply_patch', input: patch }),
    item({ type: 'custom_tool_call_output', call_id: 'c', output: 'Done!' }),
    item({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Feito.' }] })
  ))
  assert.deepEqual(shape(new ConversationReader().read('codex', file)), [
    { role: 'user', text: 'Troque o preço' },
    { role: 'tool', text: 'preco.txt', tool: 'apply_patch', result: 'Done!', error: false, change: [1, 1] },
    { role: 'assistant', text: 'Feito.' }
  ])
})

test('Codex: a conversa é achada pela pasta e pela hora, uma por terminal', () => {
  const start = Date.now() - 60_000
  const day = join(root, 'sessoes', '2026', '12', '29')
  mkdirSync(day, { recursive: true })
  const make = (name, cwd, at, source = 'cli') => {
    const path = join(day, `${name}.jsonl`)
    writeFileSync(path, lines({ type: 'session_meta', payload: { source, cwd, timestamp: new Date(at).toISOString() } }))
    return path
  }
  const old = make('antiga', 'C:\\loja', start - 3600_000)
  utimesSync(old, new Date(start - 3600_000), new Date(start - 3600_000))
  make('outra', 'C:\\horta', start + 1000)
  make('auxiliar', 'C:\\loja', start + 1000, { subagent: 'x' })
  const [a, b] = [make('a', 'c:/loja/', start + 2000), make('b', 'C:\\loja', start + 3000)]
  const find = (taken = [], resumed = false) => findCodexSession('C:\\loja', start, resumed, new Set(taken), join(root, 'sessoes'))
  assert.equal(find(), a)
  assert.equal(find([a]), b)
  assert.equal(find([a, b]), undefined)
})

test('OpenCode: lê o banco dele, sem escrever', () => {
  const home = join(root, 'dados')
  mkdirSync(join(home, 'opencode'), { recursive: true })
  const db = new DatabaseSync(join(home, 'opencode', 'opencode.db'))
  db.exec(`CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, seq INT, time_created INT, time_updated INT, data TEXT);
    CREATE TABLE session_part (message_id TEXT, session_id TEXT, type TEXT, ordinal INT, time_created INT, time_updated INT, data TEXT)`)
  const message = db.prepare('INSERT INTO session_message VALUES (?, ?, ?, ?, 1, 1, ?)')
  message.run('m1', 's1', 'user', 1, JSON.stringify({ text: 'Oi' }))
  message.run('m2', 's1', 'assistant', 2, '{}')
  message.run('m3', 's2', 'user', 1, JSON.stringify({ text: 'Outra conversa' }))
  const part = db.prepare('INSERT INTO session_part VALUES (?, ?, ?, ?, 1, 1, ?)')
  part.run('m2', 's1', 'tool', 1, JSON.stringify({ id: 't', name: 'write', state: { status: 'completed', input: { filePath: 'a.txt', content: 'x' }, content: 'ok' } }))
  part.run('m2', 's1', 'text', 2, JSON.stringify({ text: 'Criei.' }))
  const before = process.env.XDG_DATA_HOME
  process.env.XDG_DATA_HOME = home
  try {
    const reader = new ConversationReader()
    const chat = reader.read('opencode', 's1')
    assert.deepEqual(chat.entries.map(({ role }) => role), ['user', 'tool', 'assistant'])
    assert.equal(chat.entries[1].change.added, 1)
    assert.equal(reader.read('opencode', 's1', chat.rev), null)
    assert.deepEqual(reader.read('opencode', 'nada').entries, [])
  } finally {
    if (before === undefined) delete process.env.XDG_DATA_HOME
    else process.env.XDG_DATA_HOME = before
    db.close()
  }
})
