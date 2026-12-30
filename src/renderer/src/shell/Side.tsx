import { useEffect, useRef } from 'react'
import { ACCENTS, AGENT_LABELS, BACKGROUND_STRENGTHS, BACKGROUNDS, CLAUDE_MODELS, THEMES, type Prefs, type ThemeId } from '@shared/ipc'
import type { Key } from '@shared/i18n'
import { LANGUAGES } from '@shared/i18n'
import { useT } from '../i18n'
import { tone } from '../chime'
import { applyTheme, resolveTheme } from '../components/theme'
import { useWorkspace } from '../store/workspace'
import { agentOf, canSkipPermission, close, goTo, reopen, setAllowAll, terminals, useAgents } from './agents'
import { allowAll, commands, hintOf, nameOfCommand } from './commands'
import { anim } from './feel'
import { ComputerCheck } from './Home'
import { useMigration } from './Moved'
import { askText, choose, openSide, useShell, type SideId } from './state'
import { setLead, teamOf } from './teams'
import { Btn, Choice, StateLabel } from './ui'
import { sweep } from './sweep'

const PANELS: Partial<Record<SideId, () => React.JSX.Element>> = { settings: Settings, help: Help, agent: AgentOptions }
export const setPanel = (id: SideId, panel: () => React.JSX.Element): void => void (PANELS[id] = panel)

export function Side(): React.JSX.Element | null {
  const { t } = useT()
  const side = useShell((s) => s.side)
  const agent = useShell((s) => s.agent)
  useWorkspace((s) => (agent ? s.nodes : null))
  const ref = useRef<HTMLElement>(null)
  const open = Boolean(side)
  useEffect(() => void (open && anim(ref.current, [{ transform: 'translateX(40px)', opacity: 0 }, { transform: 'none', opacity: 1 }])), [open])
  if (!side) return null
  const Panel = PANELS[side]!
  return (
    <aside className={`cp-side${side === 'task' ? ' cp-side--wide' : ''}`} ref={ref} aria-label={t(`con.side.${side}` as Key)}>
      <div className="cp-side__head">
        <h2>{side === 'agent' ? agentOf(agent)?.data.title : t(`con.side.${side}` as Key)}</h2>
        <Btn onClick={() => openSide(null)}>{t('con.close')}</Btn>
      </div>
      <Panel key={agent} />
    </aside>
  )
}

function Settings(): React.JSX.Element {
  const { t } = useT()
  const prefs = useWorkspace((s) => s.prefs)
  const loaded = useWorkspace((s) => s.loaded)
  const allow = useShell((s) => s.allow)
  const set = (patch: Partial<Prefs>): void => useWorkspace.getState().setPrefs(patch)
  const onOff: [boolean, string][] = [[true, t('con.on')], [false, t('con.off')]]
  const migrated = Boolean(useMigration())
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  return (
    <>
      <Choice label={t('con.set.level')} hint={t('con.set.levelHint')} value={prefs.level ?? 'essencial'} options={[['essencial', t('con.set.simple')], ['completo', t('con.set.full')]]} onPick={(level) => set({ level })} />
      <Choice label={t('con.set.theme')} value={prefs.theme} options={THEMES.map(({ id, label }) => [id, label])} onPick={(theme: ThemeId) => sweep(() => {
        applyTheme(theme, prefs.accent)
        set({ theme })
      }, resolveTheme(theme) !== resolveTheme(prefs.theme))} />
      <Choice label={t('con.set.accent')} value={prefs.accent} options={ACCENTS.map(({ id, label }) => [id, label])} onPick={(accent) => {
        applyTheme(prefs.theme, accent)
        set({ accent })
      }} />
      <Choice label={t('con.set.background')} hint={t('con.set.backgroundHint')} value={prefs.background} options={BACKGROUNDS.map((id) => [id, t(`con.background.${id}` as Key)])} onPick={(background) => set({ background })} />
      {prefs.background !== 'nenhum' && <Choice label={t('con.set.strength')} value={prefs.backgroundStrength} options={BACKGROUND_STRENGTHS.map((id) => [id, t(`con.strength.${id}` as Key)])} onPick={(backgroundStrength) => set({ backgroundStrength })} />}
      {loaded && (
        <div className="cp-setting">
          <div className="cp-title">{t('con.set.permission')}</div>
          <p className="cp-dim">{t(allow.mode === 'total' ? 'con.set.permissionTotal' : allow.mode ? 'con.set.permissionGuard' : 'con.set.permissionAsk')}</p>
          <div className="cp-btns">
            <Btn onClick={() => void allowAll(allow.mode ? 'off' : 'on')}>{t(allow.mode ? 'con.all.askAgain' : 'con.all.allow')}</Btn>
            {allow.mode && <Btn onClick={() => void setAllowAll(allow.mode === 'total' ? 'trava' : 'total')}>{t(allow.mode === 'total' ? 'con.all.toGuard' : 'con.all.toTotal')}</Btn>}
          </div>
        </div>
      )}
      <Choice label={t('con.set.snapshots')} hint={t('con.set.snapshotsHint')} value={prefs.snapshots} options={onOff} onPick={(snapshots) => set({ snapshots })} />
      <Choice label={t('con.set.sleep')} hint={t('con.set.sleepHint')} value={prefs.sleepAfter} options={[[0, t('con.set.never')], [15, '15 min'], [30, '30 min'], [60, '1 h']]} onPick={(sleepAfter) => set({ sleepAfter })} />
      <Choice label={t('con.set.awake')} hint={t('con.set.awakeHint')} value={prefs.keepAwake} options={onOff} onPick={(keepAwake) => set({ keepAwake })} />
      <Choice label={t('con.set.motion')} hint={reduced ? t('con.set.motionWindows') : undefined} value={prefs.animations} options={onOff} onPick={(animations) => set({ animations })} />
      <Choice label={t('con.set.pet')} hint={t('con.set.petHint')} value={prefs.pet} options={onOff} onPick={(pet) => set({ pet })} />
      <Choice label={t('con.set.text')} value={prefs.comfortableText} options={[[false, t('con.set.textMono')], [true, t('con.set.textReading')]]} onPick={(comfortableText) => set({ comfortableText })} />
      <Choice label={t('con.set.agentView')} hint={t('con.set.agentViewHint')} value={prefs.agentView} options={[['conversa', t('con.set.viewChat')], ['terminal', t('con.set.viewTerminal')]]} onPick={(agentView) => set({ agentView })} />
      <Choice label={t('con.set.fontSize')} value={prefs.terminalFontSize} options={[11, 12, 13, 14, 16, 18].map((size) => [size, String(size)])} onPick={(terminalFontSize) => set({ terminalFontSize })} />
      <Choice label={t('con.set.chime')} hint={t('con.set.chimeHint')} value={prefs.chime} options={onOff} onPick={(chime) => set({ chime })} />
      <Choice label={t('con.set.sounds')} value={prefs.uiSounds} options={onOff} onPick={(uiSounds) => set({ uiSounds })} />
      <Choice label={t('con.set.volume')} value={prefs.volume} options={[[0.25, t('con.volume.low')], [0.5, t('con.volume.medium')], [1, t('con.volume.high')]]} onPick={(volume) => {
        set({ volume })
        tone(660, 160)
      }} />
      <Choice label={t('con.set.language')} value={prefs.language} options={LANGUAGES.map(({ id, label }) => [id, label])} onPick={(language) => set({ language })} />
      <div className="cp-setting">
        <div className="cp-title">{t('con.set.more')}</div>
        <div className="cp-btns">
          <Btn onClick={() => useWorkspace.getState().setSettingsOpen(true)}>{t('con.set.advanced')}</Btn>
          {loaded && <Btn onClick={() => openSide('teams')}>{t('con.side.teams')}</Btn>}
          {loaded && <Btn onClick={() => openSide('connections')}>{t('con.side.connections')}</Btn>}
          {loaded && <Btn onClick={() => openSide('usage')}>{t('con.side.usage')}</Btn>}
          {loaded && <Btn onClick={() => useWorkspace.getState().setBackupsDialogOpen(true)}>{t('con.set.backups')}</Btn>}
          {migrated && <Btn onClick={() => openSide('migration')}>{t('con.moved.see')}</Btn>}
        </div>
      </div>
      <div className="cp-setting">
        <div className="cp-title">{t('con.set.programs')}</div>
        <ComputerCheck all />
      </div>
    </>
  )
}

const Pair = ({ name, text }: { name: string; text: string }): React.JSX.Element => <div className="cp-pair"><kbd>{name}</kbd><span>{text}</span></div>

function Help(): React.JSX.Element {
  const { t } = useT()
  const language = useWorkspace((s) => s.prefs.language)
  const keys = [['Ctrl+K', 'search'], ['Ctrl+B', 'rail'], ['Ctrl+\\', 'divide'], ['Ctrl+Alt+←→', 'pane'], ['Ctrl+Alt+W', 'closePane'], ['Ctrl+Tab', 'talk'], ['Ctrl+Enter', 'now'], ['Ctrl+Shift+Space', 'line'], ['Ctrl+Shift+A', 'waiting'], ['Ctrl+Shift+1…9', 'tabs'], ['Ctrl+Alt+↑↓←→', 'panels'], ['Ctrl+Shift+F', 'full'], ['Ctrl+Shift+T', 'new'], ['Ctrl+Shift+P', 'palette'], ['Esc', 'esc'], ['F1', 'help']]
  return (
    <>
      <p className="cp-dim">{t('con.help.intro')}</p>
      <h3>{t('con.help.line')}</h3>
      {(['text', 'at', 'slash', 'saved', 'cite', 'enter', 'image'] as const).map((id) => <Pair key={id} name={t(`con.help.${id}Key`)} text={t(`con.help.${id}`)} />)}
      <h3>{t('con.help.shortcuts')}</h3>
      {keys.map(([key, id]) => <Pair key={id} name={language === 'pt' ? key.replace('Space', 'Espaço') : key} text={t(`con.key.${id}` as Key)} />)}
      <h3>{t('con.help.commands')}</h3>
      {commands().map((command) => <Pair key={command.id} name={`/${nameOfCommand(command)}`} text={hintOf(command)} />)}
      <p className="cp-dim cp-gap">{t('con.help.languages')}</p>
    </>
  )
}

function AgentOptions(): React.JSX.Element {
  const { t } = useT()
  const id = useShell((s) => s.agent)
  const roles = useWorkspace((s) => s.roles)
  const allow = useShell((s) => s.allow)
  const state = useAgents().find(({ agent }) => agent.id === id)?.state
  const agent = agentOf(id)
  if (!id || !agent || !state) return <p className="cp-dim">{t('con.agent.gone')}</p>
  const { title, kind, cwd, roleId, model, bypass, unloaded } = agent.data
  const store = useWorkspace.getState()
  const team = teamOf(id)
  const ai = kind !== 'shell'
  // Papel, modelo e permissão entram na próxima abertura do agente
  const later = (run: () => void): void => {
    run()
    if (state === 'off' || state === 'error') return
    void choose(t('con.agent.applyTitle', { name: title }), [
      { label: t('con.agent.applyNow'), hint: t('con.agent.applyNowHint'), value: true },
      { label: t('con.agent.applyLater'), hint: t('con.agent.applyLaterHint'), value: false }
    ]).then((now) => now && restart())
  }
  const restart = (): void => {
    store.setUnloaded([id], true)
    void reopen(id)
  }
  const rename = async (): Promise<void> => {
    const name = await askText(t('con.new.nameTitle'), title)
    if (name) useWorkspace.getState().renameNode(id, name)
  }
  const startOver = async (): Promise<void> => {
    const sure = await choose(t('con.agent.freshTitle', { name: title }), [{ label: t('con.back'), hint: t('con.close.keep'), value: false }, { label: t('con.agent.fresh'), hint: t('con.agent.freshHint'), value: true, danger: true }])
    if (sure) void reopen(id, true)
  }
  return (
    <>
      <p className="cp-dim">{AGENT_LABELS[kind]}</p>
      <p><StateLabel state={state} /></p>
      <p className="cp-dim cp-side__path">{cwd}</p>
      <div className="cp-btns cp-gap">
        <Btn strong onClick={() => goTo(id)}>{t('con.line.seeTerminal')}</Btn>
        <Btn onClick={() => void rename()}>{t('con.home.rename')}</Btn>
        <Btn onClick={() => window.spacepart.openFolder(cwd)}>{t('con.home.showFolder')}</Btn>
      </div>
      {ai && <Choice label={t('con.agent.role')} hint={roles.find((role) => role.id === roleId)?.instructions.split(/[.\n]/)[0]} value={roleId ?? ''} options={[['', t('con.role.none')], ...roles.map((role): [string, string] => [role.id, role.name])]} onPick={(role) => later(() => store.setTerminalRole(id, role || undefined))} />}
      {kind === 'claude' && <Choice label={t('con.agent.model')} value={model ?? ''} options={CLAUDE_MODELS.map(({ id: value, label }) => [value ?? '', label])} onPick={(value) => later(() => store.setTerminalModel(id, (value || undefined) as typeof model))} />}
      {canSkipPermission(kind) && <Choice label={t('con.new.permission')} hint={allow.mode ? t('con.agent.allowAllOn') : undefined} value={bypass === true} options={[[false, t('con.new.ask')], [true, t('con.new.free')]]} onPick={(free) => later(() => store.setTerminalBypass(id, free))} />}
      {team && team.data.members.length > 1 && <Choice label={t('con.team.lead')} hint={t('con.team.leadHint')} value={team.data.lead === id} options={[[true, t('con.yes')], [false, t('con.no')]]} onPick={(lead) => setLead(team.id, lead ? id : undefined)} />}
      {ai && terminals().length > 1 && <div className="cp-btns"><Btn onClick={() => openSide('teams')}>{t('con.teams.manage')}</Btn></div>}
      <div className="cp-setting">
        <div className="cp-title">{t('con.agent.process')}</div>
        <div className="cp-btns">
          {unloaded || state === 'error' || state === 'off'
            ? <Btn onClick={() => void reopen(id)}>{t('con.agent.turnOn')}</Btn>
            : <><Btn title={t('con.agent.sleepHint')} onClick={() => store.setUnloaded([id], true)}>{t('con.agent.sleep')}</Btn><Btn title={t('con.agent.reopenHint')} onClick={restart}>{t('con.agent.reopen')}</Btn></>}
          <Btn onClick={() => void startOver()}>{t('con.agent.fresh')}</Btn>
          <Btn tone="error" onClick={() => void close(id).then(() => !terminals().some((one) => one.id === id) && openSide(null))}>{t('con.close.confirm')}</Btn>
        </div>
      </div>
    </>
  )
}

