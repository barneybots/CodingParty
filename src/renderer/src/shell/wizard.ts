import { AGENT_LABELS, AI_AGENTS, CLAUDE_MODELS, SETUP_AGENTS, SETUP_TOOLS, type AgentKind, type SetupCheck, type SetupItem, type TerminalHost } from '@shared/ipc'
import { t, tn } from '@shared/i18n'
import { startSetupRun, useSetupRun } from '../dialogs/SetupRunDialog'
import { useWorkspace } from '../store/workspace'
import { canSkipPermission, create, goTo, hasConversation, terminals, teamsOf, type NewAgent } from './agents'
import { pickFolder, projectFolder, trustFolder } from './projects'
import { askText, choose, currentTab, focusLine, log, openTab, say, useShell, type Option } from './state'
import { createTeam, inherit, join } from './teams'
import { fold } from './refs'

const NAMES = ['Ana', 'Bia', 'Caio', 'Duda', 'Enzo', 'Flora', 'Gabi', 'Hugo', 'Iara', 'Joca']
// Os mais conhecidos aparecem antes; os outros, depois
const MAIN: AgentKind[] = ['claude', 'codex', 'opencode']

const isInstalled = (check: SetupCheck, kind: AgentKind): boolean => kind === 'shell' || Boolean(check.installed[kind])

// Instala o que falta para um agente (e o que ele precisa antes). Devolve se deu certo.
export async function install(kind: AgentKind, check: SetupCheck): Promise<boolean> {
  const item = SETUP_AGENTS.find((entry) => entry.id === kind)
  if (!item?.command) {
    if (item?.url) window.open(item.url, '_blank')
    return false
  }
  const missing = (item.needs ?? []).filter((id) => !check.installed[id])
  const steps = [...missing.map((id) => [...SETUP_AGENTS, ...SETUP_TOOLS].find((entry) => entry.id === id)), item].filter((step): step is SetupItem => Boolean(step))
  for (const step of steps) if (!(await installStep(step))) return false
  return true
}

function installStep(item: SetupItem): Promise<boolean> {
  return new Promise((resolve) => {
    const before = useSetupRun.getState().tick
    const stop = useSetupRun.subscribe((run) => {
      if (run.error || (run.done && run.tick > before)) {
        stop()
        const ok = !run.error && run.code === 0
        // Deu certo: a janela não precisa esperar um clique
        if (ok) useSetupRun.setState({ open: false })
        resolve(ok)
      }
    })
    void startSetupRun(item.id, 'install', t('home.onboarding.installItem', { name: item.label }))
  })
}

async function chooseKind(title: string, check: SetupCheck, withShell: boolean): Promise<AgentKind | null> {
  const known = AI_AGENTS.filter((kind) => isInstalled(check, kind))
  const others = AI_AGENTS.filter((kind) => !known.includes(kind) && (MAIN.includes(kind) || useWorkspace.getState().prefs.level === 'completo'))
  const byFame = (a: AgentKind, b: AgentKind): number => (MAIN.indexOf(a) + 1 || 9) - (MAIN.indexOf(b) + 1 || 9)
  const option = (kind: AgentKind): Option<AgentKind> => {
    const hint = SETUP_AGENTS.find((item) => item.id === kind)?.hint ?? ''
    return { label: AGENT_LABELS[kind], hint: isInstalled(check, kind) ? hint : t('con.new.installNow'), value: kind }
  }
  const options = [...known.sort(byFame).map(option), ...others.sort(byFame).map(option)]
  if (withShell) options.push({ label: t('con.new.shell'), hint: t('con.new.shellHint'), value: 'shell' })
  const kind = await choose(title, options, { foot: t('con.question.first') })
  if (!kind || isInstalled(check, kind)) return kind
  if (await install(kind, check)) return kind
  say(t('con.new.installFailed', { name: AGENT_LABELS[kind] }))
  return null
}

function freeName(kind: AgentKind): string {
  const used = new Set(terminals().map((agent) => fold(agent.data.title)))
  if (kind === 'shell') return used.has('terminal') ? `Terminal ${used.size}` : 'Terminal'
  if (!used.size) return AGENT_LABELS[kind].replace(' Code', '')
  return NAMES.find((name) => !used.has(fold(name))) ?? t('con.new.name', { n: used.size + 1 })
}

type Setup = Pick<NewAgent, 'cwd' | 'roleId' | 'model' | 'bypass' | 'host'>

const hostName = (host?: TerminalHost): string =>
  !host || host.type === 'local' ? t('con.new.hostLocal') : host.type === 'wsl' ? `WSL ${host.distro ?? ''}`.trim() : host.type === 'ssh' ? host.target : `Docker ${host.container}`

async function chooseHost(cwd: string): Promise<Pick<Setup, 'host' | 'cwd'> | null> {
  const type = await choose<TerminalHost['type']>(t('con.new.host'), [
    { label: t('con.new.hostLocal'), value: 'local' }, { label: t('con.new.hostWsl'), value: 'wsl' },
    { label: t('con.new.hostSsh'), value: 'ssh' }, { label: t('con.new.hostDocker'), value: 'docker' }
  ])
  if (!type) return null
  if (type === 'local') return { host: undefined, cwd }
  if (type === 'wsl') {
    const distro = await askText(t('con.new.hostWslName'), '', { empty: true })
    return distro === null ? null : { host: { type, ...(distro ? { distro } : {}) }, cwd }
  }
  const name = await askText(t(type === 'ssh' ? 'con.new.hostSshName' : 'con.new.hostDockerName'))
  if (!name) return null
  // A pasta é a do outro computador
  const there = await askText(t('con.new.hostFolder'), '~')
  return there ? { host: type === 'ssh' ? { type, target: name } : { type, container: name }, cwd: there } : null
}

// No Completo: um resumo do agente, em que cada parte pode ser trocada antes de criar
async function customize(name: string, kind: AgentKind, setup: Setup): Promise<Setup | null> {
  const { roles } = useWorkspace.getState()
  for (;;) {
    const { roleId, model, bypass, host, cwd } = setup
    const part = await choose<string>(t('con.new.sum', { name }), [
      { label: t('con.new.create'), hint: AGENT_LABELS[kind], value: 'create' },
      { label: t('con.new.optRole'), hint: roles.find((role) => role.id === roleId)?.name ?? t('con.role.none'), value: 'role' },
      ...(kind === 'claude' ? [{ label: t('con.new.optModel'), hint: CLAUDE_MODELS.find(({ id }) => id === model)?.label ?? '', value: 'model' }] : []),
      ...(canSkipPermission(kind) && !useShell.getState().allow.mode ? [{ label: t('con.new.optPermission'), hint: t(bypass ? 'con.new.free' : 'con.new.ask'), value: 'permission' }] : []),
      { label: t('con.new.optHost'), hint: hostName(host), value: 'host' },
      ...(!host ? [{ label: t('con.new.optFolder'), hint: cwd, value: 'folder' }] : [])
    ])
    if (!part) return null
    if (part === 'create') return setup
    if (part === 'role') {
      const role = await choose<string>(t('con.new.role'), [
        { label: t('con.role.none'), hint: t('con.role.noneHint'), value: '' },
        ...roles.map((entry) => ({ label: entry.name, hint: entry.instructions.split(/[.\n]/)[0].slice(0, 90), value: entry.id }))
      ])
      if (role !== null) setup = { ...setup, roleId: role || undefined }
    } else if (part === 'model') {
      const picked = await choose(t('con.new.model'), CLAUDE_MODELS.map((one) => ({ label: one.label, hint: one.hint, value: { id: one.id } })))
      if (picked) setup = { ...setup, model: picked.id }
    } else if (part === 'permission') {
      const free = await choose(t('con.new.permission'), [
        { label: t('con.new.ask'), hint: t('con.new.askHint'), value: false },
        { label: t('con.new.free'), hint: t('con.new.freeHint'), value: true, danger: true }
      ])
      if (free !== null) setup = { ...setup, bypass: free }
    } else if (part === 'host') setup = { ...setup, ...(await chooseHost(projectFolder())) }
    else setup = { ...setup, cwd: (await window.spacepart.dialog.pickFolder(cwd)) ?? cwd }
  }
}

export async function newAgent(arg = ''): Promise<void> {
  const cwd = projectFolder()
  if (!cwd) return void pickFolder()
  const { prefs, nodes } = useWorkspace.getState()
  const full = prefs.level === 'completo'
  const check = await window.spacepart.app.setupCheck()
  const asked = (Object.keys(AGENT_LABELS) as AgentKind[]).find((kind) => arg && fold(AGENT_LABELS[kind]).startsWith(fold(arg)))
  const kind = asked && isInstalled(check, asked) ? asked : await chooseKind(t('con.new.which'), check, true)
  if (!kind) return
  const name = await askText(t('con.new.nameTitle'), freeName(kind))
  if (!name) return
  if (terminals().some((agent) => fold(agent.data.title) === fold(name))) return say(t('con.new.nameTaken', { name }))

  let setup: Setup | null = { cwd }
  if (full && kind !== 'shell') setup = await customize(name, kind, setup)
  if (!setup) return
  const others = terminals().filter((agent) => agent.data.kind !== 'shell')
  const [team] = teamsOf(nodes)
  let together = false
  if (others.length && kind !== 'shell') {
    const answer = await choose(t('con.new.join', { name }), [
      { label: t('con.yes'), hint: t('con.new.joinYes'), value: true },
      { label: t('con.no'), hint: t('con.new.joinNo'), value: false }
    ])
    if (answer === null) return
    together = answer
  }

  if (kind !== 'shell' && !setup.host) await trustFolder(setup.cwd!)
  const first = !useWorkspace.getState().view.tabs?.includes('team')
  const id = create({ title: name, kind, ...setup })
  if (together) {
    if (team) {
      const { members } = team.data
      join(team.id, id)
      inherit(id, members)
    }
    else createTeam(t('con.team.default'), [...others.map((agent) => agent.id), id])
  }
  const single = terminals().length === 1
  useShell.setState({ maximized: null })
  openTab(single ? 'console' : 'team')
  useWorkspace.getState().setView({ target: id, ...(single ? { terminal: startsInTerminal(kind) } : {}) })
  if (!single && first) log({ kind: 'app', text: tn('con.new.teamTab', terminals().length), agent: 'team' })
  focusLine()
}

const startsInTerminal = (kind: AgentKind): boolean => !hasConversation(kind) || useWorkspace.getState().prefs.agentView === 'terminal'

// Primeiro pedido num projeto sem agentes: escolhe quem faz e já manda
export async function firstRequest(text: string): Promise<boolean> {
  const cwd = projectFolder()
  if (!cwd) return false
  const check = await window.spacepart.app.setupCheck()
  const ready = AI_AGENTS.filter((kind) => isInstalled(check, kind))
  const kind = ready.length === 1 ? ready[0] : await chooseKind(ready.length ? t('con.first.who') : t('con.first.none'), check, false)
  if (!kind) return false
  await trustFolder(cwd)
  const id = create({ title: freeName(kind), kind, cwd, prompt: text })
  if (currentTab() !== 'console') openTab('console')
  useWorkspace.getState().setView({ target: id, terminal: startsInTerminal(kind) })
  focusLine()
  return true
}

export const openAgent = goTo
