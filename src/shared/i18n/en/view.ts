import type pt from '../pt/view'

// Textos em inglês: as mesmas chaves de pt/view.ts (se faltar uma, o typecheck acusa)
export default {
  // Textos usados em vários nós
  'view.reload': 'Reload',

  // Nó de terminal
  'view.terminal.close': 'Close terminal',
  'view.terminal.unloadedBody': 'Unloaded to free memory',
  'view.terminal.exitedLine': '[process exited with code {code}]',
  'view.terminal.openFailed': 'Could not open this terminal: {error}',

  // Fechar terminais (confirmação)
  'view.closeOne.title': 'Close the terminal "{name}"?',
  'view.closeOne.message': 'The process running in it will be stopped.',
  'view.closeMany.title': 'Close {n} terminals?',
  'view.closeMany.message': 'The processes running in them will be stopped.\n\n{names}',
  'view.closeMany.confirm': 'Close terminals',

  // Busca no terminal
  'view.find.placeholder': 'Search the terminal',
  'view.find.count': '{i} of {n}',
  'view.find.none': 'no results',
  'view.find.matchCase': 'Match case',
  'view.find.previous': 'Previous (Shift+Enter)',
  'view.find.next': 'Next (Enter)',
  'view.find.close': 'Close (Esc)',

  // Portal
  'view.portal.forward': 'Forward',
  'view.portal.placeholder': 'Type an address (e.g. localhost:3000) and press Enter',

  // Gerador de imagens
  'view.gen.starting': 'Starting ComfyUI…',
  'view.gen.off': 'ComfyUI off',
  'view.gen.checking': 'Checking…',
  'view.gen.noAnswer': "ComfyUI didn't respond",
  'view.gen.notAutoStarted':
    'ComfyUI is in {path}, but it didn’t start on its own (check in Settings whether “Start ComfyUI automatically” is on).',
  'view.gen.notFound':
    'Couldn’t find ComfyUI on this computer. In Settings → Images, choose the portable ComfyUI folder (the one with python_embeded) or the address of a ComfyUI that’s already running ({url}).',
  'view.gen.install': 'Install image generation',
  'view.gen.generating': 'Generating… {s}s',
  'view.gen.queued': 'Queued…',
  'view.gen.moreQueued': ' · {n} more in the queue',
  'view.gen.requestedBy': ' · requested by {name}',
  'view.gen.promptPlaceholder': 'What should the image show? English works best. Ctrl+Enter generates.',
  'view.gen.defaultModel': 'Default ({name})',
  'view.gen.firstModel': 'First ComfyUI model',
  'view.gen.sizeTitle': 'Image size',
  'view.gen.more': 'More settings',
  'view.gen.negative': 'What to avoid',
  'view.gen.stepsHint': 'More steps: more detail and more time. 20 to 30 is usually enough.',
  'view.gen.steps': 'Steps',
  'view.gen.cfgHint': 'How closely the image follows the prompt. 5 to 8 usually works well.',
  'view.gen.seedHint': 'Empty: every image comes out different. With a number, you can repeat the same image.',
  'view.gen.seed': 'Seed',
  'view.gen.seedPlaceholder': 'random',
  'view.gen.generateAnother': 'Generate another',
  'view.gen.generate': 'Generate'
} satisfies Record<keyof typeof pt, string>
