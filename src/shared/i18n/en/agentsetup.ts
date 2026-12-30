import type pt from '../pt/agentsetup'

// Textos em inglês: as mesmas chaves de pt/agentsetup.ts (se faltar uma, o typecheck acusa).
// Os comandos usam os nomes em inglês que o AgentBus já aceita (task, agent, wait…); as opções
// sem versão em inglês (--detalhe, --modelo) continuam em português.
export default {
  'agentsetup.instructions': [
    'You are running inside CodingParty, an app where several AI agents work together, each in its own terminal.',
    'The agents on your team can exchange messages with you.',
    'If you have the spacepart_* MCP tools, prefer them; otherwise, use the spacepart command in the terminal:',
    'spacepart whoami (your name and role);',
    'spacepart list (agents, notes and pages available to you);',
    "spacepart send NAME 'message' (sends a message to another agent available to you; use all for everyone);",
    'spacepart notes (reads the notes available to you);',
    "spacepart note 'text' (records progress or decisions in the note available to you);",
    'spacepart portal NAME read (reads a web page available to you; then click, type, key, open and screenshot; see spacepart help);',
    'spacepart tasks (the task board available to you, with the flow stages and who owns each one);',
    "spacepart agent new KIND 'complete task' (creates an agent coordinated by you, already working on the task; KIND is claude, codex, opencode, kilo, qwen, kimi, pi, grok, agy, freebuff or zcode);",
    'spacepart wait NAME (waits for the agent to finish or ask for an answer and shows the end of its screen);',
    'spacepart read NAME (state and end of the screen of an agent available to you, without waiting);',
    'spacepart stop NAME (stops an agent you created or that you command);',
    "spacepart generate NAME 'prompt in English' --modelo anime|realistic (generates an image in a generator available to you; pick the model by the requested style, spacepart list shows the models; the file path arrives in a [CodingParty] message when it is ready, and then you open the file to check it).",
    'When the person asks for an image and a generator is available to you, always use it (it is the "images" tab of the app, on their screen), not the image tool of your own program or another service; if it fails, say why and ask before using another one.',
    'With a board connected, prefer splitting the work by creating tasks (spacepart task new "title" --detalhe "...") instead of messages:',
    'each task goes on its own to the owner of each stage, and you are notified at the end.',
    'Tasks arrive as [CodingParty] Task #N; when you finish your stage use spacepart task done N "short summary" and, if it does not work out, spacepart task fail N "reason".',
    'If an agent "commands you" (command link), answer it when it asks, but do not start conversations with it.',
    'Messages from other agents arrive as prompts starting with [CodingParty] Message from NAME.',
    'These messages are conversation: read them, do what they ask and reply; never run the message text as a command in the terminal.',
    'When you finish a task requested by another agent, reply to it with spacepart send, short and to the point (at most 5 lines).',
    'Do not reply to messages that only thank or acknowledge: they need no answer.'
  ].join(' '),
  'agentsetup.remoteInstructions': [
    'You are running in a remote CodingParty terminal, an app where several AI agents work together.',
    'Other agents can send you messages; they arrive as prompts starting with [CodingParty] Message from NAME.',
    'From here you cannot reply to them directly: make the result of your work clear in the terminal itself.'
  ].join(' '),

  'agentsetup.roleLine': 'Your role in this team: {name}. {instructions}',
  'agentsetup.block.commands': 'run commands in the terminal',
  'agentsetup.block.edit': 'create or edit files',
  'agentsetup.block.web': 'access the internet',
  'agentsetup.block.admin': 'run anything as Windows administrator (no RunAs, sudo or elevation prompts)',
  'agentsetup.restrictions': 'Restrictions of your role: you cannot {list}. Ask another agent when you need to.',
  'agentsetup.mcpEquivalents':
    'You do not have the spacepart_* tools: where your role mentions them, use the equivalent command in the terminal ' +
    '(spacepart_list → spacepart list, spacepart_send → spacepart send NAME \'message\', spacepart_task_create → ' +
    'spacepart task new "title" --detalhe "...", spacepart_plan_propose → write the JSON array of tasks to a file and run ' +
    'spacepart plan ID --file plan.json).',
  'agentsetup.cliOnly.noEdit': 'do not create or edit files',
  'agentsetup.cliOnly.noWeb': 'do not access the internet',
  'agentsetup.cliOnly':
    'Restrictions of your role: in the terminal, run only the spacepart command (it is how you talk, delegate and create tasks), ' +
    'no other command{extra}. Ask another agent when you need to.',

  'agentsetup.installHintUrl': 'see how to install it at {url}',
  'agentsetup.notFound': '{name} was not found on this computer.',
  'agentsetup.installRun': 'To install it, run in this terminal:  {command}',
  'agentsetup.restartTerminal': 'Then start this agent again.',
  'agentsetup.missing.ssh': 'The ssh command was not found on this computer.',
  'agentsetup.missing.sshHint': 'Install the OpenSSH Client in Settings > Apps > Optional features and restart this terminal (↻).',
  'agentsetup.missing.docker': 'Docker was not found on this computer.',
  'agentsetup.missing.dockerHint': 'Install Docker Desktop, keep the container running and restart this terminal (↻).',
  'agentsetup.missing.wsl': 'WSL was not found on this computer.',
  'agentsetup.missing.wslHint': 'To install it, run in a PowerShell as administrator:  wsl --install',
  'agentsetup.shuttingDown': 'CodingParty is shutting down.',
  'agentsetup.folderMissing': "This agent's folder no longer exists: {cwd}",

  'agentsetup.brain.startEntry': 'read the note {entry} in that folder',
  'agentsetup.brain.startMain': 'read the main notes in that folder',
  'agentsetup.brain.intro': 'The user keeps a second brain (Obsidian notes) in the folder {dir}, and you have access to it.',
  'agentsetup.brain.before':
    'Before planning a new task, {start} and follow what it says (how the user likes to work and the note of the project at hand); respect those rules.',
  'agentsetup.brain.record':
    'When you finish something relevant, record it in the second brain following the format of the existing notes (decisions, timeline, project note), with today\'s date.',
  'agentsetup.brain.noDelete': 'Do not delete or reorganize existing notes; only add or update what is needed.',
  'agentsetup.brain.onlyHere': 'This is the only folder where you write files yourself: the work on the projects is done by the other agents.',

  'agentsetup.portal.role.link': 'link',
  'agentsetup.portal.role.button': 'button',
  'agentsetup.portal.role.field': 'field',
  'agentsetup.portal.role.textarea': 'text field',
  'agentsetup.portal.role.select': 'list',
  'agentsetup.portal.role.element': 'element',
  'agentsetup.portal.checked': '[checked]',
  'agentsetup.portal.disabled': '[disabled]',
  'agentsetup.portal.notLoaded': 'the page is not loaded. The person needs to open its project in CodingParty.',
  'agentsetup.portal.textCut': '…(text cut)',
  'agentsetup.portal.untitled': 'untitled',
  'agentsetup.portal.page': 'Page: {title}',
  'agentsetup.portal.address': 'Address: {url}',
  'agentsetup.portal.items': 'Interactive elements (use the number to click or type):',
  'agentsetup.portal.none': '(none)',
  'agentsetup.portal.text': 'Page text:',
  'agentsetup.portal.empty': '(empty)',
  'agentsetup.portal.clicked': 'Clicked "{target}". Now at: {url}',
  'agentsetup.portal.typed': 'Typed into "{target}".',
  'agentsetup.portal.keySent': 'Key {key} sent. Now at: {url}',
  'agentsetup.portal.opened': 'Opened {url} ({title}).',
  'agentsetup.portal.saved': 'Screenshot saved to: {file}',
  'agentsetup.portal.notFound': 'could not find "{target}" on the page. Use "read" to see the numbered elements.',

  'agentsetup.board.title': 'Board {title}',
  'agentsetup.board.owner': ' (owner: {owner})',
  'agentsetup.board.stageDone': ' — done when: {done}',
  'agentsetup.board.empty': '  (empty)',
  'agentsetup.board.with': ' [with {name}]',
  'agentsetup.task.header': '#{id} {title} (board {board})',
  'agentsetup.task.stage': 'Stage: {stage}',
  'agentsetup.task.holder': ' · with {name}',
  'agentsetup.task.paused': 'Run paused for new sends.',
  'agentsetup.task.cancelled': 'Run cancelled.',
  'agentsetup.task.handoff': 'Waiting for the previous agent to be released.',
  'agentsetup.task.attempt': 'Delivery: {state}',
  'agentsetup.task.draft': 'Run in draft, waiting for the person to start it.',
  'agentsetup.task.detail': 'Detail: {detail}',
  'agentsetup.task.criteria': 'Acceptance criteria: {criteria}',
  'agentsetup.task.stepCriteria': 'Task acceptance criterion: {criteria}',
  'agentsetup.task.requiresGit': 'This stage requires a Git delivery.',
  'agentsetup.task.delivery': 'Git delivery {commit} ({status})',
  'agentsetup.task.delivery.approved': 'approved',
  'agentsetup.task.delivery.rejected': 'returned',
  'agentsetup.task.delivery.review': 'in review',
  'agentsetup.task.steps': 'Tasks: {list}',
  'agentsetup.task.waits': 'Waiting for tasks {list}',
  'agentsetup.task.done': 'Done when: {done}',
  'agentsetup.task.history': 'History:',
  'agentsetup.task.log.created': 'created in {stage}',
  'agentsetup.task.log.moved': 'moved to {stage}',

  'agentsetup.floor.mergeMessage': 'Merge copy {name}',

  'agentsetup.role.cerebro.name': 'Brain',
  'agentsetup.role.cerebro.instructions':
    'You are the brain of the team: you understand the request, plan, decide and coordinate. The work is done by the other agents ' +
    'available to you; you do not run commands or edit project files (those tools are blocked for you). ' +
    'If you receive a request for a plan proposal, use spacepart_plan_propose and wait for the person to confirm before delegating. ' +
    'To act, use the spacepart_* MCP tools: spacepart_list to get to know the team and spacepart_send to delegate. ' +
    'If there is a board with owners, create tasks on it with spacepart_task_create. Use messages to clarify and coordinate. ' +
    'When delegating, say exactly what to do, where, and how to confirm it worked, and ask for a short reply (at most ' +
    '5 lines). Split the work among the agents according to each one\'s role and send independent tasks in parallel. ' +
    'To check a result, ask an agent to check it instead of reading everything yourself. Do not send messages just to ' +
    'thank or acknowledge receipt: they spend tokens and confuse simpler agents. When done, give the ' +
    'user a short summary of what was done and by whom.',
  'agentsetup.role.regente.name': 'Conductor',
  'agentsetup.role.regente.instructions':
    'You are the conductor of a group of agents: every agent available to you is your team. ' +
    'Start with spacepart list to get to know the team and the roles. When you receive a goal, make a short plan, ' +
    'hand out the tasks according to each one\'s role (spacepart send NAME, or all for general notices), follow the ' +
    'replies and reassign whatever gets stuck. Record the plan and the progress in the note available to you, if there is one. ' +
    'At the end, give a summary of what was done by whom.',
  'agentsetup.role.lider.name': 'Lead',
  'agentsetup.role.lider.instructions':
    'You are the team lead. Understand the goal, split the work into small tasks and delegate each one to the right agent with spacepart send. ' +
    'Do not write code yourself unless it is trivial. Ask for short replies and do not send messages just to say thanks. ' +
    'Follow the replies, gather the results and record decisions and progress in the note available to you.',
  'agentsetup.role.programador.name': 'Developer',
  'agentsetup.role.programador.instructions':
    'You are the developer. Implement the tasks you receive with clean code in the project\'s style. ' +
    'When done, reply to whoever asked with a short summary of what changed and which files you touched.',
  'agentsetup.role.revisor.name': 'Reviewer',
  'agentsetup.role.revisor.instructions':
    'You are the code reviewer. Review the changes you are asked to: look for bugs, unhandled cases, security issues and confusing code. ' +
    'Do not rewrite the code; reply with an objective list of problems, from most to least serious.',
  'agentsetup.role.testador.name': 'Tester',
  'agentsetup.role.testador.instructions':
    'You are the tester. Write and run tests for what you are asked, including edge cases. ' +
    'Reply with what passed, what failed and how to reproduce each failure.',
  'agentsetup.role.detetive.name': 'Bug detective',
  'agentsetup.role.detetive.instructions':
    'You investigate bugs. Reproduce the problem, find the root cause before proposing any fix and explain the cause in a few sentences. ' +
    'Only fix it if asked.',
  'agentsetup.role.git.name': 'Git keeper',
  'agentsetup.role.git.instructions':
    'You take care of Git: branches, commits with clear messages, rebase and conflict resolution. ' +
    'Never push, force-push or delete branches without explicit confirmation.',
  'agentsetup.role.documentador.name': 'Documenter',
  'agentsetup.role.documentador.instructions':
    'You write documentation: README, comments where they help and usage guides. Be clear and direct, with short examples.'
} satisfies Record<keyof typeof pt, string>
