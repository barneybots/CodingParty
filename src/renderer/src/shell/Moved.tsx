import { useEffect, useState } from 'react'
import type { MigratedProject, MigrationReport } from '@shared/ipc'
import { useT } from '../i18n'
import { openSide, useShell } from './state'
import { Btn } from './ui'

// O que veio da versão 1.x: na primeira vez aparece na tela inicial; depois fica nas configurações

export function useMigration(): MigrationReport | null {
  const [report, setReport] = useState<MigrationReport | null>(null)
  const side = useShell((s) => s.side)
  useEffect(() => void window.spacepart.workspace.migration().then(setReport), [side])
  return report
}

export function MovedNotice(): React.JSX.Element | null {
  const { t } = useT()
  const report = useMigration()
  if (!report || report.seen) return null
  return (
    <div className="cp-says cp-moved">
      <p>{t('con.moved.text')}</p>
      <div className="cp-btns"><Btn onClick={() => openSide('migration')}>{t('con.moved.see')}</Btn></div>
    </div>
  )
}

export function Moved(): React.JSX.Element {
  const { t, tn } = useT()
  const report = useMigration()
  useEffect(() => void (report && !report.seen && window.spacepart.workspace.migrationSeen()), [report])
  if (!report) return <p />
  const came = (project: MigratedProject): string => {
    const parts = (['agents', 'teams', 'notes', 'boards', 'pages', 'files', 'generators'] as const).filter((key) => project[key]).map((key) => tn(`con.moved.${key}`, project[key]))
    return [...(project.copy ? [t('con.moved.copy')] : []), ...(parts.length ? parts : [t('con.moved.empty')])].join(' · ')
  }
  return (
    <>
      <p>{t('con.moved.text')}</p>
      {report.projects.map((project) => (
        <div key={project.id} className="cp-setting">
          <div className="cp-title">{project.name}</div>
          <p>{came(project)}</p>
          {project.texts > 0 && <p className="cp-dim">{t('con.moved.texts')}</p>}
          {project.drawings > 0 && <p className="cp-dim">{tn('con.moved.drawings', project.drawings)}</p>}
          {project.labels > 0 && <p className="cp-dim">{tn('con.moved.labels', project.labels)}</p>}
        </div>
      ))}
      {report.unreadable.length > 0 && <p className="cp-error">{t('con.moved.unreadable', { files: report.unreadable.join(', ') })}</p>}
      <div className="cp-btns cp-gap"><Btn onClick={() => window.spacepart.openFolder(report.from)}>{t('con.moved.folder')}</Btn></div>
    </>
  )
}
