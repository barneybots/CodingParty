import { AGENT_LABELS, type AgentKind, type SkillInfo } from '@shared/ipc'
import { t, type Key } from '@shared/i18n'
import { promptsFor } from '../dialogs/PromptsDialog'
import { useWorkspace, type BoardFlowNode, type TerminalFlowNode } from '../store/workspace'
import { everyone, stateNow, targets, terminals } from './agents'
import { focusedPane } from './panes'
import { findTalk } from './talks'
import { commands, hintOf, nameOfCommand } from './commands'
import { projectFolder } from './projects'
import { fold } from './refs'

// Sugestões da linha: / comandos e skills, @ agentes, $ pedidos salvos, # coisas do projeto

export interface Suggestion {
  name: string
  hint: string
  tag: string
  find: string
  // O que entra no lugar do que foi digitado
  insert: string
  // Comando do app: Enter já roda
  command?: string
}

const SKILLS_MS = 60_000
const skillCache = new Map<string, { at: number; list: Promise<SkillInfo[]> }>()

export function skillsOf(agent: TerminalFlowNode): Promise<SkillInfo[]> {
  const { kind, cwd, host } = agent.data
  if (kind === 'shell' || (host && host.type !== 'local')) return Promise.resolve([])
  const key = `${kind}:${cwd}`
  let known = skillCache.get(key)
  if (!known || Date.now() - known.at > SKILLS_MS) {
    known = { at: Date.now(), list: window.spacepart.app.skills(kind, cwd).catch(() => []) }
    skillCache.set(key, known)
  }
  return known.list
}

// Como cada agente chama uma skill dele
function nativeCall(kind: AgentKind, skill: SkillInfo): string {
  if (kind === 'codex') return `$${skill.name}`
  if ((kind === 'kimi' || kind === 'pi') && skill.type === 'skill') return `/skill:${skill.name}`
  return `/${skill.name}`
}

// Skill de outro agente: pede para ler o arquivo e seguir (nada é instalado)
const foreignCall = (skill: SkillInfo): string =>
  t(skill.type === 'skill' ? 'agenttext.composer.foreignSkill' : 'agenttext.composer.foreignInstruction', { path: skill.path.replace(/\\/g, '/'), name: skill.name }).trim()

async function filesIn(query: string): Promise<Suggestion[]> {
  const root = findTalk(focusedPane()?.talk?.id)?.folder || projectFolder()
  if (!root) return []
  const folder = query.includes('/') ? query.slice(0, query.lastIndexOf('/') + 1) : ''
  const { entries } = await window.spacepart.files.list(`${root}\\${folder.replace(/\//g, '\\')}`)
  return entries.map((entry) => {
    const path = `${folder}${entry.name}${entry.folder ? '/' : ''}`
    return { name: `#${path}`, hint: '', tag: t(entry.folder ? 'con.tag.folder' : 'con.tag.file'), find: path, insert: entry.folder ? `#${path}` : path }
  })
}

export interface Trigger {
  mark: '/' | '@' | '$' | '#'
  query: string
  start: number
}

export function triggerAt(before: string): Trigger | null {
  const match = /(^|\s)([/@$#])([^\s]*)$/.exec(before)
  if (!match || (match[2] === '/' && match[1])) return null
  return { mark: match[2] as Trigger['mark'], query: match[3], start: before.length - match[3].length - 1 }
}

export async function suggest({ mark, query }: Trigger): Promise<Suggestion[]> {
  const { nodes: all, prefs, workspaceId } = useWorkspace.getState()
  // Num painel, só o que o agente dele alcança
  const talk = findTalk(focusedPane()?.talk?.id)
  const nodes = talk && talk.workspaceId !== workspaceId ? [] : all
  const clean = fold(query)
  let items: Suggestion[]
  if (mark === '/') {
    items = commands().map((command) => ({
      name: `/${nameOfCommand(command)}`, hint: hintOf(command), tag: 'app', find: `${command.pt} ${command.en}`, insert: `/${nameOfCommand(command)}`, command: nameOfCommand(command)
    }))
    const [agent] = targets()
    for (const skill of agent ? await skillsOf(agent) : []) {
      const own = skill.owner === agent.data.kind
      items.push({
        name: `/${skill.name}`, hint: skill.description, find: skill.name,
        tag: t('con.tag.skill', { name: own ? agent.data.title : AGENT_LABELS[skill.owner] }),
        insert: own ? nativeCall(agent.data.kind, skill) : foreignCall(skill)
      })
    }
  } else if (mark === '@' && talk) return []
  else if (mark === '@') {
    items = terminals().map((agent) => ({
      name: `@${agent.data.title}`, hint: AGENT_LABELS[agent.data.kind], tag: t(`con.state.${stateNow(agent)}` as Key), find: agent.data.title, insert: `@${agent.data.title}`
    }))
    if (everyone().length > 1) items.push({ name: `@${t('con.everyone')}`, hint: t('con.everyoneHint'), tag: '', find: 'todos all', insert: `@${t('con.everyone')}` })
  } else if (mark === '$') {
    items = promptsFor(prefs.savedPrompts, workspaceId).map((prompt) => ({ name: `$${prompt.name}`, hint: prompt.text, tag: t('con.tag.prompt'), find: prompt.name, insert: prompt.text }))
  } else {
    const boards = nodes.filter((node): node is BoardFlowNode => node.type === 'board')
    items = [
      ...nodes.filter((node) => node.type === 'note' || node.type === 'portal').map((node) => ({
        name: `#${node.data.title}`, hint: '', tag: t(node.type === 'note' ? 'con.tag.note' : 'con.tag.page'), find: node.data.title, insert: `#${node.data.title}`
      })),
      ...boards.flatMap((board) => board.data.tasks.map((task) => ({ name: `#${task.id}`, hint: task.title, tag: t('con.tag.task'), find: `${task.id} ${task.title}`, insert: `#${task.id}` }))),
      ...(await filesIn(query))
    ]
  }
  if (!clean) return items.slice(0, 80)
  const starts = (item: Suggestion): boolean => fold(item.find).split(' ').some((word) => word.startsWith(clean))
  const first = items.filter(starts)
  return [...first, ...items.filter((item) => !first.includes(item) && clean.length > 2 && fold(`${item.find} ${item.hint}`).includes(clean))].slice(0, 80)
}
