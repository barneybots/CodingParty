import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, beforeEach } from 'node:test'
import { nothing } from './fake-window'
import { useWorkspace } from '../../src/renderer/src/store/workspace'
import * as teams from '../../src/renderer/src/shell/teams'
import { AgentBus } from '../../src/main/bus'

// Quem alcança quem: as equipes da tela de verdade, conferidas pelo bus de verdade. Só o processo
// dos agentes e a janela são de mentira.

const profile = mkdtempSync(join(tmpdir(), 'codingparty-permissoes-'))
process.env.CP_GIT_TEST_PROFILE = profile
after(() => rmSync(profile, { recursive: true, force: true }))

const store = () => useWorkspace.getState()
const agent = (title: string, more = {}): string => store().addTerminal({ title, kind: 'claude', cwd: 'C:\\loja', ...more })
let bus: any
const delivered: [string, string][] = []

beforeEach(() => {
  useWorkspace.setState({ workspaceId: 'ws', loaded: true, nodes: [], edges: [] })
  delivered.length = 0
  bus = new AgentBus({ activity() {}, boardUpdate() {}, guardRequest() {}, noteAppend() {}, bandRequest() {}, agentRequest() {}, guardOff: () => false } as any)
  bus.attach({
    has: () => true, stateOf: () => 'idle', list: () => [],
    submitAgent: async (id: string, text: string) => { delivered.push([id, text]); return true },
    submit: async (id: string, text: string) => { delivered.push([id, text]) }
  }, nothing, nothing)
})

async function ask(from: string, cmd: string, ...args: string[]): Promise<any> {
  bus.setTopology('ws', structuredClone(store().topology()))
  return bus.handle(JSON.stringify({ from, token: bus.tokenFor(from), cmd, args }))
}
const sees = async (from: string, name: string): Promise<boolean> => (await ask(from, 'list')).output.includes(name)
const sends = async (from: string, to: string): Promise<boolean> => (await ask(from, 'send', to, 'oi')).ok

test('na equipe todos conversam; fora dela, ninguém entra', async () => {
  const [ana, bia, caio] = [agent('Ana'), agent('Bia'), agent('Caio')]
  teams.createTeam('Frente', [ana, bia])
  assert.equal(await sends(ana, 'Bia'), true)
  assert.equal(await sends(bia, 'Ana'), true)
  for (const [from, to] of [[ana, 'Caio'], [caio, 'Ana'], [caio, 'Bia']]) assert.equal(await sends(from, to), false, `${from} → ${to}`)
  assert.equal(await sees(caio, 'Ana'), false)
  assert.equal(delivered.length, 2)
})

test('entrar e sair muda o que se alcança, sem deixar sobra', async () => {
  const [ana, bia, caio, davi] = [agent('Ana'), agent('Bia'), agent('Caio'), agent('Davi')]
  const front = teams.createTeam('Frente', [ana, bia])!
  teams.createTeam('Fundo', [caio, davi])
  teams.join(front, caio)
  assert.equal(await sends(caio, 'Ana'), true)
  assert.equal(await sends(caio, 'Davi'), false)
  assert.equal(await sends(davi, 'Caio'), false)
  teams.leave(caio)
  for (const to of ['Ana', 'Bia', 'Davi']) assert.equal(await sends(caio, to), false, to)
  assert.equal(await sends(ana, 'Bia'), true)
  teams.dissolve(front)
  assert.equal(await sends(ana, 'Bia'), false)
  assert.equal(store().edges.length, 0)
})

test('quem coordena manda; os outros não mandam nele nem ganham acesso', async () => {
  const [ana, bia, caio] = [agent('Ana'), agent('Bia'), agent('Caio')]
  const team = teams.createTeam('Frente', [ana, bia, caio], ana)!
  const kinds = () => store().topology().edges.filter((edge) => edge.kind === 'comanda').map(({ a, b }) => [a, b])
  assert.deepEqual(kinds(), [[ana, bia], [ana, caio]])
  // Ana ainda não mandou nada: Bia não tem o que responder
  assert.equal(await sends(bia, 'Ana'), false)
  assert.equal(await sends(ana, 'Bia'), true)
  assert.equal(await sends(bia, 'Ana'), true)
  teams.setLead(team, bia)
  assert.deepEqual(kinds().map((pair) => pair.join()).sort(), [[bia, ana], [bia, caio]].map((pair) => pair.join()).sort())
  teams.setLead(team, undefined)
  assert.deepEqual(kinds(), [])
  // Quem coordenava sai: a equipe fica sem coordenador
  teams.setLead(team, bia)
  teams.leave(bia)
  assert.equal(teams.teamById(team)!.data.lead, undefined)
})

test('notas: sem acesso, só ler e mexer', async () => {
  const [ana, bia, caio] = [agent('Ana'), agent('Bia'), agent('Caio')]
  const note = store().addNote()
  store().renameNode(note, 'Regras')
  store().setNoteText(note, 'usar reais')
  teams.setAccess(note, [ana], 'write')
  teams.setAccess(note, [bia], 'read')
  assert.match((await ask(ana, 'notes')).output, /usar reais/)
  assert.match((await ask(bia, 'notes')).output, /usar reais/)
  assert.doesNotMatch((await ask(caio, 'notes')).output ?? '', /usar reais/)
  assert.equal((await ask(ana, 'note', 'novo')).ok, true)
  assert.equal((await ask(bia, 'note', 'novo')).ok, false)
  assert.equal((await ask(caio, 'note', 'novo')).ok, false)
  teams.setAccess(note, [ana, bia], 'none')
  assert.equal((await ask(ana, 'note', 'novo')).ok, false)
})

test('acesso dado à equipe toda pode ser tirado de um só', async () => {
  const [ana, bia] = [agent('Ana'), agent('Bia')]
  const team = teams.createTeam('Frente', [ana, bia])!
  const note = store().addNote()
  // Como nos projetos da versão 1.x: um cabo só, da nota para a equipe
  useWorkspace.setState({ edges: [...store().edges, { id: 'antigo', source: team, target: note }] })
  assert.deepEqual([teams.accessOf(note, ana), teams.accessOf(note, bia)], ['write', 'write'])
  teams.setAccess(note, [bia], 'none')
  assert.deepEqual([teams.accessOf(note, ana), teams.accessOf(note, bia)], ['write', 'none'])
  assert.equal((await ask(bia, 'note', 'x')).ok, false)
  assert.equal((await ask(ana, 'note', 'x')).ok, true)
})

test('apagar um agente leva embora as permissões dele', () => {
  const [ana, bia, caio] = [agent('Ana'), agent('Bia'), agent('Caio')]
  const team = teams.createTeam('Frente', [ana, bia, caio], ana)!
  store().removeNodes([ana])
  assert.deepEqual(teams.teamById(team)!.data.members, [bia, caio])
  assert.equal(teams.teamById(team)!.data.lead, undefined)
  assert.ok(!store().edges.some((edge) => edge.source === ana || edge.target === ana))
  store().removeNodes([bia, caio])
  assert.equal(teams.teamById(team), undefined)
})

test('um agente não se passa por outro', async () => {
  const [ana, bia, caio] = [agent('Ana'), agent('Bia'), agent('Caio')]
  teams.createTeam('Frente', [ana, bia])
  bus.setTopology('ws', structuredClone(store().topology()))
  const reply = await bus.handle(JSON.stringify({ from: ana, token: bus.tokenFor(caio), cmd: 'send', args: ['Bia', 'oi'] }))
  assert.equal(reply.ok, false)
  assert.equal(delivered.length, 0)
})
