// Textos em português (a referência). Chaves começam por 'view.' (ou 'common.' nos comuns).
export default {
  // Textos usados em vários nós
  'view.reload': 'Recarregar',

  // Nó de terminal
  'view.terminal.close': 'Fechar terminal',
  'view.terminal.unloadedBody': 'Descarregado para liberar memória',
  'view.terminal.exitedLine': '[processo encerrado com código {code}]',
  'view.terminal.openFailed': 'Não consegui abrir este terminal: {error}',

  // Fechar terminais (confirmação)
  'view.closeOne.title': 'Fechar o terminal "{name}"?',
  'view.closeOne.message': 'O processo que está rodando nele será encerrado.',
  'view.closeMany.title': 'Fechar {n} terminais?',
  'view.closeMany.message': 'Os processos que estão rodando neles serão encerrados.\n\n{names}',
  'view.closeMany.confirm': 'Fechar terminais',

  // Busca no terminal
  'view.find.placeholder': 'Buscar no terminal',
  'view.find.count': '{i} de {n}',
  'view.find.none': 'nada',
  'view.find.matchCase': 'Diferenciar maiúsculas',
  'view.find.previous': 'Anterior (Shift+Enter)',
  'view.find.next': 'Próxima (Enter)',
  'view.find.close': 'Fechar (Esc)',

  // Portal
  'view.portal.forward': 'Avançar',
  'view.portal.placeholder': 'Digite um endereço (ex.: localhost:3000) e aperte Enter',

  // Gerador de imagens
  'view.gen.starting': 'Ligando o ComfyUI…',
  'view.gen.off': 'ComfyUI desligado',
  'view.gen.checking': 'Conferindo…',
  'view.gen.noAnswer': 'O ComfyUI não respondeu',
  'view.gen.notAutoStarted':
    'O ComfyUI está em {path}, mas não ligou sozinho (veja nas Configurações se “Ligar o ComfyUI sozinho” está marcado).',
  'view.gen.notFound':
    'Não achei o ComfyUI neste computador. Nas Configurações → Imagens, escolha a pasta do ComfyUI portátil (a que tem python_embeded) ou o endereço de um ComfyUI já aberto ({url}).',
  'view.gen.install': 'Instalar a geração de imagens',
  'view.gen.generating': 'Gerando… {s}s',
  'view.gen.queued': 'Na fila…',
  'view.gen.moreQueued': ' · mais {n} na fila',
  'view.gen.requestedBy': ' · pedido de {name}',
  'view.gen.promptPlaceholder': 'O que a imagem deve mostrar? Em inglês funciona melhor. Ctrl+Enter gera.',
  'view.gen.defaultModel': 'Padrão ({name})',
  'view.gen.firstModel': 'Primeiro modelo do ComfyUI',
  'view.gen.sizeTitle': 'Tamanho da imagem',
  'view.gen.more': 'Mais ajustes',
  'view.gen.negative': 'O que evitar',
  'view.gen.stepsHint': 'Mais passos: mais detalhe e mais tempo. 20 a 30 costuma bastar.',
  'view.gen.steps': 'Passos',
  'view.gen.cfgHint': 'O quanto a imagem segue o prompt. 5 a 8 costuma ficar bom.',
  'view.gen.seedHint': 'Vazio: cada imagem sai diferente. Com um número, dá para repetir a mesma imagem.',
  'view.gen.seed': 'Seed',
  'view.gen.seedPlaceholder': 'aleatória',
  'view.gen.generateAnother': 'Gerar mais uma',
  'view.gen.generate': 'Gerar'
} satisfies Record<string, string>
