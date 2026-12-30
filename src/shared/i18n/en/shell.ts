import type pt from '../pt/shell'

// Textos em inglês: as mesmas chaves de pt/shell.ts (se faltar uma, o typecheck acusa)
export default {
  // Controles da janela
  'shell.window.minimize': 'Minimize',
  'shell.window.maximize': 'Maximize',
  'shell.window.restore': 'Restore',
  'shell.window.close': 'Close window',

  // Aviso de falha ao salvar
  'shell.save.failed': 'Couldn’t save the project:',
  'shell.save.retry': 'Try again',

  // Escolha de agente e confirmações
  'shell.agentPicker.placeholder': 'Choose',
  'shell.confirm.gotIt': 'Got it',

  // Atalhos e ajuda (F1)
  // Nomes de teclas que mudam com o idioma
} satisfies Record<keyof typeof pt, string>
