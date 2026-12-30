// Textos em português (a referência). Chaves começam por 'panels.' (ou 'common.' nos comuns).
export default {
  // Store: nomes padrão de nós novos e etapas de um quadro novo
  'panels.untitled': 'Sem nome',
  'panels.defaultBoard': 'Quadro',
  'panels.defaultGenerator': 'Gerador',
  'panels.defaultNote': 'Nota',
  'panels.defaultPortal': 'Página',
  'panels.defaultBand': 'Banda',
  'panels.reviewTitle': 'Revisão {agent}',
  'panels.newWorkspace': 'Novo projeto',
  'panels.you': 'Você',
  'panels.stageDoing': 'Fazendo',
  'panels.stageReview': 'Revisão',
  'panels.stageDone': 'Pronto',
  'panels.routineActivity': 'Rotina {name}: {text}',
  'panels.newAgentActivity': 'Novo agente: {prompt}',
  'panels.windowTitleWaiting': '({n}) CodingParty · esperando você',
  'panels.executionUnavailable': 'O projeto da execução não está disponível.',

  // Números de tokens
  'panels.tokensMillion': '{n} mi',
  'panels.tokensThousand': '{n} mil',

  // Uso dos agentes
  'panels.resetsMin': 'renova em {n} min',
  'panels.resetsHours': 'renova em {n} h',
  'panels.resetsDays': 'renova em {n} dias',
  'panels.limitAlert': '{agent}: {limit} em {n}%',
  'panels.opencodeNoLimit': 'O OpenCode não informa limite: aqui só os tokens que ele gastou.',
  'panels.usagePrivacy': 'Lido só deste computador. Tokens sem contar a leitura de cache.',
  'panels.summingTokens': 'Somando os tokens…',
  'panels.today': 'Hoje',

  // Economia
  'panels.coordinator': 'coordenador',
  'panels.alertHandsOn': '{title} ({role}) editou arquivos ou rodou comandos {n} vezes nos últimos 15 minutos. Para economizar, passe esse trabalho a um executor, ou use o papel Cérebro, que trava isso.',
  'panels.alertNearLimit': '{title} já usa {n}% do contexto. Perto do limite, o agente resume a conversa e esquece detalhes: vale registrar o andamento numa nota e reiniciar (↻).',
  'panels.alertOpus': '{title} coordena com o Opus, o modelo que mais gasta. Para coordenar, o Sonnet costuma bastar.',
  'panels.handsOn.one': '{n} edição ou comando nos últimos 15 min',
  'panels.handsOn.other': '{n} edições ou comandos nos últimos 15 min',

  // Atividade
  'panels.kindMessage': 'mensagem',
  'panels.kindNote': 'nota',
  'panels.kindTask': 'tarefa',
  'panels.kindImage': 'imagem',

  // Segundo cérebro
  'panels.emptyNote': '(vazia)',
  'panels.brainNoNotes': 'Nenhuma nota encontrada na pasta.',
  'panels.recent': 'Recentes',
  'panels.brainNothingToday': 'Nada registrado hoje ainda.',

  // Cópias de segurança
  'panels.backupsTitle': 'Cópias de segurança',
  'panels.backupsSubtitle': 'O CodingParty guarda uma cópia de {name} por dia, na primeira mudança do dia, e mantém as 7 últimas.',
  'panels.backupsEmpty': 'Ainda não há cópias deste projeto. A primeira é feita na primeira mudança de amanhã.',
  'panels.beforeRestoreLabel': 'o estado de antes da última volta',
  'panels.copyFrom': 'a cópia de {when}',
  'panels.restoreConfirmTitle': 'Voltar "{name}" para {label}?',
  'panels.restoreConfirmMessage': 'Terminais que não estão na cópia serão encerrados.',
  'panels.restoreConfirm': 'Voltar para a cópia',
  'panels.beforeRestore': 'Antes da última volta',
  'panels.items.one': '{n} item',
  'panels.items.other': '{n} itens',
  'panels.restoreThis': 'Voltar para esta',
  'panels.openFolder': 'Abrir a pasta',

  // Geração de imagens
  'panels.imageSetupTitle': 'Geração de imagens',
  'panels.imageSetupIntro': 'O CodingParty gera imagens com o ComfyUI, que roda no seu computador (na placa de vídeo, se houver uma compatível). Escolha os modelos: cada um tem um estilo, e os agentes escolhem o certo para cada pedido.',
  'panels.installed': 'instalado',
  'panels.includesComfy': 'Inclui o ComfyUI ({size} para baixar). ',
  'panels.comfyInstalledAt': 'ComfyUI já instalado em {path}. ',
  'panels.downloadTotal': 'Total: {download} para baixar, uns {disk} no disco. Os arquivos vêm das páginas oficiais (GitHub do ComfyUI e Hugging Face dos autores).',
  'panels.nothingToDownload': 'Nada novo para baixar.',
  'panels.stepOf': 'Passo {step} de {steps} · ',
  'panels.notNow': 'Agora não',
  'panels.tryAgain': 'Tentar de novo',
  'panels.install': 'Instalar',

  // Janela de instalação
  'panels.agentTools': 'Ferramentas dos agentes',
  'panels.setupRunning': 'Rodando… pode levar alguns minutos.',
  'panels.setupDone': 'Pronto. Agentes que já estavam abertos continuam na versão antiga até reiniciar (↻).',
  'panels.setupFailed': 'Não deu certo (código {code}). Veja a saída acima; se um agente desse tipo estava aberto, feche-o e tente de novo.',
  'panels.setupStarting': 'Começando…'
} satisfies Record<string, string>
