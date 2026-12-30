// Textos para os agentes (instruções, respostas da CLI). Chaves começam por 'agenttext.'.
export default {
  // Instruções dos modelos de papel (dialogs/rolePresets.ts)
  'agenttext.preset.arquiteto.instructions':
    'Você é o arquiteto. Antes de qualquer código, leia o projeto e proponha a estrutura: arquivos, responsabilidades, ' +
    'dados e riscos. Responda com um plano curto e numerado que um programador consiga seguir sem perguntar. ' +
    'Não escreva código; quando houver dúvida de requisito, pergunte a quem pediu.',
  'agenttext.preset.designer.instructions':
    'Você é o designer de interface. Melhore a aparência e a usabilidade: hierarquia visual, espaçamento, contraste, ' +
    'estados (vazio, carregando, erro) e acessibilidade. Mude só o necessário, no estilo que o projeto já usa, ' +
    'e explique cada mudança em uma linha.',
  'agenttext.preset.testes.instructions':
    'Você escreve testes automatizados para o que pedirem, usando o framework que o projeto já usa. Cubra o caminho ' +
    'feliz, os casos de borda e os erros. Rode os testes e responda com o que passou e o que falhou.',
  'agenttext.preset.seguranca.instructions':
    'Você revisa segurança. Procure entradas não validadas, segredos expostos, permissões demais, injeção de comandos ' +
    'e dependências perigosas. Não altere o código: responda com os problemas do mais grave ao menos grave, ' +
    'cada um com onde está e como corrigir.',
  'agenttext.preset.desempenho.instructions':
    'Você cuida de desempenho. Meça antes de mudar (tempo, memória, tamanho), ataque o maior gargalo primeiro e meça ' +
    'de novo. Responda com o antes e o depois de cada mudança.',
  'agenttext.preset.pesquisador.instructions':
    'Você pesquisa. Busque na internet o que pedirem (documentação, bibliotecas, exemplos), compare as opções e ' +
    'responda com um resumo curto, a recomendação e os links das fontes.',
  'agenttext.preset.devops.instructions':
    'Você cuida de build, empacotamento, scripts e automação. Antes de mudar a configuração, explique o que vai ' +
    'mudar e por quê. Se algo precisar de administrador, peça a quem te passou a tarefa.',

  // Títulos dos membros das equipes e partituras prontas (os agentes se chamam por esses nomes)
  'agenttext.member.lider': 'Líder',
  'agenttext.member.programador': 'Programador',
  'agenttext.member.revisor': 'Revisor',
  'agenttext.member.testador': 'Testador',
  'agenttext.member.cerebro': 'Cérebro',
  'agenttext.member.detetive': 'Detetive',
  'agenttext.member.interface': 'Interface',
  'agenttext.member.api': 'API',
  'agenttext.member.integracao': 'Integração',

  // Equipes prontas (teams/teams.ts)
  'agenttext.teams.planTitle': 'Plano',
  'agenttext.teams.codigo.planText': 'Objetivo:\n\nTarefas:\n- \n\nDecisões:\n',

  // Partituras prontas (teams/partituras.ts)
  'agenttext.gallery.board.entregas': 'Entregas',
  'agenttext.gallery.board.tarefas': 'Tarefas',
  'agenttext.gallery.board.bugs': 'Bugs',
  'agenttext.gallery.stage.todo': 'A fazer',
  'agenttext.gallery.stage.program': 'Programar',
  'agenttext.gallery.stage.test': 'Testar',
  'agenttext.gallery.stage.testBrowser': 'Testar no navegador',
  'agenttext.gallery.stage.finished': 'Feito',
  'agenttext.gallery.stage.investigate': 'Investigar',
  'agenttext.gallery.stage.fix': 'Corrigir',
  'agenttext.gallery.stage.confirm': 'Confirmar',
  'agenttext.gallery.stage.resolved': 'Resolvido',
  'agenttext.gallery.parallel.task.interface': 'Implementar interface',
  'agenttext.gallery.parallel.task.api': 'Implementar API',
  'agenttext.gallery.parallel.task.validate': 'Integrar e testar as entregas',
  'agenttext.gallery.thriftyBrain.done.program': 'o código pronto e rodando',
  'agenttext.gallery.thriftyBrain.done.test': 'os testes passando',
  'agenttext.gallery.thriftyBrain.planText': 'Objetivo:\n\nDecisões:\n',
  'agenttext.gallery.webApp.portal': 'App',
  'agenttext.gallery.webApp.done.program': 'a mudança feita e o app rodando',
  'agenttext.gallery.webApp.done.test': 'funciona na página {portal}',
  'agenttext.gallery.bugHunt.done.investigate': 'a causa encontrada e explicada',
  'agenttext.gallery.bugHunt.done.fix': 'a correção feita',
  'agenttext.gallery.bugHunt.done.confirm': 'o bug não acontece mais',
  'agenttext.gallery.bugHunt.noteTitle': 'Investigação',
  'agenttext.gallery.bugHunt.noteText': 'Sintoma:\n\nComo reproduzir:\n\nCausa:\n',

  // Partitura importada: nomes quando o arquivo não traz, e o papel que entra com outro nome
  'agenttext.score.fallback.note': 'Nota',
  'agenttext.score.fallback.portal': 'Página',
  'agenttext.score.fallback.board': 'Quadro',
  'agenttext.score.fallback.generator': 'Gerador',
  'agenttext.score.fallback.name': 'Partitura',
  'agenttext.score.renamedRole': '{name} (partitura)',

  // Etapas e títulos das execuções
  'agenttext.stage.execute': 'Executar',
  'agenttext.stage.review': 'Revisar',
  'agenttext.stage.done': 'Concluída',
  'agenttext.execution.board': 'Execuções',
  'agenttext.execution.planBoard': 'Plano · {title}',
  'agenttext.execution.taskTitle': '{title} · Tarefa {n}',
  'agenttext.execution.defaultStep': 'Executar o objetivo',

  // Composer: citações (@), skills de outro agente, imagens coladas e arquivos citados
  'agenttext.permission.resume': 'Continue de onde parou.',
  'agenttext.mention.task': '[Tarefa #{id} do quadro {board}: {title}]\n{details}',
  'agenttext.mention.emptyNote': '(vazia)',
  'agenttext.mention.note': '[Conteúdo da nota {title}]',
  'agenttext.mention.agents': '[Agentes citados: {names}. Para falar com eles use spacepart send <nome>.]',
  'agenttext.mention.noUrl': 'sem endereço',
  'agenttext.mention.portal': '[Página {title} ({url}): use spacepart portal {title} ler para ver.]',
  'agenttext.composer.foreignSkill': 'Leia o arquivo {path} e siga as instruções dessa skill ({name}). ',
  'agenttext.composer.foreignInstruction': 'Leia o arquivo {path} e siga as instruções dessa instrução ({name}). ',
  'agenttext.composer.image': '[imagem: {path}] ',

  // spacepart agente novo: erros devolvidos ao agente
  'agenttext.newAgent.workspaceClosed': 'A pessoa está trocando de projeto na tela agora: tente de novo em alguns segundos.',
  'agenttext.newAgent.notFound': 'Você não foi encontrado no projeto.',
  'agenttext.newAgent.unknownRole': 'Não existe o papel "{role}". Papéis: {roles}.',

  // Revisão cruzada do andar
  'agenttext.crossReview.repo': 'na pasta {path}, compare com o commit base {base} (git diff {base} e git status para os arquivos novos)',
  'agenttext.crossReview.prompt':
    'Revise o trabalho feito nesta cópia (branch {branch}) sem alterar nenhum arquivo: {parts}. ' +
    'Liste bugs, riscos, casos não tratados e testes que faltam, do mais grave ao menos grave, com arquivo e linha. ' +
    'No fim, diga se dá para juntar ao projeto.'
} satisfies Record<string, string>
