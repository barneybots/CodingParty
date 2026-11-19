import { useEffect, useState, type ReactNode } from 'react'
import { MAX_EXECUTION_STEPS } from '@shared/execution-plan'
import { AGENT_LABELS, AI_AGENTS, type AgentKind, type ExecutionPlanStep, type Partitura, type SavedTeam } from '@shared/ipc'
import { t as agentText } from '@shared/i18n'
import { gallery, parsePartitura, partituraDescription, partituraName } from '../canvas/partituras'
import { useT } from '../i18n'

export interface AutomaticSetup {
  team: SavedTeam
  roles: Partitura['papeis']
  steps: ExecutionPlanStep[]
  cwd: string
}

function defaultSteps(team: SavedTeam): ExecutionPlanStep[] {
  return team.executionPlan ?? [{
    key: crypto.randomUUID(), title: agentText('agenttext.execution.defaultStep'),
    assignee: team.members.find((member) => member.kind !== 'shell')?.key ?? '', dependsOn: []
  }]
}

export function initialAutomaticSetup(): AutomaticSetup {
  const partitura = gallery()[0]
  return { team: partitura.equipe, roles: partitura.papeis, steps: defaultSteps(partitura.equipe), cwd: '' }
}

export function AutomaticPlanFields({ setup, onChange, planning }: {
  setup: AutomaticSetup
  onChange(next: AutomaticSetup): void
  planning?: ReactNode
}): React.JSX.Element {
  const { t } = useT()
  const [saved, setSaved] = useState<SavedTeam[]>([])
  const [imported, setImported] = useState<Partitura>()
  const [fileError, setFileError] = useState('')
  useEffect(() => {
    let active = true
    void window.spacepart.teams.list().then(
      (teams) => { if (active) setSaved(teams) },
      () => { if (active) setFileError(t('execution.autoPlan.teamsLoadFailed')) }
    )
    return () => { active = false }
  }, [])

  const selectTeam = (team: SavedTeam, roles: Partitura['papeis'] = []): void => {
    setFileError('')
    onChange({ ...setup, team, roles, steps: defaultSteps(team) })
  }

  const openFile = async (): Promise<void> => {
    setFileError('')
    try {
      const file = await window.spacepart.partituras.open()
      if (!file) return
      const result = parsePartitura(file.content)
      if ('error' in result) throw new Error(result.error)
      setImported(result.partitura)
      selectTeam(result.partitura.equipe, result.partitura.papeis)
    } catch (error) {
      setFileError(error instanceof Error ? error.message : String(error))
    }
  }

  const pickFolder = async (): Promise<void> => {
    try {
      const cwd = await window.spacepart.dialog.pickFolder(setup.cwd || undefined)
      if (cwd) onChange({ ...setup, cwd })
    } catch (error) {
      setFileError(error instanceof Error ? error.message : String(error))
    }
  }

  const agents = setup.team.members.filter((member) => member.kind !== 'shell')
  const updateStep = (key: string, patch: Partial<ExecutionPlanStep>): void =>
    onChange({ ...setup, steps: setup.steps.map((step) => step.key === key ? { ...step, ...patch } : step) })
  const removeStep = (key: string): void => onChange({
    ...setup,
    steps: setup.steps.filter((step) => step.key !== key)
      .map((step) => ({ ...step, dependsOn: step.dependsOn.filter((dependency) => dependency !== key) }))
  })
  // Partituras prontas no idioma atual (montadas uma vez por desenho)
  const galleryItems = gallery()
  const templates = [...galleryItems, ...(imported ? [imported] : [])]
  const galleryTeam = galleryItems.find((item) => item.equipe.id === setup.team.id)
  const teamDescription = galleryTeam ? partituraDescription(galleryTeam, t) : setup.team.description
  const showSelection = !templates.some((item) => item.equipe.id === setup.team.id) && !saved.some((team) => team.id === setup.team.id)

  return (
    <div className="automatic-plan">
      <label className="field">
        <span className="field__label">{t('execution.autoPlan.score')}</span>
        <select className="input" value={setup.team.id} onChange={(event) => {
          const partitura = templates.find((item) => item.equipe.id === event.target.value)
          const team = saved.find((item) => item.id === event.target.value)
          if (partitura) selectTeam(partitura.equipe, partitura.papeis)
          else if (team) selectTeam(team)
        }}>
          <optgroup label={t('execution.autoPlan.gallery')}>
            {galleryItems.map((partitura) => <option key={partitura.equipe.id} value={partitura.equipe.id}>{partituraName(partitura, t)}</option>)}
          </optgroup>
          {saved.length > 0 && <optgroup label={t('execution.autoPlan.savedTeams')}>
            {saved.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </optgroup>}
          {showSelection && <option value={setup.team.id}>{setup.team.name}</option>}
          {imported && <optgroup label={t('execution.autoPlan.openedFile')}><option value={imported.equipe.id}>{imported.nome}</option></optgroup>}
        </select>
        {teamDescription && <small className="field__hint">{teamDescription}</small>}
      </label>
      <button type="button" className="button" onClick={() => void openFile()}>{t('execution.autoPlan.openScoreFile')}</button>

      <label className="field">
        <span className="field__label">{t('execution.autoPlan.workFolder')}</span>
        <div className="automatic-plan__folder">
          <input className="input" required value={setup.cwd} onChange={(event) => onChange({ ...setup, cwd: event.target.value })} />
          <button type="button" className="button" onClick={() => void pickFolder()}>{t('common.choose')}</button>
        </div>
      </label>
      {fileError && <p role="alert" className="execution-dialog__error">{fileError}</p>}

      <details>
        <summary>{t('execution.autoPlan.agentsAndRoles')}</summary>
        {agents.map((member) => (
          <label className="field" key={member.key}>
            <span className="field__label">{member.title}</span>
            <select className="input" value={member.kind} onChange={(event) => {
              const kind = event.target.value as AgentKind
              const members = setup.team.members.map((item) => item.key === member.key
                ? { ...item, kind, model: kind === 'claude' ? item.model : undefined }
                : item)
              onChange({ ...setup, team: { ...setup.team, members } })
            }}>
              {AI_AGENTS.map((kind) => <option key={kind} value={kind}>{AGENT_LABELS[kind]}</option>)}
            </select>
          </label>
        ))}
        {setup.roles.map((role) => (
          <details key={role.id}>
            <summary>{t('execution.autoPlan.roleInstructions', { name: role.name })}</summary>
            <p className="automatic-plan__role">{role.instructions}</p>
          </details>
        ))}
      </details>

      {planning}
      <fieldset className="execution-dialog__modes">
        <legend className="field__label">{t('execution.autoPlan.planTasks')}</legend>
        {setup.steps.map((step, index) => (
          <div className="automatic-plan__step" key={step.key}>
            <div className="execution-dialog__columns">
              <label className="field">
                <span className="field__label">{t('execution.autoPlan.taskNumber', { n: index + 1 })}</span>
                <input className="input" value={step.title} required maxLength={140}
                  onChange={(event) => updateStep(step.key, { title: event.target.value })} />
              </label>
              <label className="field">
                <span className="field__label">{t('execution.autoPlan.assignee')}</span>
                <select className="input" value={step.assignee} required onChange={(event) => updateStep(step.key, { assignee: event.target.value })}>
                  <option value="" disabled>{t('execution.autoPlan.pickAgent')}</option>
                  {agents.map((agent) => <option key={agent.key} value={agent.key}>{agent.title}</option>)}
                </select>
              </label>
            </div>
            <label className="delivery-card__require">
              <input type="checkbox" checked={step.requireGit === true} onChange={(event) => updateStep(step.key, { requireGit: event.target.checked })} />
              {t('execution.autoPlan.requireGit')}
            </label>
            <label className="field">
              <span className="field__label">{t('execution.autoPlan.criteria')}</span>
              <textarea className="input" rows={2} maxLength={1000} value={step.criteria ?? ''}
                onChange={(event) => updateStep(step.key, { criteria: event.target.value })} />
            </label>
            <details open={step.dependsOn.length > 0 ? true : undefined}>
              <summary>{step.dependsOn.length ? t('execution.autoPlan.dependencyCount', { n: step.dependsOn.length }) : t('execution.autoPlan.dependenciesAndInstructions')}</summary>
              <label className="field">
                <span className="field__label">{t('execution.autoPlan.taskInstructions')}</span>
                <textarea className="input" rows={2} maxLength={2000} value={step.detail ?? ''}
                  onChange={(event) => updateStep(step.key, { detail: event.target.value })} />
              </label>
              {setup.steps.length > 1 && (
                <fieldset className="execution-dialog__modes automatic-plan__dependencies">
                  <legend className="field__label">{t('execution.autoPlan.waitFor')}</legend>
                  {setup.steps.map((candidate, candidateIndex) => candidate.key !== step.key && (
                    <label key={candidate.key}>
                      <input type="checkbox" checked={step.dependsOn.includes(candidate.key)} onChange={(event) => {
                        updateStep(step.key, { dependsOn: event.target.checked
                          ? [...step.dependsOn, candidate.key] : step.dependsOn.filter((key) => key !== candidate.key) })
                      }} />
                      <span>{candidateIndex + 1}. {candidate.title || t('execution.autoPlan.untitledTask')}</span>
                    </label>
                  ))}
                </fieldset>
              )}
            </details>
            {setup.steps.length > 1 && <button className="button" type="button" onClick={() => removeStep(step.key)}>{t('execution.autoPlan.removeTask')}</button>}
          </div>
        ))}
      </fieldset>
      <button className="button" type="button" disabled={setup.steps.length >= MAX_EXECUTION_STEPS || agents.length === 0} onClick={() => {
        onChange({ ...setup, steps: [...setup.steps, { key: crypto.randomUUID(), title: '', assignee: agents[0].key, dependsOn: [] }] })
      }}>{t('execution.autoPlan.addTask')}</button>
    </div>
  )
}
