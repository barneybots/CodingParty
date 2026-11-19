import type { Role } from '@shared/ipc'
import { t, type Key } from '@shared/i18n'

// Modelos prontos para criar um papel novo (a pessoa ajusta depois). Os papéis padrão
// (Cérebro, Líder, Programador…) ficam em src/main/roles.ts.
// Nome e resumo são chaves de tradução (o nome entra no papel no idioma atual). As instruções
// também seguem o idioma: o getter traduz na hora em que o papel é criado a partir do modelo.
export type RolePreset = Omit<Role, 'id' | 'builtin' | 'name'> & { nameKey: Key; summaryKey: Key }

export const ROLE_PRESETS: RolePreset[] = [
  {
    nameKey: 'agents.preset.arquiteto.name',
    summaryKey: 'agents.preset.arquiteto.summary',
    color: '#9b8afb',
    permissions: { commands: false, edit: false },
    get instructions(): string {
      return t('agenttext.preset.arquiteto.instructions')
    }
  },
  {
    nameKey: 'agents.preset.designer.name',
    summaryKey: 'agents.preset.designer.summary',
    color: '#d8689f',
    get instructions(): string {
      return t('agenttext.preset.designer.instructions')
    }
  },
  {
    nameKey: 'agents.preset.testes.name',
    summaryKey: 'agents.preset.testes.summary',
    color: '#3fb27f',
    get instructions(): string {
      return t('agenttext.preset.testes.instructions')
    }
  },
  {
    nameKey: 'agents.preset.seguranca.name',
    summaryKey: 'agents.preset.seguranca.summary',
    color: '#e5484d',
    permissions: { edit: false, admin: false },
    get instructions(): string {
      return t('agenttext.preset.seguranca.instructions')
    }
  },
  {
    nameKey: 'agents.preset.desempenho.name',
    summaryKey: 'agents.preset.desempenho.summary',
    color: '#f0a33a',
    get instructions(): string {
      return t('agenttext.preset.desempenho.instructions')
    }
  },
  {
    nameKey: 'agents.preset.pesquisador.name',
    summaryKey: 'agents.preset.pesquisador.summary',
    color: '#4f8cff',
    permissions: { commands: false, edit: false },
    get instructions(): string {
      return t('agenttext.preset.pesquisador.instructions')
    }
  },
  {
    nameKey: 'agents.preset.devops.name',
    summaryKey: 'agents.preset.devops.summary',
    color: '#a1a1aa',
    permissions: { admin: false },
    get instructions(): string {
      return t('agenttext.preset.devops.instructions')
    }
  }
]
