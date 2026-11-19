// Textos em português (a referência). Chaves começam por 'canvas.' (ou 'common.' nos comuns).
export default {
  // Menu do botão direito no canvas
  'canvas.menu.newAgent': 'Novo agente aqui',
  'canvas.menu.newNote': 'Nova nota aqui',
  'canvas.menu.newPortal': 'Novo portal aqui',
  'canvas.menu.newBoard': 'Novo quadro de tarefas aqui',
  'canvas.menu.newGenerator': 'Novo gerador de imagens aqui',
  'canvas.menu.newTree': 'Nova árvore de arquivos aqui',
  'canvas.menu.newGroup': 'Novo grupo aqui',
  'canvas.menu.palette': 'Paleta de comandos',
  'canvas.minimap': 'Minimapa',

  // Canvas vazio
  'canvas.empty.title': 'Monte sua equipe de agentes',
  'canvas.empty.text':
    'Cada agente roda no seu terminal. Ligue um ao outro e eles conversam, dividem tarefas e registram o progresso em notas.',
  'canvas.empty.teamTitle': 'Equipe pronta',
  'canvas.empty.teamText': 'Líder, programador, revisor… já ligados e com papéis.',
  'canvas.empty.agentTitle': 'Agente avulso',
  'canvas.empty.agentText': 'Um Claude Code, OpenCode, Freebuff, Codex ou shell.',
  'canvas.empty.keyAgent': 'novo agente',
  'canvas.empty.keyNote': 'nova nota',
  'canvas.empty.keyCommands': 'todos os comandos',

  // Textos usados em vários nós
  'canvas.openFolder': 'Abrir a pasta',
  'canvas.copyPath': 'Copiar o caminho',
  'canvas.showInFolder': 'Mostrar na pasta',
  'canvas.removeFromCanvas': 'Tirar do canvas',
  'canvas.citeInComposer': 'Citar no Composer',
  'canvas.reload': 'Recarregar',
  'canvas.backToTerminal': 'Voltar ao terminal',
  'canvas.composerTitle': 'Prompt Composer · Ctrl+Shift+Espaço',
  'canvas.backToCanvas': 'Voltar ao canvas · Ctrl+Shift+F',
  'canvas.renameHint': 'Duplo clique para renomear',

  // Estado do terminal
  'canvas.state.unloaded': 'Descarregado',
  'canvas.state.exited': 'Encerrado',
  'canvas.state.done': 'Terminou',
  'canvas.state.waiting': 'Esperando você',
  'canvas.state.working': 'Trabalhando…',
  'canvas.state.image': 'Esperando a imagem',
  'canvas.state.idle': 'Parado',

  // Nó de terminal
  'canvas.terminal.bypassHint': 'Modo bypass: este agente roda comandos e edita arquivos sem pedir permissão',
  'canvas.terminal.routineHint': 'Tem rotina ativa. Clique para ver.',
  'canvas.terminal.narrowHint':
    '{agent} precisa de {min} colunas e aqui cabem {cols}: a tela dele pode embaralhar. Clique para alargar.',
  'canvas.terminal.viewChat': 'Ver como conversa (respostas formatadas)',
  'canvas.terminal.composerDraft': 'Prompt Composer (há um rascunho) · Ctrl+Shift+Espaço',
  'canvas.terminal.openFocus': 'Abrir grande (modo foco) · Ctrl+Shift+F',
  'canvas.terminal.menuOpenLarge': 'Abrir grande',
  'canvas.terminal.menuZoom': 'Zoom 100% aqui',
  'canvas.terminal.menuRestart': 'Reiniciar',
  'canvas.terminal.menuBypassOff': 'Voltar a pedir permissão (reinicia)',
  'canvas.terminal.menuBypassOn': 'Sem pedir permissão: bypass (reinicia)',
  'canvas.terminal.bypassConfirmTitle': 'Ligar o modo bypass em {name}?',
  'canvas.terminal.bypassConfirmMessage': 'Ele vai rodar comandos e editar arquivos sem perguntar. O terminal reinicia.',
  'canvas.terminal.bypassConfirm': 'Ligar bypass',
  'canvas.terminal.menuUnload': 'Descarregar (libera memória)',
  'canvas.terminal.close': 'Fechar terminal',
  'canvas.terminal.awayMesa': 'Aberto na Mesa',
  'canvas.terminal.awayFocus': 'Aberto em modo foco',
  'canvas.terminal.bringBack': 'Voltar para cá',
  'canvas.terminal.unloadedBody': 'Descarregado para liberar memória',
  'canvas.terminal.exitedLine': '[processo encerrado com código {code}]',

  // Fechar terminais (confirmação)
  'canvas.closeOne.title': 'Fechar o terminal "{name}"?',
  'canvas.closeOne.message': 'O processo que está rodando nele será encerrado.',
  'canvas.closeMany.title': 'Fechar {n} terminais?',
  'canvas.closeMany.message': 'Os processos que estão rodando neles serão encerrados.\n\n{names}',
  'canvas.closeMany.confirm': 'Fechar terminais',

  // Busca no terminal
  'canvas.find.placeholder': 'Buscar no terminal',
  'canvas.find.count': '{i} de {n}',
  'canvas.find.none': 'nada',
  'canvas.find.matchCase': 'Diferenciar maiúsculas',
  'canvas.find.previous': 'Anterior (Shift+Enter)',
  'canvas.find.next': 'Próxima (Enter)',
  'canvas.find.close': 'Fechar (Esc)',

  // Visão de conversa
  'canvas.chat.you': 'Você',
  'canvas.chat.empty': 'A conversa aparece aqui depois da primeira mensagem para este Claude Code.',
  'canvas.chat.working': 'Claude está trabalhando…',
  'canvas.chat.placeholder': 'Escreva para o Claude… (Enter envia, Shift+Enter quebra linha)',
  'canvas.chat.send': 'Enviar',

  // Nota
  'canvas.note.delete': 'Apagar nota',
  'canvas.note.placeholder': 'Escreva aqui… Agentes ligados a esta nota podem ler e escrever nela.',

  // Arquivo
  'canvas.file.missing': 'O arquivo não está mais nesse lugar.',
  'canvas.file.empty': '(vazio)',

  // Desenho
  'canvas.shape.color': 'Cor',
  'canvas.shape.delete': 'Apagar desenho',
  'canvas.shape.textPlaceholder': 'Texto',

  // Grupo
  'canvas.group.color': 'Cor do grupo',
  'canvas.group.mesaHint': 'Abrir na Mesa: os agentes em grade, em tamanho real · Ctrl+Shift+M',
  'canvas.group.mesa': 'Mesa',
  'canvas.group.fit': 'Ajustar o grupo à tela',
  'canvas.group.writeAll': 'Escrever para todos os agentes do grupo',
  'canvas.group.saveTeam': 'Salvar como equipe pronta (aparece em Equipe pronta)',
  'canvas.group.exportScore': 'Exportar como partitura (arquivo para guardar ou mandar para alguém)',
  'canvas.group.conductorHint': 'Adiciona um agente regente ligado a todos do grupo',
  'canvas.group.conductor': '+ Regente',
  'canvas.group.ungroup': 'Desfazer grupo (os nós continuam no canvas)',

  // Portal
  'canvas.portal.close': 'Fechar portal',
  'canvas.portal.forward': 'Avançar',
  'canvas.portal.stop': 'Parar',
  'canvas.portal.placeholder': 'Digite um endereço (ex.: localhost:3000) e aperte Enter',

  // Árvore de arquivos
  'canvas.tree.refresh': 'Atualizar',
  'canvas.tree.reading': 'Lendo…',
  'canvas.tree.missing': 'Esta pasta não está mais nesse lugar.',
  'canvas.tree.empty': 'Pasta vazia',
  'canvas.tree.truncated': 'Pasta muito grande: mostrando só o começo.',
  'canvas.tree.fileHint': '{path}\nDuplo clique abre',
  'canvas.tree.place': 'Pôr no canvas',

  // Ligações
  'canvas.edge.commands': 'comanda',
  'canvas.edge.readOnlyBadge': 'só lê',
  'canvas.edge.working': ' (trabalhando nisso)',
  'canvas.edge.noMessages': 'Nenhuma mensagem por esta ligação ainda',
  'canvas.edge.typeTitle': 'Tipo da ligação',
  'canvas.edge.typePlaceholder': 'tipo da ligação',
  'canvas.edge.conversation': 'Conversa',
  'canvas.edge.conversationHint': 'os dois falam à vontade',
  'canvas.edge.commandsOver': '{a} manda em {b}',
  'canvas.edge.onlyReplies': '{name} só responde',
  'canvas.edge.readWrite': 'Lê e escreve',
  'canvas.edge.readOnly': 'Só lê',
  'canvas.edge.readOnlyHint': 'não escreve nem age',
  'canvas.edge.drawCable': 'Desenhar como cabo',
  'canvas.edge.drawRail': 'Desenhar como trilho',
  'canvas.edge.cableHint': 'pende e balança',
  'canvas.edge.railHint': 'reto, para canvas cheios',
  'canvas.edge.labelPlaceholder': 'ex.: revisa, pede testes',
  'canvas.edge.changeLabel': 'Mudar o rótulo',
  'canvas.edge.writeLabel': 'Escrever um rótulo',
  'canvas.edge.remove': 'Remover a ligação',

  // Trava de segurança
  'canvas.guard.admin': 'Administrador',
  'canvas.guard.registro': 'Registro do Windows',
  'canvas.guard.apagar': 'Apagar fora da pasta',
  'canvas.guard.aria': 'Pedidos de permissão',
  'canvas.guard.goToAgent': 'Ir até o agente',
  'canvas.guard.block': 'Bloquear',
  'canvas.guard.allow': 'Permitir desta vez',

  // Modo foco
  'canvas.focus.aria': '{title} em modo foco',
  'canvas.focus.viewChat': 'Ver como conversa',
  'canvas.focus.showOnCanvas': 'Mostrar no canvas',
  'canvas.focus.full': 'Ocupar a tela toda',
  'canvas.focus.panel': 'Mostrar ao lado do canvas',

  // Gerador de imagens
  'canvas.gen.comfyAt': 'ComfyUI em {url}',
  'canvas.gen.comfyManaged': ' · ligado pelo CodingParty',
  'canvas.gen.startingFrom': 'Ligando o ComfyUI de {path}',
  'canvas.gen.checkingComfy': 'Conferindo o ComfyUI…',
  'canvas.gen.starting': 'Ligando o ComfyUI…',
  'canvas.gen.off': 'ComfyUI desligado',
  'canvas.gen.checking': 'Conferindo…',
  'canvas.gen.openImage': 'Abrir a imagem',
  'canvas.gen.toCanvas': 'Pôr no canvas como arquivo',
  'canvas.gen.removeFromGallery': 'Tirar da galeria (o arquivo fica)',
  'canvas.gen.openImagesFolder': 'Abrir a pasta das imagens',
  'canvas.gen.startingLong': 'Ligando o ComfyUI… Pode levar até uns 2 minutos.',
  'canvas.gen.noAnswer': 'O ComfyUI não respondeu',
  'canvas.gen.notAutoStarted':
    'O ComfyUI está em {path}, mas não ligou sozinho (veja nas Configurações se “Ligar o ComfyUI sozinho” está marcado).',
  'canvas.gen.notFound':
    'Não achei o ComfyUI neste computador. Nas Configurações → Imagens, escolha a pasta do ComfyUI portátil (a que tem python_embeded) ou o endereço de um ComfyUI já aberto ({url}).',
  'canvas.gen.checkAgain': 'Depois clique em “ComfyUI desligado”, no topo deste nó, para conferir de novo.',
  'canvas.gen.install': 'Instalar a geração de imagens',
  'canvas.gen.emptyHint': 'Escreva o que a imagem deve mostrar e clique em Gerar. Agentes ligados a este nó também podem gerar.',
  'canvas.gen.generating': 'Gerando… {s}s',
  'canvas.gen.queued': 'Na fila…',
  'canvas.gen.moreQueued': ' · mais {n} na fila',
  'canvas.gen.requestedBy': ' · pedido de {name}',
  'canvas.gen.seeAll': 'Ver todas na pasta',
  'canvas.gen.promptPlaceholder': 'O que a imagem deve mostrar? Em inglês funciona melhor. Ctrl+Enter gera.',
  'canvas.gen.modelTitle': 'Modelo (checkpoint) do ComfyUI',
  'canvas.gen.defaultModel': 'Padrão ({name})',
  'canvas.gen.firstModel': 'Primeiro modelo do ComfyUI',
  'canvas.gen.sizeTitle': 'Tamanho da imagem',
  'canvas.gen.moreHint': 'Mais ajustes: o que evitar, passos, CFG e seed',
  'canvas.gen.more': 'Mais ajustes',
  'canvas.gen.negative': 'O que evitar',
  'canvas.gen.stepsHint': 'Mais passos: mais detalhe e mais tempo. 20 a 30 costuma bastar.',
  'canvas.gen.steps': 'Passos',
  'canvas.gen.cfgHint': 'O quanto a imagem segue o prompt. 5 a 8 costuma ficar bom.',
  'canvas.gen.seedHint': 'Vazio: cada imagem sai diferente. Com um número, dá para repetir a mesma imagem.',
  'canvas.gen.seed': 'Seed',
  'canvas.gen.seedPlaceholder': 'aleatória',
  'canvas.gen.generateAnother': 'Gerar mais uma',
  'canvas.gen.generate': 'Gerar'
} satisfies Record<string, string>
