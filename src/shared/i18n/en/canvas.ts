import type pt from '../pt/canvas'

// Textos em inglês: as mesmas chaves de pt/canvas.ts (se faltar uma, o typecheck acusa)
export default {
  // Menu do botão direito no canvas
  'canvas.menu.newAgent': 'New agent here',
  'canvas.menu.newNote': 'New note here',
  'canvas.menu.newPortal': 'New portal here',
  'canvas.menu.newBoard': 'New task board here',
  'canvas.menu.newGenerator': 'New image generator here',
  'canvas.menu.newTree': 'New file tree here',
  'canvas.menu.newGroup': 'New group here',
  'canvas.menu.palette': 'Command palette',
  'canvas.minimap': 'Minimap',

  // Canvas vazio
  'canvas.empty.title': 'Build your team of agents',
  'canvas.empty.text':
    'Each agent runs in its own terminal. Link them together and they talk, split up tasks and log their progress in notes.',
  'canvas.empty.teamTitle': 'Ready-made team',
  'canvas.empty.teamText': 'Lead, developer, reviewer… already linked, with roles.',
  'canvas.empty.agentTitle': 'Single agent',
  'canvas.empty.agentText': 'A Claude Code, OpenCode, Freebuff, Codex or shell.',
  'canvas.empty.keyAgent': 'new agent',
  'canvas.empty.keyNote': 'new note',
  'canvas.empty.keyCommands': 'all commands',

  // Textos usados em vários nós
  'canvas.openFolder': 'Open folder',
  'canvas.copyPath': 'Copy path',
  'canvas.showInFolder': 'Show in folder',
  'canvas.removeFromCanvas': 'Remove from canvas',
  'canvas.citeInComposer': 'Cite in Composer',
  'canvas.reload': 'Reload',
  'canvas.backToTerminal': 'Back to the terminal',
  'canvas.composerTitle': 'Prompt Composer · Ctrl+Shift+Space',
  'canvas.backToCanvas': 'Back to the canvas · Ctrl+Shift+F',
  'canvas.renameHint': 'Double-click to rename',

  // Estado do terminal
  'canvas.state.unloaded': 'Unloaded',
  'canvas.state.exited': 'Exited',
  'canvas.state.done': 'Done',
  'canvas.state.waiting': 'Waiting for you',
  'canvas.state.working': 'Working…',
  'canvas.state.image': 'Waiting for the image',
  'canvas.state.idle': 'Idle',

  // Nó de terminal
  'canvas.terminal.bypassHint': 'Bypass mode: this agent runs commands and edits files without asking for permission',
  'canvas.terminal.routineHint': 'Has an active routine. Click to see it.',
  'canvas.terminal.narrowHint':
    '{agent} needs {min} columns and only {cols} fit here: its screen may get garbled. Click to widen.',
  'canvas.terminal.viewChat': 'View as chat (formatted replies)',
  'canvas.terminal.composerDraft': 'Prompt Composer (draft saved) · Ctrl+Shift+Space',
  'canvas.terminal.openFocus': 'Open large (focus mode) · Ctrl+Shift+F',
  'canvas.terminal.menuOpenLarge': 'Open large',
  'canvas.terminal.menuZoom': 'Zoom to 100% here',
  'canvas.terminal.menuRestart': 'Restart',
  'canvas.terminal.menuBypassOff': 'Ask for permission again (restarts)',
  'canvas.terminal.menuBypassOn': 'Skip permission prompts: bypass (restarts)',
  'canvas.terminal.bypassConfirmTitle': 'Turn on bypass mode for {name}?',
  'canvas.terminal.bypassConfirmMessage': 'It will run commands and edit files without asking. The terminal restarts.',
  'canvas.terminal.bypassConfirm': 'Turn on bypass',
  'canvas.terminal.menuUnload': 'Unload (frees memory)',
  'canvas.terminal.close': 'Close terminal',
  'canvas.terminal.awayMesa': 'Open on the Desk',
  'canvas.terminal.awayFocus': 'Open in focus mode',
  'canvas.terminal.bringBack': 'Bring it back here',
  'canvas.terminal.unloadedBody': 'Unloaded to free memory',
  'canvas.terminal.exitedLine': '[process exited with code {code}]',

  // Fechar terminais (confirmação)
  'canvas.closeOne.title': 'Close the terminal "{name}"?',
  'canvas.closeOne.message': 'The process running in it will be stopped.',
  'canvas.closeMany.title': 'Close {n} terminals?',
  'canvas.closeMany.message': 'The processes running in them will be stopped.\n\n{names}',
  'canvas.closeMany.confirm': 'Close terminals',

  // Busca no terminal
  'canvas.find.placeholder': 'Search the terminal',
  'canvas.find.count': '{i} of {n}',
  'canvas.find.none': 'no results',
  'canvas.find.matchCase': 'Match case',
  'canvas.find.previous': 'Previous (Shift+Enter)',
  'canvas.find.next': 'Next (Enter)',
  'canvas.find.close': 'Close (Esc)',

  // Visão de conversa
  'canvas.chat.you': 'You',
  'canvas.chat.empty': 'The conversation shows up here after the first message to this Claude Code.',
  'canvas.chat.working': 'Claude is working…',
  'canvas.chat.placeholder': 'Write to Claude… (Enter sends, Shift+Enter adds a line)',
  'canvas.chat.send': 'Send',

  // Nota
  'canvas.note.delete': 'Delete note',
  'canvas.note.placeholder': 'Write here… Agents linked to this note can read and write in it.',

  // Arquivo
  'canvas.file.missing': 'The file is no longer there.',
  'canvas.file.empty': '(empty)',

  // Desenho
  'canvas.shape.color': 'Color',
  'canvas.shape.delete': 'Delete drawing',
  'canvas.shape.textPlaceholder': 'Text',

  // Grupo
  'canvas.group.color': 'Group color',
  'canvas.group.mesaHint': 'Open on the Desk: the agents in a grid, at full size · Ctrl+Shift+M',
  'canvas.group.mesa': 'Desk',
  'canvas.group.fit': 'Fit the group to the screen',
  'canvas.group.writeAll': 'Write to every agent in the group',
  'canvas.group.saveTeam': 'Save as a ready-made team (shows up under Ready-made team)',
  'canvas.group.exportScore': 'Export as a score (a file to keep or send to someone)',
  'canvas.group.conductorHint': 'Adds a conductor agent linked to everyone in the group',
  'canvas.group.conductor': '+ Conductor',
  'canvas.group.ungroup': 'Ungroup (the nodes stay on the canvas)',

  // Portal
  'canvas.portal.close': 'Close portal',
  'canvas.portal.forward': 'Forward',
  'canvas.portal.stop': 'Stop',
  'canvas.portal.placeholder': 'Type an address (e.g. localhost:3000) and press Enter',

  // Árvore de arquivos
  'canvas.tree.refresh': 'Refresh',
  'canvas.tree.reading': 'Reading…',
  'canvas.tree.missing': 'This folder is no longer there.',
  'canvas.tree.empty': 'Empty folder',
  'canvas.tree.truncated': 'Folder too large: showing only the beginning.',
  'canvas.tree.fileHint': '{path}\nDouble-click to open',
  'canvas.tree.place': 'Put on the canvas',

  // Ligações
  'canvas.edge.commands': 'commands',
  'canvas.edge.readOnlyBadge': 'read-only',
  'canvas.edge.working': ' (working on it)',
  'canvas.edge.noMessages': 'No messages through this link yet',
  'canvas.edge.typeTitle': 'Link type',
  'canvas.edge.typePlaceholder': 'link type',
  'canvas.edge.conversation': 'Conversation',
  'canvas.edge.conversationHint': 'both talk freely',
  'canvas.edge.commandsOver': '{a} gives orders to {b}',
  'canvas.edge.onlyReplies': '{name} only replies',
  'canvas.edge.readWrite': 'Reads and writes',
  'canvas.edge.readOnly': 'Read-only',
  'canvas.edge.readOnlyHint': "doesn't write or act",
  'canvas.edge.drawCable': 'Draw as a cable',
  'canvas.edge.drawRail': 'Draw as a rail',
  'canvas.edge.cableHint': 'hangs and sways',
  'canvas.edge.railHint': 'straight, for busy canvases',
  'canvas.edge.labelPlaceholder': 'e.g. reviews, asks for tests',
  'canvas.edge.changeLabel': 'Change the label',
  'canvas.edge.writeLabel': 'Add a label',
  'canvas.edge.remove': 'Remove the link',

  // Trava de segurança
  'canvas.guard.admin': 'Administrator',
  'canvas.guard.registro': 'Windows Registry',
  'canvas.guard.apagar': 'Deleting outside the folder',
  'canvas.guard.aria': 'Permission requests',
  'canvas.guard.goToAgent': 'Go to the agent',
  'canvas.guard.block': 'Block',
  'canvas.guard.allow': 'Allow this time',

  // Modo foco
  'canvas.focus.aria': '{title} in focus mode',
  'canvas.focus.viewChat': 'View as chat',
  'canvas.focus.showOnCanvas': 'Show on the canvas',
  'canvas.focus.full': 'Fill the whole screen',
  'canvas.focus.panel': 'Show beside the canvas',

  // Gerador de imagens
  'canvas.gen.comfyAt': 'ComfyUI at {url}',
  'canvas.gen.comfyManaged': ' · started by CodingParty',
  'canvas.gen.startingFrom': 'Starting ComfyUI from {path}',
  'canvas.gen.checkingComfy': 'Checking ComfyUI…',
  'canvas.gen.starting': 'Starting ComfyUI…',
  'canvas.gen.off': 'ComfyUI off',
  'canvas.gen.checking': 'Checking…',
  'canvas.gen.openImage': 'Open the image',
  'canvas.gen.toCanvas': 'Put on the canvas as a file',
  'canvas.gen.removeFromGallery': 'Remove from the gallery (the file stays)',
  'canvas.gen.openImagesFolder': 'Open the images folder',
  'canvas.gen.startingLong': 'Starting ComfyUI… It can take up to about 2 minutes.',
  'canvas.gen.noAnswer': "ComfyUI didn't respond",
  'canvas.gen.notAutoStarted':
    'ComfyUI is in {path}, but it didn’t start on its own (check in Settings whether “Start ComfyUI automatically” is on).',
  'canvas.gen.notFound':
    'Couldn’t find ComfyUI on this computer. In Settings → Images, choose the portable ComfyUI folder (the one with python_embeded) or the address of a ComfyUI that’s already running ({url}).',
  'canvas.gen.checkAgain': 'Then click “ComfyUI off” at the top of this node to check again.',
  'canvas.gen.install': 'Install image generation',
  'canvas.gen.emptyHint': 'Describe what the image should show and click Generate. Agents linked to this node can generate too.',
  'canvas.gen.generating': 'Generating… {s}s',
  'canvas.gen.queued': 'Queued…',
  'canvas.gen.moreQueued': ' · {n} more in the queue',
  'canvas.gen.requestedBy': ' · requested by {name}',
  'canvas.gen.seeAll': 'See all in the folder',
  'canvas.gen.promptPlaceholder': 'What should the image show? English works best. Ctrl+Enter generates.',
  'canvas.gen.modelTitle': 'ComfyUI model (checkpoint)',
  'canvas.gen.defaultModel': 'Default ({name})',
  'canvas.gen.firstModel': 'First ComfyUI model',
  'canvas.gen.sizeTitle': 'Image size',
  'canvas.gen.moreHint': 'More settings: what to avoid, steps, CFG and seed',
  'canvas.gen.more': 'More settings',
  'canvas.gen.negative': 'What to avoid',
  'canvas.gen.stepsHint': 'More steps: more detail and more time. 20 to 30 is usually enough.',
  'canvas.gen.steps': 'Steps',
  'canvas.gen.cfgHint': 'How closely the image follows the prompt. 5 to 8 usually works well.',
  'canvas.gen.seedHint': 'Empty: every image comes out different. With a number, you can repeat the same image.',
  'canvas.gen.seed': 'Seed',
  'canvas.gen.seedPlaceholder': 'random',
  'canvas.gen.generateAnother': 'Generate another',
  'canvas.gen.generate': 'Generate'
} satisfies Record<keyof typeof pt, string>
