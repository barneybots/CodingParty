import type pt from '../pt/agents'

// Textos em inglês: as mesmas chaves de pt/agents.ts (se faltar uma, o typecheck acusa)
export default {
  // Comuns da área
  'agents.name': 'Name',
  'agents.delete': 'Delete',
  'agents.homeFolder': "User's home folder",

  // Aviso de "só coordena" nos agentes em que ele é só instrução (teams/roleSupport.ts)
  'agents.coordinatorNote.codex':
    'In Codex, "coordinates only" is just an instruction: it coordinates through the spacepart_* tools, but the app does not block it from running commands. For a real lock, use Claude Code or OpenCode.',
  'agents.coordinatorNote.other':
    'In this agent, "coordinates only" is just an instruction: it coordinates and proposes plans through the spacepart command (the only command the role allows). For a real lock, use Claude Code or OpenCode.',

  // Equipe pronta
  'agents.teams.title': 'Ready-made team',
  'agents.teams.lead': 'Agents with roles, already on a team.',
  'agents.teams.openScore': 'Open score…',
  'agents.teams.step1': 'Choose the team',
  'agents.teams.step2': 'Who plays each role',
  'agents.teams.step3': 'Project folder',
  'agents.teams.extraNote': 'note',
  'agents.teams.extraBoard': 'board',
  'agents.teams.tagScore': 'score',
  'agents.teams.tagSaved': 'saved',
  'agents.teams.removeSaved': 'Delete this saved team',
  'agents.teams.removeSavedTitle': 'Delete the saved team "{name}"?',
  'agents.teams.removeSavedConfirm': 'Delete team',
  'agents.teams.allAs': 'All as',
  'agents.teams.sameAgent': 'Same agent for everyone',
  'agents.teams.mixed': 'Mixed',
  'agents.teams.memberKind': '{name} type',
  'agents.teams.memberModel': '{name} model',
  'agents.teams.create': 'Create {name}',
  'agents.teams.dupla.name': 'Duo',
  'agents.teams.dupla.description': 'A leader who plans and a programmer who executes.',
  'agents.teams.codigo.name': 'Code team',
  'agents.teams.codigo.description': 'Leader, programmer, reviewer and tester, with a plan note.',

  // Papéis
  'agents.roles.title': 'Roles',
  'agents.roles.subtitle': "Reusable instructions for agents. The role is added to the agent's instructions when it starts.",
  'agents.roles.untitled': 'Untitled',
  'agents.roles.newRoleName': 'New role',
  'agents.roles.deleteTitle': 'Delete the role "{name}"?',
  'agents.roles.deleteMessage': 'Terminals with this role will be left without one.',
  'agents.roles.deleteConfirm': 'Delete role',
  'agents.roles.restoreTitle': 'Restore the default roles?',
  'agents.roles.restoreMessage': 'Roles you created stay in the list.',
  'agents.roles.restoreConfirm': 'Restore',
  'agents.roles.color': 'Color',
  'agents.roles.instructions': 'Instructions',
  'agents.roles.instructionsPlaceholder': 'What this agent does, how it should work and how it should reply.',
  'agents.roles.suggested': 'Suggested type and model',
  'agents.roles.suggestedKind': 'Suggested type',
  'agents.roles.suggestedModel': 'Suggested model',
  'agents.roles.anyKind': 'Any type',
  'agents.roles.defaultModel': 'Default model',
  'agents.roles.suggestedHint': 'When you pick this role for a new agent or in a ready-made team, the type and model start out like this.',
  'agents.roles.canDo': 'What it can do',
  'agents.roles.permHint':
    'In Claude Code and OpenCode this is a real block; in Freebuff and Codex it goes as an instruction. Applies to agents started after the change.',
  'agents.roles.coordOnly': 'Coordinates only',
  'agents.roles.coordOnlyHint':
    'In Claude Code, blocks commands and file edits: the agent only plans and delegates. With the second brain on, it can still write to it.',
  'agents.roles.secondBrain': 'Uses the second brain',
  'agents.roles.secondBrainHint': 'Reads your notes (folder set in Settings) before planning and records in them what was done.',
  'agents.roles.empty': 'Create a role to get started.',
  'agents.roles.restoreDefaults': 'Restore defaults',
  'agents.roles.save': 'Save roles',
  'agents.roles.newRole': '+ New role',
  'agents.roles.blank': 'Blank',
  'agents.roles.fromPreset': 'From a template',

  // Modelos prontos de papel (nome e resumo; as instruções ficam em português em rolePresets.ts)
  'agents.preset.arquiteto.name': 'Architect',
  'agents.preset.arquiteto.summary': 'Designs the solution before anyone writes code',
  'agents.preset.designer.name': 'UI designer',
  'agents.preset.designer.summary': 'Takes care of the look and the experience',
  'agents.preset.testes.name': 'Test writer',
  'agents.preset.testes.summary': 'Writes automated tests',
  'agents.preset.seguranca.name': 'Security reviewer',
  'agents.preset.seguranca.summary': 'Looks for security flaws without changing the code',
  'agents.preset.desempenho.name': 'Performance',
  'agents.preset.desempenho.summary': "Measures and speeds up what's slow",
  'agents.preset.pesquisador.name': 'Researcher',
  'agents.preset.pesquisador.summary': 'Searches the web and summarizes, without touching the project',
  'agents.preset.devops.name': 'DevOps',
  'agents.preset.devops.summary': 'Build, installer, scripts and automation',

  // Prompts salvos
  'agents.prompts.title': 'Saved prompts',
  'agents.prompts.subtitleBefore': 'Messages you use often. In the line below, type',
  'agents.prompts.subtitleAfter': 'to pick one.',
  'agents.prompts.onlyIn': 'only in {name}',
  'agents.prompts.deletedWorkspace': 'a deleted project',
  'agents.prompts.allWorkspaces': 'all projects',
  'agents.prompts.namePlaceholder': 'e.g. review before committing',
  'agents.prompts.message': 'Message',
  'agents.prompts.onlyHere': 'Only in this project',
  'agents.prompts.onlyHereHint': 'When off, it shows up in all of them.',
  'agents.prompts.empty': 'No saved prompts yet.',
  'agents.prompts.new': '+ New prompt',

  // Rotinas
  'agents.routines.title': 'Routines',
  'agents.routines.subtitle':
    "Prompts sent to an agent from time to time, while the app is open. Each send uses that agent's limits; a busy agent isn't interrupted.",
  'agents.routines.everyDays': 'every {n} d',
  'agents.routines.everyHours': 'every {n} h',
  'agents.routines.everyMinutes': 'every {n} min',
  'agents.routines.namePlaceholder': 'e.g. check the tests',
  'agents.routines.interval': 'Interval in minutes',
  'agents.routines.prompt': 'Prompt',
  'agents.routines.stepsHint': 'To send in steps, put && alone on a line: each step only goes once the agent finishes the previous one.',
  'agents.routines.empty': 'No routines in this project.',
  'agents.routines.paused': 'paused',
  'agents.routines.next': 'next at {time}',
  'agents.routines.runNow': 'Run now',
  'agents.routines.resume': 'Resume',
  'agents.routines.pause': 'Pause',
  'agents.routines.needAgent': 'Create an agent in this project to be able to add a routine.',
  'agents.routines.new': '+ New routine',

  // Prompt Composer
} satisfies Record<keyof typeof pt, string>
