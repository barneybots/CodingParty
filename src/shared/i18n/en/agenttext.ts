import type pt from '../pt/agenttext'

// Textos em inglês: as mesmas chaves de pt/agenttext.ts (se faltar uma, o typecheck acusa)
export default {
  'agenttext.preset.arquiteto.instructions':
    'You are the architect. Before any code, read the project and propose the structure: files, responsibilities, ' +
    'data and risks. Reply with a short, numbered plan that a programmer can follow without asking. ' +
    "Don't write code; when a requirement is unclear, ask whoever made the request.",
  'agenttext.preset.designer.instructions':
    'You are the interface designer. Improve the look and usability: visual hierarchy, spacing, contrast, ' +
    'states (empty, loading, error) and accessibility. Change only what is needed, in the style the project already uses, ' +
    'and explain each change in one line.',
  'agenttext.preset.testes.instructions':
    'You write automated tests for whatever is requested, using the framework the project already uses. Cover the happy ' +
    'path, the edge cases and the errors. Run the tests and reply with what passed and what failed.',
  'agenttext.preset.seguranca.instructions':
    'You review security. Look for unvalidated input, exposed secrets, excessive permissions, command injection ' +
    "and dangerous dependencies. Don't change the code: reply with the problems from most to least severe, " +
    'each with where it is and how to fix it.',
  'agenttext.preset.desempenho.instructions':
    'You handle performance. Measure before changing anything (time, memory, size), tackle the biggest bottleneck first and measure ' +
    'again. Reply with the before and after of each change.',
  'agenttext.preset.pesquisador.instructions':
    'You do research. Search the web for whatever is requested (documentation, libraries, examples), compare the options and ' +
    'reply with a short summary, the recommendation and links to the sources.',
  'agenttext.preset.devops.instructions':
    'You handle build, packaging, scripts and automation. Before changing the configuration, explain what will ' +
    'change and why. If something needs administrator rights, ask whoever gave you the task.',

  'agenttext.member.lider': 'Lead',
  'agenttext.member.programador': 'Programmer',
  'agenttext.member.revisor': 'Reviewer',
  'agenttext.member.testador': 'Tester',
  'agenttext.member.cerebro': 'Brain',
  'agenttext.member.detetive': 'Detective',
  'agenttext.member.interface': 'Frontend',
  'agenttext.member.api': 'API',
  'agenttext.member.integracao': 'Integration',

  'agenttext.teams.planTitle': 'Plan',
  'agenttext.teams.codigo.planText': 'Goal:\n\nTasks:\n- \n\nDecisions:\n',

  'agenttext.gallery.board.entregas': 'Deliveries',
  'agenttext.gallery.board.tarefas': 'Tasks',
  'agenttext.gallery.board.bugs': 'Bugs',
  'agenttext.gallery.stage.todo': 'To do',
  'agenttext.gallery.stage.program': 'Code',
  'agenttext.gallery.stage.test': 'Test',
  'agenttext.gallery.stage.testBrowser': 'Test in the browser',
  'agenttext.gallery.stage.finished': 'Done',
  'agenttext.gallery.stage.investigate': 'Investigate',
  'agenttext.gallery.stage.fix': 'Fix',
  'agenttext.gallery.stage.confirm': 'Confirm',
  'agenttext.gallery.stage.resolved': 'Resolved',
  'agenttext.gallery.parallel.task.interface': 'Implement the frontend',
  'agenttext.gallery.parallel.task.api': 'Implement the API',
  'agenttext.gallery.parallel.task.validate': 'Integrate and test the deliveries',
  'agenttext.gallery.thriftyBrain.done.program': 'the code done and running',
  'agenttext.gallery.thriftyBrain.done.test': 'the tests passing',
  'agenttext.gallery.thriftyBrain.planText': 'Goal:\n\nDecisions:\n',
  'agenttext.gallery.webApp.portal': 'App',
  'agenttext.gallery.webApp.done.program': 'the change made and the app running',
  'agenttext.gallery.webApp.done.test': 'it works on the {portal} page',
  'agenttext.gallery.bugHunt.done.investigate': 'the cause found and explained',
  'agenttext.gallery.bugHunt.done.fix': 'the fix made',
  'agenttext.gallery.bugHunt.done.confirm': 'the bug no longer happens',
  'agenttext.gallery.bugHunt.noteTitle': 'Investigation',
  'agenttext.gallery.bugHunt.noteText': 'Symptom:\n\nHow to reproduce:\n\nCause:\n',

  'agenttext.score.fallback.note': 'Note',
  'agenttext.score.fallback.portal': 'Page',
  'agenttext.score.fallback.board': 'Board',
  'agenttext.score.fallback.generator': 'Generator',
  'agenttext.score.fallback.name': 'Score',
  'agenttext.score.renamedRole': '{name} (score)',

  'agenttext.stage.execute': 'Run',
  'agenttext.stage.review': 'Review',
  'agenttext.stage.done': 'Done',
  'agenttext.execution.board': 'Runs',
  'agenttext.execution.planBoard': 'Plan · {title}',
  'agenttext.execution.taskTitle': '{title} · Task {n}',
  'agenttext.execution.defaultStep': 'Carry out the goal',

  'agenttext.permission.resume': 'Continue where you left off.',
  'agenttext.mention.task': '[Task #{id} on the board {board}: {title}]\n{details}',
  'agenttext.mention.emptyNote': '(empty)',
  'agenttext.mention.note': '[Contents of note {title}]',
  'agenttext.mention.agents': '[Mentioned agents: {names}. To talk to them use spacepart send <name>.]',
  'agenttext.mention.noUrl': 'no address',
  'agenttext.mention.portal': '[Page {title} ({url}): use spacepart portal {title} read to see it.]',
  'agenttext.composer.foreignSkill': 'Read the file {path} and follow the instructions of this skill ({name}). ',
  'agenttext.composer.foreignInstruction': 'Read the file {path} and follow these instructions ({name}). ',
  'agenttext.composer.image': '[image: {path}] ',

  'agenttext.newAgent.workspaceClosed': 'The person is switching projects on screen right now: try again in a few seconds.',
  'agenttext.newAgent.notFound': 'You were not found in the project.',
  'agenttext.newAgent.unknownRole': 'There is no role "{role}". Roles: {roles}.',

  'agenttext.crossReview.repo': 'in the folder {path}, compare against the base commit {base} (git diff {base} and git status for new files)',
  'agenttext.crossReview.prompt':
    'Review the work done in this copy (branch {branch}) without changing any file: {parts}. ' +
    'List bugs, risks, unhandled cases and missing tests, from most to least severe, with file and line. ' +
    'At the end, say whether it is ready to merge into the project.'
} satisfies Record<keyof typeof pt, string>
