import { useState } from 'react'
import { t as t0 } from '@shared/i18n'
import { teamFromNodes } from '../teams/teamFromNodes'
import { openPartituraFile } from '../teams/PartituraDialogs'
import { useT } from '../i18n'
import { useWorkspace, type BandFlowNode } from '../store/workspace'
import { nameOf, teamsOf, terminals } from './agents'
import { askText, choose, say } from './state'
import { contentsOf, createTeam, dissolve, inherit, join, leave, setLead } from './teams'
import { Btn } from './ui'

// Guarda os agentes, papéis, notas e quadros da equipe para montar outra igual depois
export async function saveTeam(team: BandFlowNode): Promise<void> {
  const name = await askText(t0('con.teams.saveTitle'), team.data.title)
  if (!name) return
  const { nodes, edges } = contentsOf(team)
  await window.spacepart.teams.save(teamFromNodes(nodes, edges, name, team.data.members.map(nameOf).join(', ')))
  say(t0('con.teams.saved', { name }))
}

export function Teams(): React.JSX.Element {
  const { t } = useT()
  const nodes = useWorkspace((s) => s.nodes)
  const [making, setMaking] = useState<string[] | null>(null)
  const teams = teamsOf(nodes)
  const agents = terminals().filter((agent) => agent.data.kind !== 'shell')
  const free = agents.filter((agent) => !teams.some((team) => team.data.members.includes(agent.id)))
  const create = async (): Promise<void> => {
    const name = await askText(t('con.teams.nameTitle'), t('con.team.default'))
    if (!name || !making) return
    createTeam(name, making)
    setMaking(null)
  }
  return (
    <>
      <p className="cp-dim">{t('con.teams.hint')}</p>
      {teams.map((team) => <Team key={team.id} team={team} />)}
      {free.length > 0 && teams.length > 0 && <section className="cp-setting"><h3>{t('con.teams.alone')}</h3><p className="cp-dim">{t('con.teams.aloneHint')}</p>{free.map((agent) => <p key={agent.id}>{agent.data.title}</p>)}</section>}
      {making ? (
        <section className="cp-setting">
          <h3>{t('con.teams.pick')}</h3>
          <div className="cp-choices" role="group" aria-label={t('con.teams.pick')}>
            {agents.map(({ id, data }) => <button key={id} type="button" className="cp-choice" aria-pressed={making.includes(id)} onClick={() => setMaking(making.includes(id) ? making.filter((one) => one !== id) : [...making, id])}>{data.title}</button>)}
          </div>
          <div className="cp-btns cp-gap"><Btn onClick={() => setMaking(null)}>{t('common.cancel')}</Btn><Btn strong disabled={making.length < 2} onClick={() => void create()}>{t('con.teams.create')}</Btn></div>
        </section>
      ) : (
        <div className="cp-btns cp-gap">
          {agents.length > 1 && <Btn strong={!teams.length} onClick={() => setMaking(free.map((agent) => agent.id))}>{t('con.teams.new')}</Btn>}
          <Btn strong={agents.length < 2} onClick={() => useWorkspace.getState().setTeamsDialogOpen(true)}>{t('con.teams.ready')}</Btn>
          <Btn onClick={() => void openPartituraFile()}>{t('con.teams.openFile')}</Btn>
        </div>
      )}
    </>
  )
}

function Team({ team }: { team: BandFlowNode }): React.JSX.Element {
  const { t } = useT()
  const { title, members, lead } = team.data
  const others = terminals().filter((agent) => agent.data.kind !== 'shell' && !members.includes(agent.id))
  const add = async (): Promise<void> => {
    const id = await choose(t('con.teams.whoJoins', { name: title }), others.map((agent) => ({ label: agent.data.title, value: agent.id })))
    if (!id) return
    join(team.id, id)
    inherit(id, members)
  }
  const rename = async (): Promise<void> => {
    const name = await askText(t('con.teams.nameTitle'), title)
    if (name) useWorkspace.getState().renameNode(team.id, name)
  }
  const end = async (): Promise<void> => {
    const sure = await choose(t('con.teams.endTitle', { name: title }), [
      { label: t('con.back'), hint: t('con.close.keep'), value: false },
      { label: t('con.teams.end'), hint: t('con.teams.endHint'), value: true, danger: true }
    ])
    if (sure) dissolve(team.id)
  }
  return (
    <section className="cp-setting">
      <h3>{title}</h3>
      <p className="cp-dim">{lead ? t('con.teams.led', { name: nameOf(lead) }) : t('con.teams.equal')}</p>
      {members.map((id) => (
        <div key={id} className="cp-member">
          <span>{nameOf(id)}{lead === id && <span className="cp-dim"> · {t('con.team.leads')}</span>}</span>
          <span className="cp-btns">
            {members.length > 1 && <Btn onClick={() => setLead(team.id, lead === id ? undefined : id)}>{t(lead === id ? 'con.teams.unlead' : 'con.teams.lead')}</Btn>}
            <Btn onClick={() => leave(id)}>{t('con.teams.out')}</Btn>
          </span>
        </div>
      ))}
      <div className="cp-btns cp-gap">
        {others.length > 0 && <Btn onClick={() => void add()}>{t('con.teams.add')}</Btn>}
        <Btn onClick={() => void rename()}>{t('con.home.rename')}</Btn>
        <Btn onClick={() => void saveTeam(team)}>{t('con.teams.save')}</Btn>
        <Btn onClick={() => useWorkspace.getState().setPartituraExport({ groupId: team.id })}>{t('con.teams.export')}</Btn>
        <Btn onClick={() => void end()}>{t('con.teams.end')}</Btn>
      </div>
    </section>
  )
}
