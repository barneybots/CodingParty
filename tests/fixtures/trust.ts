import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import test from 'node:test'
import { AgentTrust } from '../../src/main/agent-trust'

const root = mkdtempSync(join(tmpdir(), 'codingparty-confianca-'))
test.after(() => rmSync(root, { recursive: true, force: true }))
let n = 0
function world(claude) {
  const at = (...parts) => join(root, String(n), ...parts)
  n++
  for (const dir of ['casa/.gemini/antigravity-cli', 'loja', 'baixada/.claude', 'baixada/sub', 'baixada/.git']) mkdirSync(at(dir), { recursive: true })
  writeFileSync(at('baixada', '.claude', 'settings.json'), '{}')
  if (claude) writeFileSync(at('casa', '.claude.json'), claude)
  const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
  return { at, json, claude: at('casa', '.claude.json'), agy: at('casa', '.gemini', 'antigravity-cli', 'settings.json'), open: () => new AgentTrust(at('pastas.json'), at('casa')) }
}
const slash = (path) => path.replace(/\\/g, '/')

test('pasta comum vale na hora, para todos os agentes, e continua valendo ao reabrir', () => {
  const w = world(JSON.stringify({ outra: 1, projects: { 'C:/x': { a: 1 } } }))
  const trust = w.open()
  assert.deepEqual(trust.prepare('grok', w.at('loja')), [])
  assert.equal(trust.choose(w.at('loja')).state, 'yes')
  assert.deepEqual(trust.prepare('claude', w.at('loja')), [])
  assert.deepEqual(trust.prepare('agy', w.at('loja')), [])
  assert.deepEqual(trust.prepare('grok', w.at('loja')), ['--trust'])
  assert.deepEqual(trust.prepare('pi', w.at('loja')), ['--approve'])
  assert.deepEqual(w.json(w.claude), { outra: 1, projects: { 'C:/x': { a: 1 }, [slash(w.at('loja'))]: { hasTrustDialogAccepted: true } } })
  assert.deepEqual(w.json(w.agy), { trustedWorkspaces: [w.at('loja')] })
  assert.equal(existsSync(`${w.claude}.lock`), false)
  assert.equal(w.json(w.at('pastas.json.claude.antes')).outra, 1)
  assert.equal(w.open().has(w.at('loja').toUpperCase()), true)
})

test('pasta que traz configuração própria espera a resposta, mesmo escolhendo uma pasta de dentro', () => {
  const w = world('{}')
  const trust = w.open()
  for (const folder of [w.at('baixada'), w.at('baixada', 'sub')]) assert.deepEqual(trust.choose(folder), { state: 'ask', found: ['.claude/settings.json'] })
  trust.prepare('claude', w.at('baixada'))
  assert.equal(readFileSync(w.claude, 'utf8'), '{}')
  trust.answer(w.at('baixada'), false)
  assert.equal(trust.choose(w.at('baixada')).state, 'no')
  trust.answer(w.at('baixada'), true)
  assert.equal(trust.choose(w.at('baixada')).state, 'yes')
})

test('cópia isolada segue o projeto; disco inteiro e pasta da pessoa nunca entram', () => {
  const w = world('{}')
  const trust = w.open()
  trust.choose(w.at('loja'))
  assert.equal(trust.has(w.at('loja.andares', 'teste')), true)
  assert.equal(trust.has(w.at('outra.andares', 'teste')), false)
  for (const wide of [parse(root).root, w.at('casa'), w.at()]) {
    assert.equal(trust.choose(wide).state, 'no')
    trust.answer(wide, true)
    assert.equal(trust.has(wide), false)
  }
})

test('configuração que não dá para ler fica como está', () => {
  const w = world('{ quebrado')
  const trust = w.open()
  trust.choose(w.at('loja'))
  const { error } = console
  console.error = () => {}
  trust.prepare('claude', w.at('loja'))
  console.error = error
  assert.equal(readFileSync(w.claude, 'utf8'), '{ quebrado')
})
