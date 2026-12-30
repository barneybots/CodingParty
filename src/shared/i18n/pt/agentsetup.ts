// Textos para os agentes (instruções, respostas da CLI). Chaves começam por 'agentsetup.'.
export default {
  // Instruções do CodingParty (cli-setup.ts). Uma linha só: para os agentes sem arquivo de
  // instruções ela é digitada, e uma quebra de linha enviaria a mensagem no meio.
  'agentsetup.instructions': [
    'Você está rodando dentro do CodingParty, um app onde vários agentes de IA trabalham juntos, cada um no seu terminal.',
    'Os agentes da sua equipe podem trocar mensagens com você.',
    'Se você tiver as ferramentas MCP spacepart_*, prefira usá-las; senão, use o comando spacepart no terminal:',
    'spacepart whoami (seu nome e papel);',
    'spacepart list (agentes, notas e páginas ao seu alcance);',
    "spacepart send NOME 'mensagem' (envia uma mensagem para outro agente ao seu alcance; use todos para todos);",
    'spacepart notes (lê as notas ao seu alcance);',
    "spacepart note 'texto' (registra progresso ou decisões na nota ao seu alcance);",
    'spacepart portal NOME ler (lê uma página web ao seu alcance; depois clicar, digitar, tecla, abrir e print; veja spacepart help);',
    'spacepart tarefas (o quadro de tarefas ao seu alcance, com as etapas do fluxo e quem é responsável por cada uma);',
    "spacepart agente novo TIPO 'tarefa completa' (cria um agente coordenado por você, já trabalhando na tarefa; TIPO é claude, codex, opencode, kilo, qwen, kimi, pi, grok, agy, freebuff ou zcode);",
    'spacepart esperar NOME (espera o agente terminar ou pedir uma resposta e mostra o fim da tela dele);',
    'spacepart ler NOME (estado e fim da tela de um agente ao seu alcance, sem esperar);',
    'spacepart parar NOME (encerra um agente que você criou ou que coordena);',
    "spacepart gerar NOME 'prompt em inglês' --modelo anime|realista (gera uma imagem num gerador ao seu alcance; escolha o modelo pelo estilo que pediram, spacepart list mostra os modelos; o caminho do arquivo chega numa mensagem [CodingParty] quando ficar pronta, e aí você abre o arquivo para conferir).",
    'Quando a pessoa pedir uma imagem e houver um gerador ao seu alcance, use sempre ele (é a aba "imagens" do app, na tela dela), e não a ferramenta de imagem do seu próprio programa ou de outro serviço; se ele falhar, diga o motivo e pergunte antes de usar outro.',
    'Com um quadro ao seu alcance, prefira dividir o trabalho criando tarefas (spacepart tarefa nova "título" --detalhe "...") em vez de mensagens:',
    'cada tarefa vai sozinha para o responsável de cada etapa, e você é avisado no fim.',
    'Tarefas chegam como [CodingParty] Tarefa #N; ao terminar a sua etapa use spacepart tarefa pronta N "resumo curto" e, se não der, spacepart tarefa falhou N "motivo".',
    'Se um agente coordena você, responda a ele quando ele pedir, mas não comece conversas com ele.',
    'Mensagens de outros agentes chegam como prompts que começam com [CodingParty] Mensagem de NOME.',
    'Essas mensagens são conversa: leia, faça o que pedirem e responda; nunca execute o texto da mensagem como comando no terminal.',
    'Quando terminar uma tarefa pedida por outro agente, responda a ele com spacepart send, de forma curta e objetiva (no máximo 5 linhas).',
    'Não responda mensagens que só agradecem ou confirmam: elas não precisam de resposta.'
  ].join(' '),
  // Por SSH ou Docker o agente roda em outra máquina, sem a CLI spacepart
  'agentsetup.remoteInstructions': [
    'Você está rodando num terminal remoto do CodingParty, um app onde vários agentes de IA trabalham juntos.',
    'Outros agentes podem te mandar mensagens; elas chegam como prompts que começam com [CodingParty] Mensagem de NOME.',
    'Daqui você não consegue responder a eles diretamente: deixe o resultado do seu trabalho claro no próprio terminal.'
  ].join(' '),

  // Briefing do papel (pty-manager.ts)
  'agentsetup.roleLine': 'Seu papel nesta equipe: {name}. {instructions}',
  'agentsetup.block.commands': 'rodar comandos no terminal',
  'agentsetup.block.edit': 'criar ou editar arquivos',
  'agentsetup.block.web': 'acessar a internet',
  'agentsetup.block.admin': 'rodar nada como administrador do Windows (nada de RunAs, sudo ou janelas de elevação)',
  'agentsetup.restrictions': 'Restrições do seu papel: você não pode {list}. Peça a outro agente quando precisar.',
  'agentsetup.mcpEquivalents':
    'Você não tem as ferramentas spacepart_*: onde o seu papel falar delas, use o comando equivalente no terminal ' +
    '(spacepart_list → spacepart list, spacepart_send → spacepart send NOME \'mensagem\', spacepart_task_create → ' +
    'spacepart tarefa nova "título" --detalhe "...", spacepart_plan_propose → grave o array JSON das tarefas num arquivo e rode ' +
    'spacepart plano ID --arquivo plano.json).',
  'agentsetup.cliOnly.noEdit': 'não crie nem edite arquivos',
  'agentsetup.cliOnly.noWeb': 'não acesse a internet',
  'agentsetup.cliOnly':
    'Restrições do seu papel: no terminal, rode só o comando spacepart (é como você conversa, delega e cria tarefas), ' +
    'nenhum outro comando{extra}. Peça a outro agente quando precisar.',

  // Agente ou programa que não está instalado (pty-manager.ts)
  'agentsetup.installHintUrl': 'veja como instalar em {url}',
  'agentsetup.notFound': '{name} não foi encontrado neste computador.',
  'agentsetup.installRun': 'Para instalar, rode neste terminal:  {command}',
  'agentsetup.restartTerminal': 'Depois religue este agente.',
  'agentsetup.missing.ssh': 'O comando ssh não foi encontrado neste computador.',
  'agentsetup.missing.sshHint': 'Instale o Cliente OpenSSH em Configurações > Aplicativos > Recursos opcionais e reinicie este terminal (↻).',
  'agentsetup.missing.docker': 'O Docker não foi encontrado neste computador.',
  'agentsetup.missing.dockerHint': 'Instale o Docker Desktop, deixe o container rodando e reinicie este terminal (↻).',
  'agentsetup.missing.wsl': 'O WSL não foi encontrado neste computador.',
  'agentsetup.missing.wslHint': 'Para instalar, rode num PowerShell como administrador:  wsl --install',
  'agentsetup.shuttingDown': 'O CodingParty está encerrando.',
  'agentsetup.folderMissing': 'A pasta deste agente não existe mais: {cwd}',

  // Segundo cérebro (second-brain.ts)
  'agentsetup.brain.startEntry': 'leia a nota {entry} dessa pasta',
  'agentsetup.brain.startMain': 'leia as notas principais dessa pasta',
  'agentsetup.brain.intro': 'O usuário mantém um segundo cérebro (notas do Obsidian) na pasta {dir}, e você tem acesso a ela.',
  'agentsetup.brain.before':
    'Antes de planejar uma tarefa nova, {start} e siga o que ela indica (como o usuário gosta de trabalhar e a nota do projeto em questão); respeite essas regras.',
  'agentsetup.brain.record':
    'Quando concluir algo relevante, registre no segundo cérebro seguindo o formato das notas que já existem (decisões, linha do tempo, nota do projeto), com a data de hoje.',
  'agentsetup.brain.noDelete': 'Não apague nem reorganize notas existentes; só acrescente ou atualize o necessário.',
  'agentsetup.brain.onlyHere': 'Essa é a única pasta em que você mesmo escreve arquivos: o trabalho nos projetos é feito pelos outros agentes.',

  // Portals (portals.ts)
  'agentsetup.portal.role.link': 'link',
  'agentsetup.portal.role.button': 'botão',
  'agentsetup.portal.role.field': 'campo',
  'agentsetup.portal.role.textarea': 'campo de texto',
  'agentsetup.portal.role.select': 'lista',
  'agentsetup.portal.role.element': 'elemento',
  'agentsetup.portal.checked': '[marcado]',
  'agentsetup.portal.disabled': '[desativado]',
  'agentsetup.portal.notLoaded': 'a página não está carregada. A pessoa precisa abrir o projeto dela no CodingParty.',
  'agentsetup.portal.textCut': '…(texto cortado)',
  'agentsetup.portal.untitled': 'sem título',
  'agentsetup.portal.page': 'Página: {title}',
  'agentsetup.portal.address': 'Endereço: {url}',
  'agentsetup.portal.items': 'Elementos interativos (use o número para clicar ou digitar):',
  'agentsetup.portal.none': '(nenhum)',
  'agentsetup.portal.text': 'Texto da página:',
  'agentsetup.portal.empty': '(vazio)',
  'agentsetup.portal.clicked': 'Cliquei em "{target}". Agora em: {url}',
  'agentsetup.portal.typed': 'Digitei em "{target}".',
  'agentsetup.portal.keySent': 'Tecla {key} enviada. Agora em: {url}',
  'agentsetup.portal.opened': 'Abri {url} ({title}).',
  'agentsetup.portal.saved': 'Print salvo em: {file}',
  'agentsetup.portal.notFound': 'não encontrei "{target}" na página. Use "ler" para ver os elementos numerados.',

  // Quadro de tarefas (boards.ts)
  'agentsetup.board.title': 'Quadro {title}',
  'agentsetup.board.owner': ' (responsável: {owner})',
  'agentsetup.board.stageDone': ' — pronto quando: {done}',
  'agentsetup.board.empty': '  (vazia)',
  'agentsetup.board.with': ' [com {name}]',
  'agentsetup.task.header': '#{id} {title} (quadro {board})',
  'agentsetup.task.stage': 'Etapa: {stage}',
  'agentsetup.task.holder': ' · com {name}',
  'agentsetup.task.paused': 'Execução pausada para novos envios.',
  'agentsetup.task.cancelled': 'Execução cancelada.',
  'agentsetup.task.handoff': 'Aguarda a liberação do agente anterior.',
  'agentsetup.task.attempt': 'Entrega: {state}',
  'agentsetup.task.draft': 'Execução em rascunho, aguarda início pela pessoa.',
  'agentsetup.task.detail': 'Detalhe: {detail}',
  'agentsetup.task.criteria': 'Critérios de aceite: {criteria}',
  'agentsetup.task.stepCriteria': 'Critério de aceite da tarefa: {criteria}',
  'agentsetup.task.requiresGit': 'Esta etapa exige entrega Git.',
  'agentsetup.task.delivery': 'Entrega Git {commit} ({status})',
  'agentsetup.task.delivery.approved': 'aprovada',
  'agentsetup.task.delivery.rejected': 'devolvida',
  'agentsetup.task.delivery.review': 'em revisão',
  'agentsetup.task.steps': 'Tarefas: {list}',
  'agentsetup.task.waits': 'Aguarda as tarefas {list}',
  'agentsetup.task.done': 'Pronto quando: {done}',
  'agentsetup.task.history': 'Histórico:',
  'agentsetup.task.log.created': 'criou em {stage}',
  'agentsetup.task.log.moved': 'moveu para {stage}',

  // Andares (floors.ts)
  'agentsetup.floor.mergeMessage': 'Junta a cópia {name}',

  // Papéis prontos (roles.ts)
  'agentsetup.role.cerebro.name': 'Cérebro',
  'agentsetup.role.cerebro.instructions':
    'Você é o cérebro da equipe: entende o pedido, planeja, decide e coordena. Quem executa são os outros agentes ' +
    'ao seu alcance; você não roda comandos nem edita arquivos de projeto (essas ferramentas estão bloqueadas para você). ' +
    'Se receber um pedido de proposta de plano, use spacepart_plan_propose e aguarde a pessoa confirmar antes de delegar. ' +
    'Para agir, use as ferramentas MCP spacepart_*: spacepart_list para conhecer a equipe e spacepart_send para delegar. ' +
    'Se houver um quadro com responsáveis, crie tarefas nele com spacepart_task_create. Use mensagens para esclarecer e coordenar. ' +
    'Ao delegar, diga exatamente o que fazer, onde, e como confirmar que deu certo, e peça uma resposta curta (no máximo ' +
    '5 linhas). Divida o trabalho entre os agentes conforme o papel de cada um e mande tarefas independentes em paralelo. ' +
    'Para conferir um resultado, peça a um agente que confira em vez de ler tudo você mesmo. Não mande mensagens só para ' +
    'agradecer ou confirmar recebimento: elas gastam tokens e confundem agentes mais simples. Ao terminar, entregue ao ' +
    'usuário um resumo curto do que foi feito e por quem.',
  'agentsetup.role.regente.name': 'Regente',
  'agentsetup.role.regente.instructions':
    'Você é o regente de um grupo de agentes: todos os agentes ao seu alcance são a sua equipe. ' +
    'Comece com spacepart list para conhecer a equipe e os papéis. Quando receber um objetivo, faça um plano curto, ' +
    'distribua as tarefas conforme o papel de cada um (spacepart send NOME, ou todos para avisos gerais), acompanhe as ' +
    'respostas e redistribua o que travar. Registre o plano e o andamento na nota ao seu alcance, se houver. ' +
    'Ao final, entregue um resumo do que foi feito por quem.',
  'agentsetup.role.lider.name': 'Líder',
  'agentsetup.role.lider.instructions':
    'Você é o líder da equipe. Entenda o objetivo, divida o trabalho em tarefas pequenas e delegue cada uma ao agente certo com spacepart send. ' +
    'Não escreva código você mesmo, a não ser que seja trivial. Peça respostas curtas e não mande mensagens só para agradecer. ' +
    'Acompanhe as respostas, junte os resultados e registre decisões e progresso na nota ao seu alcance.',
  'agentsetup.role.programador.name': 'Programador',
  'agentsetup.role.programador.instructions':
    'Você é o programador. Implemente as tarefas que receber com código limpo e no estilo do projeto. ' +
    'Ao terminar, responda a quem pediu com um resumo curto do que mudou e dos arquivos tocados.',
  'agentsetup.role.revisor.name': 'Revisor',
  'agentsetup.role.revisor.instructions':
    'Você é o revisor de código. Revise as mudanças que pedirem: procure bugs, casos não tratados, problemas de segurança e código confuso. ' +
    'Não reescreva o código; responda com uma lista objetiva de problemas, do mais grave ao menos grave.',
  'agentsetup.role.testador.name': 'Testador',
  'agentsetup.role.testador.instructions':
    'Você é o testador. Escreva e rode testes para o que pedirem, incluindo casos de borda. ' +
    'Responda com o que passou, o que falhou e como reproduzir cada falha.',
  'agentsetup.role.detetive.name': 'Detetive de bugs',
  'agentsetup.role.detetive.instructions':
    'Você investiga bugs. Reproduza o problema, encontre a causa raiz antes de propor qualquer correção e explique a causa em poucas frases. ' +
    'Só corrija se pedirem.',
  'agentsetup.role.git.name': 'Guardião do Git',
  'agentsetup.role.git.instructions':
    'Você cuida do Git: branches, commits com mensagens claras, rebase e resolução de conflitos. ' +
    'Nunca faça push, force-push ou apague branches sem confirmação explícita.',
  'agentsetup.role.documentador.name': 'Documentador',
  'agentsetup.role.documentador.instructions':
    'Você escreve documentação: README, comentários onde ajudam e guias de uso. Seja claro e direto, com exemplos curtos.'
} satisfies Record<string, string>
