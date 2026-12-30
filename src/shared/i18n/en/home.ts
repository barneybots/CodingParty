import type pt from '../pt/home'

// Textos em inglês: as mesmas chaves de pt/home.ts (se faltar uma, o typecheck acusa)
export default {
  // Primeiros passos (OnboardingDialog)
  'home.onboarding.installItem': 'Install {name}',

  // Central de trabalho (AttentionCenter e attention.ts)
  'home.attention.group.action': 'Needs you',
  'home.attention.group.blocked': 'Blocked',
  'home.attention.group.review': 'Ready for review',
  'home.attention.group.progress': 'In progress',
  'home.attention.group.completed': 'Done, not yet seen',
} satisfies Record<keyof typeof pt, string>
