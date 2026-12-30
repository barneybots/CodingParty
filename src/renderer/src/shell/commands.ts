import { t, type Key } from '@shared/i18n'
import type { SkillInfo } from '@shared/ipc'
import { useWorkspace } from '../store/workspace'
import { terminals, targets, send, setAllowAll, undoLast, waitingAgents } from './agents'
import { choose, fillLine, openSide, openTab, say, useShell, type TabId } from './state'
import { fold } from './refs'
import { petMenu } from './Pet'
import { newAgent } from './wizard'
import { skillsOf } from './suggest'

export interface Command {
  id: string
  pt: string
  en: string
  // Funciona antes de escolher um projeto
  anywhere?: boolean
  run(arg: string): unknown
}

const ALLOW_WORDS: Record<string, 'on' | 'off'> = { on: 'on', ligar: 'on', liga: 'on', off: 'off', desligar: 'off', desliga: 'off' }

export async function allowAll(arg: string): Promise<void> {
  const { allow } = useShell.getState()
  let want: 'on' | 'off' | null | undefined = ALLOW_WORDS[fold(arg)]
  if (arg && !want) return say(t('con.all.usage'))
  want ??= await choose<'on' | 'off' | null>(t(allow.mode ? 'con.all.isOn' : 'con.all.isOff'), [
    allow.mode ? { label: t('con.all.turnOffLabel'), hint: '/all off', value: 'off' } : { label: t('con.all.turnOnLabel'), hint: '/all on', value: 'on' },
    { label: t('con.leave'), value: null }
  ])
  if (!want) return
  if (want === 'off') return allow.mode ? setAllowAll(undefined) : say(t('con.all.alreadyOff'))
  if (allow.mode) return say(t('con.all.alreadyOn'), { label: t('con.all.turnOff'), run: () => void setAllowAll(undefined) })
  // Só pergunta na primeira vez em cada projeto
  const how = allow.choice ?? (await choose<'trava' | 'total'>(t('con.all.how'), [
    { label: t('con.all.total'), hint: t('con.all.totalHint'), value: 'total', danger: true },
    { label: t('con.all.guard'), hint: t('con.all.guardHint'), value: 'trava' }
  ]))
  if (how) await setAllowAll(how)
}

const tab = (id: TabId) => (): void => openTab(id)

const list: Command[] = [
  { id: 'new', pt: 'novo', en: 'new', run: (arg) => newAgent(arg) },
  { id: 'all', pt: 'all', en: 'all', run: allowAll },
  { id: 'team', pt: 'equipe', en: 'team', run: tab('team') },
  { id: 'pending', pt: 'pendencias', en: 'pending', run: () => openSide('pending') },
  { id: 'settings', pt: 'config', en: 'settings', anywhere: true, run: () => openSide('settings') },
  { id: 'projects', pt: 'projetos', en: 'projects', anywhere: true, run: () => useShell.setState({ projects: true }) },
  { id: 'pet', pt: 'pet', en: 'pet', anywhere: true, run: () => void petMenu() },
  { id: 'undo', pt: 'desfazer', en: 'undo', run: undoLast },
  { id: 'help', pt: 'ajuda', en: 'help', anywhere: true, run: () => openSide('help') }
]

// Cada ferramenta registra os comandos dela
export function register(...commands: Command[]): void {
  const at = list.findIndex((command) => command.id === 'pending')
  list.splice(at, 0, ...commands)
}
export const commands = (): Command[] => list

const lang = (): 'pt' | 'en' => useWorkspace.getState().prefs.language
export const nameOfCommand = (command: Command): string => command[lang()]
export const hintOf = (command: Command): string => t(`con.cmd.${command.id}` as Key)

// Quantas letras separam duas palavras
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let k = 1; k <= b.length; k++) next[k] = Math.min(next[k - 1] + 1, row[k] + 1, row[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

// "ok": rodou. "missing": não existe. "folder": precisa de um projeto aberto
export async function runCommand(text: string): Promise<'ok' | 'missing' | 'folder'> {
  const [, name, arg] = /^\/(\S*)\s*([\s\S]*)$/.exec(text)!
  const clean = fold(name)
  const found = list.find((command) => command.pt === clean || command.en === clean)
  if (found) {
    if (!found.anywhere && !useWorkspace.getState().loaded) return 'folder'
    await found.run(arg.trim())
    return 'ok'
  }
  if (!useWorkspace.getState().loaded) return 'folder'
  const [agent] = targets()
  if (agent) {
    const skills: SkillInfo[] = await skillsOf(agent)
    if (skills.some((skill) => fold(skill.name) === clean && skill.owner === agent.data.kind)) {
      send([agent], text)
      return 'ok'
    }
  }
  const near = list
    .map((command) => ({ command, far: Math.min(distance(clean, command.pt), distance(clean, command.en)) }))
    .filter(({ far }) => far <= 2 && far < clean.length)
    .sort((a, b) => a.far - b.far)[0]?.command
  // O programa do agente também tem comandos dele (/model, /clear…)
  const toAgent = agent && { label: t('con.command.toAgent', { name: agent.data.title }), run: () => (fillLine(''), void send([agent], text)) }
  const actions = [
    ...(near ? [{ label: `/${nameOfCommand(near)}`, run: () => (fillLine(''), void near.run('')) }] : []),
    ...(toAgent ? [toAgent] : []),
    { label: t('con.command.list'), run: () => openSide('help') }
  ]
  say(t(near ? 'con.command.near' : 'con.command.unknown', { name, near: near && nameOfCommand(near) }), ...actions)
  return 'missing'
}

export const nextWaiting = () => waitingAgents()[0]
export const hasAgents = (): boolean => terminals().length > 0
