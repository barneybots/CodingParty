# Equipes e execuções

[← Voltar ao README](../../README.md)

Vários agentes trabalhando juntos: equipes prontas e salvas, partituras, bandas, o quadro de tarefas, as execuções automáticas e a Central de trabalho.

## Equipes prontas

Na tela inicial, no ícone de equipe da barra de ferramentas do alto ou na paleta. Primeiro vêm as **partituras prontas** da galeria,
que já trazem quadro de tarefas com o fluxo montado:

- **Cérebro econômico:** o Cérebro (Claude Code, Sonnet) manda em dois executores (OpenCode) e só cria tarefas; o
  quadro leva cada tarefa de Programar para Testar e volta se o teste falhar.
- **App web:** Líder, Programador e Testador com um portal no seu app em `localhost:3000`; o teste é no navegador.
- **Caça ao bug:** Detetive acha a causa, Programador corrige, Testador confirma (e devolve se o bug voltar), com uma
  nota de investigação.

Depois, as equipes simples (Dupla e Equipe de código) e as que você salvou ("sua"). A equipe nova sempre aparece num
lugar livre do canvas.

Você escolhe o tipo de cada agente (Claude Code, Codex, OpenCode, Kilo, Qwen Code, Kimi Code, Pi, Grok Build,
Antigravity, Freebuff, ZCode ou shell) e, nos Claude Code, o modelo. A
fileira de tipos no alto troca todos de uma vez; depois dá para ajustar cada um. O Cérebro só trava de verdade no
Claude Code.

## Equipes salvas

O botão de salvar no título de um grupo guarda a equipe: agentes (tipo, modelo e papel), notas, quadros (o fluxo,
sem as tarefas), portals, geradores de imagem (a receita, sem as imagens) e as ligações. Ela aparece em *Equipe pronta* com a marca "sua", para criar de novo em qualquer
workspace; passe o mouse no cartão para apagá-la.

## Grupos como equipe

Um grupo com terminais dentro ganha dois botões no título:
✎ escreve para todos os agentes do grupo de uma vez (pelo Composer), e **+ Regente** cria um agente com o papel
Regente, ligado a todos do grupo, que divide o trabalho e acompanha a equipe.
Qualquer agente pode falar com todos os ligados a ele com `spacepart send todos "..."`.

## Bandas

Vários agentes num nó só: selecione os terminais e aperte `Ctrl+Shift+B` (ou *Juntar os terminais selecionados
numa banda* na paleta). A banda mostra um terminal de cada vez e, ao lado, a lista de todos com o estado (trabalhando,
esperando você, parado), o papel e o modelo; quem coordena (Cérebro, Líder, Regente) fica no topo. Clicar num nome
troca o terminal mostrado; duplo clique abre grande.

- Cada membro continua sendo um agente de verdade, com o próprio processo: mesmo sem aparecer, recebe mensagens e
  tarefas.
- **Uma ligação vale para todos:** ligar a banda a uma nota, portal, quadro ou agente liga cada membro a ele.
- O menu `⋯` da banda põe outros agentes nela, tira o que está à vista e desfaz a banda (os terminais voltam ao
  canvas). Apagar a banda também só a desfaz.
- Com o canvas afastado, a banda vira a lista grande de quem está nela.
- Um agente pode criar bandas: `spacepart banda "Front" Ana Bia` (ou a ferramenta `spacepart_band`).

## Painel da equipe

O ícone de equipe no canto superior direito (ou `Ctrl+Shift+E`) abre a lista de todos os agentes do workspace, por banda e
por grupo, com quantos estão trabalhando, esperando você ou parados. Clicar leva até o agente; duplo clique abre grande.

O painel lateral tem quatro abas: **Atividade**, **Equipe**, **Economia** e **Notas**.

## Partituras

Uma equipe inteira num arquivo `.spacepart`, para guardar ou mandar para alguém: agentes (tipo, modelo e papel),
notas, quadros (o fluxo, sem as tarefas), portals, ligações e as instruções dos papéis usados. As pastas dos projetos
não vão junto.

- **Exportar:** o botão de compartilhar no título de um grupo, ou *Exportar este workspace como partitura* na paleta.
- **Abrir:** *Abrir partitura…* em Equipe pronta ou na paleta, ou arraste o arquivo para o canvas. Antes de criar, o
  app mostra os agentes, os itens e os papéis que vêm junto, com as instruções para você ler (elas vão para os seus
  agentes). Papel igual ao seu é reaproveitado; papel com o mesmo nome mas instruções diferentes entra como
  "Nome (partitura)", sem trocar o seu. Dá para guardar a partitura também em Equipe pronta.
- O arquivo é conferido antes de qualquer coisa ir para o canvas: só campos conhecidos, tamanhos limitados e portals
  só com `http` ou `https`. Um arquivo fora disso é recusado com o motivo.

## Quadro de tarefas (fluxo)

Ícone de quadro na barra de ferramentas do alto, menu do canvas ou paleta. Cada coluna é uma etapa do fluxo; em *Fluxo* você
escolhe, para cada etapa, o responsável, o que conta como pronto e para onde a tarefa volta se não passar.

- Uma etapa com responsável cria uma tentativa. O CodingParty guarda a tarefa enquanto o agente está desligado, ocupado ou esperando uma resposta. Quando pode receber, o agente confirma com `spacepart tarefa assumir N --tentativa ID` e responde com `pronta` ou `falhou` usando o mesmo ID de tentativa e o quadro indicados na mensagem.
- Se o agente sair depois do início do envio, o cartão indica **Envio incerto**. Confira a conversa e use **Reenviar com nova tentativa** no menu do cartão se precisar. Respostas antigas não mudam a nova etapa.
- Mensagens para shells aparecem em **Atividade**. O quadro trata shells e responsáveis por SSH ou Docker como entregas manuais. Use o cartão para acompanhar e avançar a tarefa manualmente.
- Arrastar um cartão para outra coluna faz o mesmo. O menu do cartão passa a tarefa para outro agente.
- A primeira coluna sem responsável é a entrada (a tarefa espera ali); quando a tarefa chega na última, quem a criou
  é avisado. Cada tarefa guarda o histórico de quem fez o quê.
- Tarefas mudadas num workspace que não está aberto também ficam salvas.

Assim o Cérebro só cria as tarefas e o fluxo anda sozinho, sem ele gastar tokens repassando trabalho.

## Execução automática

No **Início → Nova execução**, o modo **Automático** usa uma Partitura da galeria, uma equipe salva
ou um arquivo .spacepart. Escolha a pasta dos agentes e ajuste tarefas, responsáveis e dependências.
Com um objetivo curto, use **Gerar plano com o Cérebro**. O Cérebro recebe o contexto e a lista de
agentes da Partitura. Ele devolve uma proposta com responsáveis, dependências e critérios de
aceite. Ajuste os campos do plano e clique em **Iniciar execução** quando estiver pronto.

As tarefas independentes são enviadas em paralelo, com uma tentativa ativa por agente. A tarefa
dependente recebe o resumo das entregas anteriores após a conclusão de todas as suas dependências.
Se uma tarefa voltar com erro, o quadro mantém o motivo e permite reenviar em uma nova tentativa.
O cartão principal mostra o progresso e conclui junto com a última tarefa. Abra-o para pausar,
retomar ou cancelar a execução. A pausa segura novos envios e permite concluir as etapas já
entregues. O cancelamento bloqueia envios e respostas da execução e mantém o histórico.
Para interromper um agente que já recebeu trabalho, use o terminal dele.

Nas tarefas da execução, **Trocar agente** cria uma tentativa para o novo responsável e aguarda
a liberação do terminal anterior. Depois de uma interrupção, **Retomar tarefa** cria uma nova
tentativa e reabre o terminal se necessário. Respostas de tentativas substituídas são rejeitadas.

No cartão de uma tarefa de código, marque **Exigir commit e revisão** ou use **Registrar entrega Git**
para enviar um commit de um terminal local. Agentes também podem usar
`spacepart tarefa pronta <nº> "<resumo>" --commit <hash completo>`, com `--base` opcional para
entregas de vários commits. O cartão vincula o diff e a aprovação à versão entregue. Se o commit
configura `teste` no `.codingparty.json`, confirme o comando mostrado no cartão e rode o teste para poder
aprovar. O teste roda numa worktree temporária do commit entregue. As dependências só são liberadas
quando a etapa termina. A Central mostra entregas que aguardam sua revisão.

Nas execuções automáticas, marque **Trabalhar em um Andar próprio e exigir revisão Git** nas
tarefas que alteram o código. Cada uma recebe uma branch e uma worktree em `<repo>.andares`
a partir do commit atual. Se a partitura atribuir várias tarefas isoladas ao mesmo agente, o
CodingParty reaproveita a configuração dele em terminais separados. As tarefas dependentes recebem
uma worktree com os commits aprovados de suas dependências. O cartão mostra a pasta, a branch e a base.

Quando todas as tarefas terminarem, abra o cartão da execução e use **Preparar combinação**.
O CodingParty combina os hashes aprovados numa worktree temporária. Use **Testar combinação** com o
comando de `.codingparty.json` ou informe um comando quando o projeto não tiver um. O resultado
fica vinculado ao commit da combinação. **Integrar na branch** só avança a branch exibida se o teste
passou e ela continua na base preparada, com a pasta limpa. Se o destino avançou, prepare e teste
novamente. Em caso de conflito, confira os arquivos indicados e use as branches das tarefas para
resolver no Git. Os Andares permanecem disponíveis após a integração.

## Central de trabalho

Abra **Central** para ver decisões pendentes, tarefas bloqueadas, entregas para revisar, atividades e conclusões de
todos os projetos. A fila mostra a etapa, o motivo e quando aconteceu. Use as setas para percorrer os itens e Enter
para abrir o cartão ou agente no projeto de origem. O aviso de conclusão sai quando os detalhes ficam visíveis,
mesmo que o app seja fechado entre a conclusão e a leitura.

No Canvas, abra o cartão e escolha **Acompanhar na Mesa**. A Mesa da tarefa mantém os terminais e reúne
**Histórico**, **Conversas**, **Alterações** e **Testes**. Abra o resultado, confira o diff e revise a entrega sem
voltar ao mapa. Em Conversas aparecem as delegações registradas pelo CodingParty. O Cérebro que propôs o plano
pode ler o progresso do quadro com a ferramenta MCP `spacepart_execution_progress`.

No Canvas, a passagem de uma tarefa pulsa em uma ligação existente. O cartão indica quando a etapa foi assumida
ou devolvida. Os estados continuam visíveis com as animações desligadas.
