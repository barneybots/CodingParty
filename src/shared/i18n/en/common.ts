import type pt from '../pt/common'

// Textos em inglês: as mesmas chaves de pt/common.ts (se faltar uma, o typecheck acusa)
export default {
  'common.cancel': 'Cancel',
  'common.save': 'Save',
  'common.close': 'Close',
  'common.confirm': 'Confirm',
  'common.edit': 'Edit',
  'common.open': 'Open',
  'common.back': 'Back',
  'common.choose': 'Choose…',
  'common.clear': 'Clear',
  'common.loading': 'Loading…',
  'common.workspace': 'Project',
  'common.agent': 'Agent',
  'common.agents': 'Agents',
  'common.agentCount.one': '{n} agent',
  'common.agentCount.other': '{n} agents'
} satisfies Record<keyof typeof pt, string>
