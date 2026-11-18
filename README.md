# CodingParty

<img src="build/icon.png" width="96" alt="Ícone do CodingParty: um computador sorridente de chapéu de festa, em tons de grafite">

Sua equipe de agentes de IA, toda junta num canvas. Cada agente (Claude Code, Codex, OpenCode, Kilo, Qwen Code, Kimi Code,
Pi, Grok Build, Antigravity, Freebuff, ZCode ou um shell) roda no seu terminal, num canvas infinito. Ligue os terminais e
eles conversam entre si, dividem tarefas e entregam o trabalho para você revisar.

## O que tem de diferente

- **Equipes de verdade:** escolha uma equipe pronta ou peça um plano ao Cérebro. As tarefas têm responsável, dependências
  e critérios de aceite; as independentes rodam em paralelo e as dependentes recebem o resumo das anteriores.
- **Entregas que você confere:** cada entrega de código fica ligada ao commit, com o diff, o teste do projeto rodado numa
  cópia limpa e a sua aprovação. No fim, o app combina os commits aprovados, testa a combinação e integra na branch.
- **Andares:** cada tarefa pode trabalhar numa git worktree própria, sem um agente pisar no código do outro.
- **Central de trabalho:** o que espera você, o que travou e o que terminou, de todos os projetos, numa fila só.
- **Estado exato dos agentes:** trabalhando, esperando você ou terminou, com aviso no Windows, som e a barra de tarefas piscando.
- **Celular:** acompanhe a Central e responda os agentes pelo celular, na sua rede.

## Instalar

1. Baixe o `CodingParty-Setup-<versão>.exe` na [página de versões](https://github.com/barneybots/SpacePart-releases/releases/latest).
   Funciona no Windows 10 e 11 (64 bits). Também há uma versão portátil (`CodingParty-Portable-<versão>.exe`), que não instala nada.
2. **Aviso do Windows:** o instalador ainda não tem assinatura digital, então o Windows pode mostrar "O Windows protegeu o
   computador". Clique em **Mais informações** e depois em **Executar assim mesmo**.
3. Siga o instalador. O app abre sozinho no fim e, nas próximas versões, avisa e se atualiza com um clique.

## Primeiros passos

1. Na primeira abertura, **Primeiros passos** mostra quais agentes estão instalados. Instale pelo menos um (o botão
   **Instalar** cuida disso) e entre com a sua conta nele; cada agente usa a conta da empresa dele.
2. Crie um workspace no **+** da barra lateral e escolha a pasta do seu projeto ao criar o primeiro agente.
3. Clique em **Agente** (ou `Ctrl+Shift+T`), escolha o tipo e escreva a tarefa. Para vários de uma vez, use **Equipe pronta**.
4. Ligue dois terminais arrastando de um para o outro: eles passam a trocar mensagens.
5. Aperte **F1** a qualquer momento para ver todos os atalhos.

## Privacidade

O CodingParty não coleta nada: não tem conta, telemetria nem análise de uso. Workspaces, notas, logs e relatórios de queda
ficam no seu computador (`%APPDATA%CodingParty`). O app só usa a internet para procurar versões novas dele e dos agentes,
e para o que você pedir: sites nos portais, instalar um agente ou baixar o gerador de imagens. Cada agente (Claude Code,
Codex…) segue as regras de privacidade da empresa dele. O acesso pelo celular vem desligado e só funciona na rede local.

---

## Para desenvolver

Antes se chamava SpacePart: o comando `spacepart` dos agentes, os arquivos `.spacepart` e a pasta de dados continuam com o
nome antigo (o comando `codingparty` também funciona). Os agentes trocam mensagens pela CLI `spacepart` ou por ferramentas MCP.

### Rodar

```bash
npm install
npm run dev
```

### Comandos de desenvolvimento

| Comando | O que faz |
|---|---|
| `npm run dev` | Abre o app com recarregamento automático |
| `npm run typecheck` | Checa os tipos (main, preload e renderer) |
| `npm run icon` | Gera `build/icon.png` e `build/icon.ico` |
| `npm run dist` | Gera o instalador e a versão portátil em `dist/` |
| `npm run verificar` | Verificação de ponta a ponta (quase 80 itens) no app de desenvolvimento |
| `node tests/e2e/prints.mjs` | Prints do visual (temas, cartões, configurações) num perfil separado, só com shells |

#### Verificação automática

`npm run verificar` abre o app num perfil separado (sem tocar nos seus workspaces), usa os recursos como uma pessoa
faria e confere o resultado: AgentBus e CLI, portals, MCP, Composer, paleta, atividade, copiar/colar, fonte, grupos,
avisos, andares em git worktree, os agentes abrindo, canvas afastado com etiquetas, Modo Mesa, equipes, regente, desenhos, gerador de imagens
(com um ComfyUI de mentira: receita, imagem salva, `spacepart gerar` e o aviso de ComfyUI fora do ar), terminais remotos
(com ssh/docker/wsl de mentira), mouse com zoom, temas e cor de destaque (inclusive a passagem do tema antigo para o
novo), botões da janela, encaixe ao arrastar com e sem `Ctrl`, tela de carregamento e log sem erros. Nenhuma mensagem vai para
agentes de IA, então não gasta limite de nenhuma conta. `node tests/e2e/novidades.mjs` (depois de `npm run build`) confere só as novidades: tela inicial sem ligar nada,
mensagem esperando o rascunho, estado exato, `spacepart agente novo/ler/esperar/parar` e as ferramentas MCP, bypass,
novos agentes, aviso de OneDrive, skills no Composer, Primeiros passos, aviso de limite, andares (`.env`, teste
aprovado, o que mudou, conflito, Revisar), corrida, descarregar e celular. Usa um "pi" e um "kilo" de mentira, então
também não chama nenhum agente de IA. Para testar o app empacotado:

```bash
node tests/e2e/verificar.mjs --exe dist/win-unpacked/CodingParty.exe
```

## Distribuir e atualizar

O CodingParty é feito por **Barney'Dev** ([lowrender.xyz](https://lowrender.xyz)): o crédito aparece na tela de
carregamento, no instalador e em *Configurações → Sobre*.

- **Instalador** (`npm run dist`): `dist/CodingParty-Setup-<versão>.exe`. Uma página dele deixa escolher os modelos de
  imagem (anime, realista ou os dois); a escolha vai para o registro (`HKCU\Software\CodingParty`) e, no primeiro
  início, o app baixa o ComfyUI (a versão para a placa de vídeo: NVIDIA, AMD, Intel Arc ou, sem nenhuma, o processador)
  e os modelos para `%LOCALAPPDATA%\CodingParty`, com o andamento numa janela. Dá para instalar depois em
  *Configurações → Imagens*. Os arquivos vêm das páginas oficiais (GitHub do ComfyUI, Hugging Face dos autores).
- **Atualizações:** antes de abrir a janela, o app instalado confere o `latest.yml` do repositório público
  [barneybots/SpacePart-releases](https://github.com/barneybots/SpacePart-releases) (só os instaladores; o código
  continua privado). Com versão nova, mostra o que mudou e oferece **Atualizar agora** (baixa só a diferença, com o
  andamento na tela de carregamento, instala sem perguntar nada e reabre) ou **Depois**. Sem internet, abre normal.
  *Configurações → Sobre* procura de novo. A versão portátil não se atualiza sozinha: só avisa e leva à página.
- **Publicar uma versão:** suba a versão no `package.json`, escreva o que mudou em `novidades/v<versão>.md` (aparece
  na pergunta de atualização), faça commit e crie a tag igual (`git tag v0.2.0` e `git push --tags`). O workflow *Publicar versão* (`.github/workflows/publicar.yml`) monta no Windows e sobe para o
  repositório de versões; ele precisa do segredo `RELEASES_TOKEN` (token com escrita em *Contents* no
  SpacePart-releases). A versão sobe como rascunho e só é publicada no fim, com todos os arquivos. Para publicar do
  seu PC: `GH_TOKEN=<token> npm run publicar` e depois
  `gh release edit v<versão> --repo barneybots/SpacePart-releases --draft=false --latest`.
- **Testar sem publicar:** `SPACEPART_UPDATE_URL=<pasta com um latest.yml>` faz o app conferir ali (vale também no
  `npm run dev`), e `SPACEPART_UPDATE_ANSWER=depois|agora` responde a pergunta sozinho.
- **Primeiros passos:** na primeira vez, uma janela mostra quais agentes estão instalados (Claude Code, OpenCode,
  Codex, Freebuff, ZCode) e o que eles precisam (Node.js para os de npm, Git para o Claude Code), com **Instalar**: abre um
  terminal no canvas com o comando de instalação, para a pessoa acompanhar e responder. A Z.ai ainda não publica
  instalador da versão de terminal do ZCode, então a linha dele instala o `zcode-app-cli` (da comunidade, não oficial),
  que cria o mesmo comando `zcode`; trocar pelo oficial quando sair. As pastas onde esses instaladores
  põem os comandos (`~\.local\bin`, `%APPDATA%\npm`, `Program Files\nodejs` e `Git\cmd`) estão sempre no PATH dos
  terminais, então o que for instalado com o app aberto já funciona. Reabre pela paleta ou em *Configurações → Sobre*.
- **Versão nova dos agentes:** para os instalados pelo npm (OpenCode, Codex, Freebuff, ZCode), o app compara a versão
  da pasta global do npm com a publicada (`npm view`, guardado por 6 horas). Com versão nova, a tela inicial mostra
  "x.y.z disponível" e **Atualizar N agentes**, e os Primeiros passos ganham **Atualizar** (roda
  `npm.cmd install -g <pacote>@latest` na janela de instalação; feche antes os agentes daquele tipo, porque o Windows trava o
  executável em uso). O Claude Code fica de fora: ele já se atualiza sozinho.
- **Mais agentes:** Kilo e Qwen Code instalam pelo npm; Kimi Code, Pi, Grok Build e Antigravity pelo instalador
  oficial de cada um (`irm <site>/install.ps1 | iex`, como o do Claude Code). Eles abrem, recebem as instruções e
  mensagens como os outros (digitadas na primeira mensagem) e ainda não retomam a conversa ao reabrir o app.
- **Janela de instalação:** *Instalar* e *Atualizar* rodam numa janela própria, fora do canvas (não abrem terminal
  nem precisam de workspace aberto), com a saída do instalador. O comando roda no PowerShell com a política de
  execução liberada só para ele, e o npm pelo `npm.cmd` (o atalho `npm.ps1` é bloqueado pela política padrão do
  Windows); o winget vai com os termos aceitos, para não parar esperando resposta.
- **Pasta na nuvem:** ao escolher a pasta de um agente, de uma equipe ou de uma partitura dentro do OneDrive, Dropbox,
  Google Drive ou iCloud (a Área de Trabalho e os Documentos costumam estar no OneDrive), aparece um aviso: a
  sincronização trava arquivos que os agentes escrevem e cria cópias em conflito.
- **Reportar problema** (*Configurações → Sobre* ou a paleta): gera um relatório na Área de Trabalho (versão, Windows,
  placa de vídeo, o que está instalado e o fim dos logs) e abre a pasta com ele; nada sai do computador sozinho.
- **Licenças de terceiros:** `npm run licencas` gera `resources/LICENCAS-TERCEIROS.txt` (também roda no `dist` e no
  `publicar`), que vai no instalador e abre em *Configurações → Sobre*. As bibliotecas são todas de licença permissiva;
  o ComfyUI (GPL-3.0) e os modelos são baixados à parte, das páginas oficiais, com crédito aos autores.
- **Segurança da janela:** a interface não navega para fora do app (um link solto na janela não troca a página), e o
  processo principal só aceita pedidos da própria interface; pedidos de outra origem são recusados e vão para o log.
- **Assinatura digital:** sem um certificado de assinatura de código, o Windows mostra o aviso do SmartScreen na
  primeira instalação ("Mais informações → Executar assim mesmo").

## Usando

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

Para conferir a Regência, o pedido direto, os rascunhos e o plano paralelo com agentes simulados,
execute o build e depois rode o teste no Windows:

```bash
npm run build
node tests/e2e/regencia.mjs
```

O teste de isolamento e integração usa um repositório temporário real. Rode
`node --test tests/execution-git.test.mjs`. A fila global e as permissões de celular têm regressões em
`node --test tests/work-center.test.mjs`.

Ao abrir, uma tela de carregamento aparece na hora e dá lugar à janela principal quando o workspace termina
de carregar.

Abrindo na tela inicial (o padrão), nenhum workspace carrega e nenhum agente liga: o último workspace só abre quando
você entra nele (clicando nele, em **Abrir**, em **Novo agente** ou fechando a tela inicial). Depois de entrar,
voltar à tela inicial não desliga nada.

- **Novo agente:** botão `+ Agente`, `Ctrl+Shift+T` ou botão direito no canvas. Escolha nome, tipo, papel,
  onde roda (Windows, WSL, SSH ou Docker) e pasta.
- **Nota:** `+ Nota`, `Ctrl+Shift+N` ou botão direito no canvas.
- **Grupo:** `+ Grupo`, ou selecione nós e aperte `Ctrl+Shift+G`. Arrastar o título do grupo leva junto tudo que está dentro.
- **Alinhar ao mover:** como no Obsidian Canvas, um nó arrastado (terminal, nota, grupo, banda, arquivo, portal,
  quadro) encaixa nas bordas e nos centros dos outros quando chega perto, e uma guia na cor de destaque mostra o
  alinhamento. Segurando `Ctrl`, o movimento fica livre, sem encaixe. Mover com as setas do teclado não encaixa.
- **Ligar:** passe o mouse num nó e arraste um dos pontos das bordas até outro nó.
  Só terminais ligados conversam; um terminal ligado a uma nota pode ler e escrever nela.
- **Renomear:** duplo clique no título. **Apagar:** `Fechar terminal` no menu `⋯` do cabeçalho, ou selecione e aperte `Delete`.
- **Menu ⋯ do terminal:** abrir grande, zoom 100%, reiniciar, descarregar, abrir a pasta no Explorador, copiar o caminho e fechar.
- **Copiar ao selecionar:** opcional em *Configurações*; selecionar texto num terminal já copia.
- **Copiar e colar no terminal:** como no Windows Terminal. `Ctrl+C` com texto selecionado copia (sem seleção,
  interrompe o programa), `Ctrl+V` cola, e o botão direito copia a seleção ou cola.
- **Configurações** (ícone de engrenagem na pílula do canto superior direito): tema, cor de destaque, fonte e tamanho dos terminais, notificações,
  continuar conversas, ferramentas do CodingParty no Claude Code e segundo cérebro. Erros ficam em `%APPDATA%\CodingParty\logs\`.
- **Zoom 100% no nó:** duplo clique no cabeçalho ou `Ctrl+Shift+1`. O terminal fica nítido e a seleção de texto, precisa.

### Fechar janela ou encerrar o app

- **Fechar janela (X)** mantém agentes e rotinas rodando. Use o ícone do CodingParty perto do relógio do Windows ou abra o atalho do app novamente para voltar à mesma janela.
- No primeiro fechamento com trabalho em andamento, escolha **Manter em segundo plano**, **Parar tudo e sair** ou **Voltar**.
- **Parar tudo e sair** fica no menu do ícone da bandeja, na barra lateral e na paleta de comandos. A confirmação mostra quantas sessões serão encerradas. Na próxima abertura, use **Recarregar** nos terminais que quiser retomar.

### Central de trabalho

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

### Modo foco

Para ler e digitar com conforto, abra o terminal grande, fora do zoom do canvas: botão de tela no cabeçalho,
`Abrir` no cartão, duplo clique no cartão ou `Ctrl+Shift+F`. Ele abre como um painel ao lado do canvas (que continua
usável, dá para acompanhar e abrir outros agentes) ou na tela toda. `Ctrl+Shift+F` ou o `×` do painel voltam ao canvas.
O `Esc` continua indo para o agente (o Claude Code usa a tecla para interromper). É o mesmo processo: o histórico
aparece e nada se perde ao abrir ou fechar.

### Visão de conversa (Claude Code)

O botão de balão no cabeçalho de um Claude Code (e no modo foco) troca o terminal por uma **conversa**: as respostas
formatadas (títulos, listas, tabelas, código), as ferramentas que ele usou (clique para ver o resultado) e as
mensagens do CodingParty, com um campo para escrever (Enter envia). É a mesma conversa do terminal, lida do arquivo que
o próprio Claude Code grava; o terminal continua rodando por baixo e volta com um clique. O texto das respostas passa
por uma limpeza (DOMPurify) antes de aparecer. O OpenCode e os outros continuam só como terminal por enquanto.

### Arquivos

Arraste arquivos do Explorador para o app:

- **No canvas:** cada arquivo vira um nó com o nome, o caminho, o tamanho e uma prévia (texto ou imagem). O menu `⋯`
  abre o arquivo (programas e scripts só aparecem na pasta, nunca rodam), mostra na pasta, copia o caminho ou cita o
  arquivo no Composer. Ligado a um agente, o arquivo aparece no `spacepart list` dele, com o caminho para ler.
- **Num terminal** (ou no cartão dele, ou numa banda): o caminho é digitado no terminal, como no Windows Terminal.

### Papéis

Instruções reutilizáveis (Líder, Programador, Revisor, Testador, Detetive de bugs, Guardião do Git, Documentador,
ou os seus). Escolha o papel ao criar o agente ou clicando na etiqueta do papel no cabeçalho do terminal.
O papel entra nas instruções do agente quando ele inicia; ao trocar o papel de um agente rodando, reinicie-o (↻).
Edite os papéis em *Comandos → Gerenciar papéis*. Eles valem para todos os workspaces.

Duas opções por papel, para o Claude Code:

- **Só coordena:** bloqueia comandos e edição de arquivos (`--disallowedTools`). O agente só planeja e delega
  pelas ferramentas `spacepart_*`, e o trabalho pesado fica com os outros agentes, economizando o seu limite.
- **Usa o segundo cérebro:** o agente lê as suas notas antes de planejar e registra nelas o que foi feito.

O papel **Cérebro** já vem com as duas ligadas: é o líder que só pensa. Com o segundo cérebro ligado, ele ainda
pode escrever arquivos, mas as instruções dizem que só nas notas.

Cada papel também tem:

- **Tipo e modelo sugeridos:** ao escolher o papel num agente novo ou numa equipe pronta, o tipo e o modelo já vêm
  assim (o Cérebro sugere Claude Code com Sonnet).
- **O que pode fazer:** rodar comandos, editar arquivos, internet e administrador do Windows. No Claude Code vira
  `--disallowedTools` (inclusive `Bash` e `PowerShell`, e regras como `Bash(*RunAs*)` para administrador); no
  OpenCode, permissões na configuração dele; no Freebuff, no Codex e no ZCode, uma instrução.
- **Modelos prontos:** `+ Novo papel` cria em branco ou a partir de Arquiteto, Designer de interface, Escritor de
  testes, Revisor de segurança, Desempenho, Pesquisador ou DevOps.

### Quadro de tarefas (fluxo)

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

### Ligações com significado

Clique numa ligação para ver a etiqueta e mudar o tipo:

- **Conversa** (padrão): os dois falam à vontade.
- **Comanda** (com seta): um manda no outro. O comandado responde quando recebe algo, mas não começa conversa com quem
  manda nele.
- **Só lê** (tracejada): entre um agente e uma nota, portal ou quadro, o agente lê mas não escreve nem age.
- **Rótulo:** um texto livre na linha ("revisa", "pede testes").
- **Desenho:** cabo (pende e balança) ou trilho (linhas retas, para canvas cheios).

### Equipes salvas

O botão de salvar no título de um grupo guarda a equipe: agentes (tipo, modelo e papel), notas, quadros (o fluxo,
sem as tarefas), portals, geradores de imagem (a receita, sem as imagens) e as ligações. Ela aparece em *Equipe pronta* com a marca "sua", para criar de novo em qualquer
workspace; passe o mouse no cartão para apagá-la.

### Segundo cérebro (Obsidian)

Em *Configurações → Segundo cérebro*, escolha a pasta das suas notas (o cofre do Obsidian ou uma pasta dentro
dele). O app mostra quantas notas achou e por qual começa (`Início.md`, `Home.md`, `Index.md` ou `README.md`).
Agentes com um papel que usa o segundo cérebro recebem acesso à pasta (`--add-dir`) e a instrução de ler essa nota
primeiro, seguir as regras dela, e acrescentar decisões e linha do tempo sem apagar nem reorganizar nada.

### Modelo do Claude

Ao criar um Claude Code, escolha o modelo: Padrão (o da sua conta), Opus, Sonnet ou Haiku. A etiqueta do modelo no
cabeçalho do terminal troca depois; reinicie o agente (↻) para valer. Uma boa combinação para economizar: o
Cérebro em Sonnet e os executores em OpenCode ou Freebuff.

### Bandas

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

### Painel da equipe

O ícone de equipe no canto superior direito (ou `Ctrl+Shift+E`) abre a lista de todos os agentes do workspace, por banda e
por grupo, com quantos estão trabalhando, esperando você ou parados. Clicar leva até o agente; duplo clique abre grande.

O painel lateral tem quatro abas: **Atividade**, **Equipe**, **Economia** e **Notas**.

### Painel de uso

O botão no canto inferior direito, ao lado do zoom, tem um anel com o maior limite em uso. Clicando, abre o painel:

- **Limites do plano, em %:** a sessão de 5 horas e a semana, com quando renovam. **Claude Code:** lidos da barra de status
  dele, então a porcentagem só aparece depois da primeira resposta de um Claude Code aberto aqui, e fica no último
  valor lido. Com a opção ligada, o rodapé dele mostra contexto e limites no lugar da maioria das dicas de teclado; dá
  para desligar em *Configurações → Medir os limites do plano do Claude Code*. Quem já tem uma barra de status própria
  continua com ela, sem a medição. **Codex:** lidos da sessão mais recente dele.
- **Tokens gastos:** hoje e em 7 dias, com os modelos que mais gastaram. Para Claude Code, Codex e OpenCode, somados do
  histórico que eles guardam neste computador, inclusive de sessões fora do app. A leitura de cache não entra na conta.
- **Contexto:** quanto cada agente do workspace aberto já usou.

Quando um limite passa de 80% (e de novo ao passar de 90%), aparece um aviso acima do botão, com quando ele renova.
Fechado, não volta naquele ciclo; clicando, abre o painel.

O OpenCode não informa limite, só os tokens; Freebuff e ZCode não informam consumo. O app nunca lê as credenciais dos
agentes, e nada disso sai do computador.

### Economia

Quanto do contexto cada agente já usou, com uma barra (verde, âmbar, vermelha):

- **Claude Code:** lido da conversa dele (o arquivo que o próprio Claude Code grava), inclusive quantas vezes editou
  arquivos ou rodou comandos nos últimos 15 minutos.
- **OpenCode:** o contador que ele mostra no rodapé. Freebuff e Codex não mostram quanto usam.

Avisos para economizar: um coordenador (Cérebro, Líder, Regente) fazendo trabalho braçal, um agente perto do limite do
contexto (ele resume a conversa e esquece detalhes) e um coordenador no Opus (para coordenar, o Sonnet costuma bastar).

### Trava de segurança

Ligada por padrão (Configurações → Agentes). Antes de um agente rodar algo **como administrador**, **mexer no registro
do Windows** ou **apagar fora da pasta do projeto**, o CodingParty pede sua aprovação:

- **Claude Code:** um gancho (`PreToolUse`) confere cada comando de Bash e PowerShell. Se for arriscado, aparece um
  cartão no alto da tela (e uma notificação, se o app estiver em segundo plano) com o agente, o motivo e o comando:
  *Permitir desta vez* ou *Bloquear*. Sem resposta em 3 minutos, fica bloqueado e o agente recebe o motivo.
- **OpenCode:** as mesmas situações viram regras "perguntar" na configuração dele, e a pergunta aparece no terminal.
- Comandos comuns (rodar testes, build, git, apagar dentro do projeto) passam direto, sem perguntar.

O que o papel bloqueia (Editor de papéis) vale mais que a trava: se o papel não pode usar administrador, nem pergunta.

### Notas do segundo cérebro

A aba **Notas** mostra as notas da pasta do segundo cérebro: as de hoje (o que os agentes acabaram de registrar) e as
mais recentes. Clique para ler; dá para **abrir no Obsidian** ou **pôr uma cópia no canvas** como nota.

### Prompts salvos

Mensagens que você usa sempre. No Composer, digite `$` para escolher uma (ela substitui o que foi digitado) ou clique em
*Salvar como prompt* para guardar o texto escrito. Em *Prompts salvos* (barra lateral ou paleta) dá para editar, apagar e
escolher se vale para todos os workspaces ou só para um.

### Rotinas

Prompts mandados a um agente de tempos em tempos (*Rotinas*, na barra lateral ou na paleta): nome, agente, intervalo e
texto. Para mandar em passos, ponha `&&` sozinho numa linha: cada passo só vai depois de o agente terminar o anterior.
Rotinas rodam com o app aberto e com o agente rodando, em qualquer workspace, e ficam em `%APPDATA%\CodingParty\rotinas.json`.
Um agente ocupado não é interrompido: a rotina espera ele terminar. **Cada envio gasta o limite do agente**, então
vale usar intervalos longos ou agentes baratos. Um relógio no cabeçalho marca quem tem rotina ativa.

### Descarregar

Encerra os processos e libera a memória, sem perder nada do canvas:

- **Terminal:** *Descarregar* no menu `⋯`. Ele fica no canvas com um aviso e volta com *Recarregar*, continuando a conversa.
- **Banda:** *Descarregar a banda* no menu `⋯` dela.
- **Workspace:** botão de energia na barra lateral. Os processos voltam quando ele for aberto de novo.

### Prompt Composer

`Ctrl+Shift+Espaço` ou o botão ✎ do terminal. Um editor maior para escrever prompts:
`@` cita outros agentes e notas (o conteúdo da nota citada vai junto), imagens coladas com `Ctrl+V` viram arquivos
que o agente consegue abrir, e cada terminal guarda o próprio rascunho. `Ctrl+Enter` envia.

**Skills no `/`:** digitar `/` no começo de uma palavra lista as skills e os comandos dos agentes, lidos das pastas que
cada um usa (do usuário e do projeto, da pasta do agente até a raiz do repositório): `.claude/skills` e
`.claude/commands` do Claude Code, `.agents/skills` e `~/.codex/skills` do Codex, `skill(s)` e `command(s)` do
OpenCode e do Kilo, `.qwen`, `.kimi-code`, `.pi`, `.grok` e as do Antigravity. A do próprio agente entra do jeito dele
(`/nome`; no Codex `$nome`; no Kimi Code e no Pi `/skill:nome`). A de outro agente, na cor dele, entra como um
pedido para ler o arquivo dela e seguir as instruções: uma skill do Claude Code funciona no Codex, e assim por
diante. Nada é copiado nem instalado.

### Workspaces

Clique no nome do workspace (no canto superior esquerdo) para trocar, criar, renomear ou apagar.
`Ctrl+Shift+PageUp` / `PageDown` alternam entre eles. Os terminais de um workspace continuam rodando enquanto
você está em outro, e ao voltar o terminal mostra tudo o que aconteceu.

- **Salvamento:** automático, um instante depois de cada mudança. As gravações de um workspace vão uma de cada vez
  (as que se acumulam viram uma só), e se o Windows segurar o arquivo por um momento (antivírus, indexador) o app
  tenta de novo. Se mesmo assim não der, aparece um aviso no pé da janela com **Tentar de novo**.
- **Cópias de segurança:** na primeira mudança de cada dia, o arquivo como estava vai para
  `workspaces\backups\<workspace>\<data>.json`; ficam as 7 últimas. *Voltar a uma cópia deste workspace…* (no menu do
  workspace ou na paleta) lista as cópias e troca o canvas pela escolhida. O estado de antes vira "Antes da última
  volta", então dá para desfazer a volta.
- **Desfazer:** `Ctrl+Z` desfaz a última mudança no canvas (criar, apagar, mover, redimensionar, ligar, editar uma
  nota) e `Ctrl+Y` ou `Ctrl+Shift+Z` refaz, até 100 passos. Mudanças seguidas (um arraste, uma frase digitada) viram
  um passo. Não vale dentro dos terminais nem dos campos de texto, que têm o próprio desfazer. O que os agentes e o
  ComfyUI escrevem (tarefas dos quadros, imagens dos geradores) não é desfeito. Desfazer a criação de um terminal
  pede confirmação, como apagar.

### Equipes prontas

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

### Árvore de arquivos

Ícone de árvore na barra do alto, menu do canvas ou paleta: escolha uma pasta e ela vira um nó navegável. Duplo clique
abre o arquivo (programas e scripts só aparecem na pasta, nunca rodam). Passando o mouse numa linha, dá para citar no
Composer, pôr no canvas ou mostrar na pasta. Ligada a um agente, a pasta aparece no `spacepart list` dele. As pastas
`.git` e `node_modules` não aparecem.

### Partituras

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

### Atividade

O ícone de pulso no canto superior direito (ou `Ctrl+Shift+L`) abre o painel com tudo o que passou entre os agentes:
mensagens, notas escritas, ações em portals e o que você mandou pelo Composer. Clicar num item leva até quem recebeu.
Passar o mouse numa ligação mostra a última mensagem que passou por ela.

### Visual

O padrão é o tema **Grafite**: canvas cinza-grafite com uma grade fina, terminais um degrau mais escuros, bordas
finas e nenhum brilho ou gradiente. Não há barra de título: o canvas ocupa a janela toda e os controles flutuam em
pílulas por cima (workspace no canto superior esquerdo, ferramentas no alto, no meio, equipe, atividade,
configurações e os botões da janela no canto superior direito, zoom e minimapa embaixo, à direita). As ligações são
linhas cinza finas, e as notas são post-its amarelos. A **cor de destaque** (branco, vermelho, azul, verde, âmbar ou
violeta) aparece só onde importa: borda do nó em foco, botões principais, ligações com conversa ou selecionadas,
etiquetas ativas e o ponto de estado dos agentes. As ações do cabeçalho de um terminal aparecem com o mouse em cima. Cada tipo de
agente tem um símbolo com cor discreta (Claude Code laranja, Freebuff verde, OpenCode cinza, Codex azul, ZCode lilás); o resto do
nó é neutro. Com o canvas afastado (abaixo de 60%), os terminais viram **cartões de leitura**: nome, estado há
quanto tempo, tipo, modelo e papel no alto, a última coisa trocada pelo CodingParty (com a miniatura, se for uma
imagem) e, no resto do cartão, o conteúdo em letra de leitura (12,5 px na tela, em qualquer afastamento): no
Claude Code, a conversa (seus pedidos, as respostas e as ferramentas usadas); nos outros agentes e shells, as últimas
linhas do terminal sem as molduras. Dá para acompanhar todos os agentes com o canvas inteiro à vista. O cartão
arrasta como o cabeçalho e o `Abrir` leva ao modo foco. O Gerador vira a imagem ocupando o nó, com o nome e o estado
("Gerando… 40s", "Ligando o ComfyUI…"). Um agente que pediu uma imagem aparece como "Esperando a imagem" (e não
"Esperando você"), e a ligação dele com o gerador corre até a imagem ficar pronta. Nesse zoom os grupos mostram só o
nome e as ligações engrossam para continuar visíveis.

- **Agente trabalhando:** uma luz fina percorre a borda, que fica na cor de destaque, e o ponto de estado pulsa.
- **Movimento:** o cabo ondula de um lado de cada vez ao arrastar um nó e dá um tranco ao ser ligado; ao arrastar uma
  ligação nova, ela já vem como cabo. Nós ganham peso ao arrastar, assentam ao soltar num encaixe (a guia pisca) e somem
  aos poucos ao serem apagados. Entrar num andar sobe o canvas, sair desce, e aterrissar desce e assenta. Tudo desliga
  em *Configurações → Animações*.
- **Quadro:** um confete pequeno sai da coluna final quando uma tarefa chega ao fim.
- **Mensagens:** uma etiqueta com o começo da mensagem e uma luz com rastro correm pela ligação, o cabo cede um pouco, e
  a borda de quem recebe acende quando ela chega; enquanto quem recebeu está trabalhando
  no pedido, traços continuam correndo na direção dele.
- **Minimapa:** quem está trabalhando aparece na cor de destaque, quem espera você em âmbar; o resto fica em cinza.
- **Mapa afastado:** a etiqueta de cada agente mostra, numa segunda linha, a última mensagem que passou por ele
  (até 30 minutos), para dar para acompanhar a equipe sem chegar perto.
- **OpenCode na interface mínima** (em Configurações): abre o OpenCode com `--mini`, sem a tela grande com o logo. O
  contador de contexto dele pode não aparecer nesse modo.
- **Modo bypass:** em *Novo agente*, *Sem pedir permissão (bypass)*, ou no menu ⋯ do terminal (reinicia o agente).
  O agente roda comandos e edita arquivos sem perguntar, com o flag de cada um (`--dangerously-skip-permissions` no
  Claude Code e no Antigravity, `--dangerously-bypass-approvals-and-sandbox` no Codex, `--auto` no OpenCode, Kilo e
  Kimi Code, `--yolo` no Qwen Code, `--approve` no Pi, `--always-approve` no Grok Build; Freebuff e ZCode não têm).
  O cabeçalho mostra `bypass` em vermelho. A trava de segurança continua valendo no Claude Code (ela é um gancho).
  Um agente criado por outro (`spacepart agente novo`) só nasce em bypass se o líder estiver em bypass.
- **Título da janela:** com agentes esperando você, a barra de tarefas mostra `(2) CodingParty · esperando você`.
- **Terminal estreito:** OpenCode, Freebuff e ZCode precisam de umas 80 colunas, ou a tela deles embaralha. Agentes novos já
  abrem com a largura certa; num terminal estreito aparece `↔ estreito` no cabeçalho, e um clique alarga.
- **Temas** (em Configurações): Grafite (o padrão), Preto (fundo preto de verdade) e Claro (os
  terminais continuam escuros, porque os agentes desenham pensando em fundo escuro), cada um com a cor de destaque
  escolhida. Quem vem de uma versão anterior ao visual limpo (Preto, Neon ou Escuro sóbrio) passa
  sozinho, uma vez, para o Grafite com destaque branco; as cores neon guardadas em grupos, desenhos, papéis e
  partituras viram as equivalentes sóbrias ao abrir.
  Também dá para escolher a fonte dos terminais e o tamanho de um terminal novo (compacto, normal ou grande).
- **Janela:** minimizar, maximizar e fechar são desenhados pelo app, na pílula do canto superior direito. As pílulas
  do alto também arrastam a janela (duplo clique numa delas maximiza).

### Portals

`+ Portal` abre uma página web dentro do canvas (um site, ou o app que você está desenvolvendo em `localhost`).
Ligue um terminal ao portal e o agente consegue usar a página como uma pessoa: `spacepart portal <nome> ler`
mostra o texto e os elementos interativos numerados (`[3] botão "Entrar"`), e depois `clicar`, `digitar`,
`tecla`, `abrir` e `print` agem nela com cliques e teclas de verdade. Pelo MCP, a ferramenta é `spacepart_portal`.
Cada portal roda isolado, sem acesso ao app nem ao computador.

### Gerador de imagens (ComfyUI)

O botão de imagem na barra (ou *Novo gerador de imagens* na paleta e no botão direito do canvas) cria um nó que gera
imagens no [ComfyUI](https://github.com/Comfy-Org/ComfyUI) rodando no seu computador. O CodingParty só conversa com ele
pela API HTTP (padrão `http://127.0.0.1:8188`, muda nas Configurações → Imagens); nenhum código do ComfyUI roda dentro
do app.

- **Liga sozinho:** se o ComfyUI estiver desligado e houver a versão portátil para Windows (a pasta com
  `python_embeded` e `ComfyUI\main.py`, escolhida nas Configurações ou achada em `D:\`, `C:\`, na pasta do usuário,
  Área de Trabalho ou Downloads), o CodingParty liga ele sem janela quando um gerador aparece ou alguém pede uma
  imagem, e desliga ao fechar o app (liberando a memória da placa de vídeo). O nó mostra "Ligando o ComfyUI…"
  enquanto isso; a saída dele fica em `logs\comfyui.log`. Dá para desligar em *Ligar o ComfyUI sozinho*.

- **No nó:** escreva o prompt (em inglês funciona melhor), escolha o modelo (os `.safetensors` da pasta
  `ComfyUI/models/checkpoints`) e o tamanho, e clique em **Gerar** (ou `Ctrl+Enter`). No ⚙ ficam o que evitar
  (prompt negativo), passos, CFG e seed. A imagem nova aparece grande, com a galeria das anteriores embaixo; duplo
  clique abre no visualizador do Windows. O menu `⋯` mostra na pasta, copia o caminho, põe a imagem no canvas como
  arquivo ou tira da galeria (o arquivo continua no disco).
- **Agentes:** ligue um agente ao gerador e ele gera com `spacepart gerar <gerador> "<prompt>"` (ou a ferramenta
  MCP `spacepart_generate_image`). O pedido entra na fila na hora; quando a imagem fica pronta, o caminho chega ao
  agente como mensagem `[CodingParty]`, e um Claude Code consegue abrir o arquivo e conferir o resultado antes de
  pedir outra versão. Numa ligação só leitura, o agente vê as imagens no `spacepart list`, mas não gera.
- **Modelos por estilo:** cada modelo ganha um estilo pelo nome do arquivo (anime, realista ou geral), que aparece
  na lista do nó e no `spacepart list`. Um agente escolhe com `--modelo anime`, `--modelo realista` ou o nome (ou
  parte do nome) do arquivo; sem isso, vale o modelo escolhido no nó. Assim o Cérebro manda um pedido de anime
  para o modelo anime e um de foto para o realista. A receita usa clip skip 2, o recomendado para modelos anime.
- **Fila:** cada gerador gera uma imagem por vez; dá para pedir mais enquanto uma está rodando, e **Cancelar** para o
  que estiver rodando e esvazia a fila. Apagar o nó também cancela.
- **Onde ficam:** em `Imagens\CodingParty`, com o nome do gerador, a data e a seed no nome do arquivo.
- **O estado do ComfyUI** aparece no cabeçalho do nó (clique para conferir de novo) e nas Configurações, com a placa
  de vídeo, a memória e quantos modelos ele tem.

Por enquanto a receita é a de texto para imagem padrão (modelo → prompt → KSampler `dpmpp_2m` / `karras` → imagem),
que serve para modelos SD 1.5 e SDXL. Em placas com 6 GB ou menos, SD 1.5 em 512 × 512 é o mais rápido.
Geradores entram nas equipes salvas e nas partituras com a receita (prompt, modelo, tamanho, passos, CFG, seed), sem
as imagens; se o ComfyUI de quem abre não tiver o modelo, vale o primeiro que houver.

### Grupos como equipe

Um grupo com terminais dentro ganha dois botões no título:
✎ escreve para todos os agentes do grupo de uma vez (pelo Composer), e **+ Regente** cria um agente com o papel
Regente, ligado a todos do grupo, que divide o trabalho e acompanha a equipe.
Qualquer agente pode falar com todos os ligados a ele com `spacepart send todos "..."`.

### Andares (git worktree)

*Comandos → Novo andar* ou o menu de workspaces. Cria uma cópia do workspace em que cada repositório git dos
terminais ganha uma git worktree numa branch nova (`spacepart/<nome>`), em `<repo>.andares\<nome>`, ao lado do
repositório. Os agentes do andar trabalham nela sem mexer no código original. A worktree parte do último commit.
Ao apagar o andar, o app pergunta se remove as worktrees; as branches ficam, para você juntar o trabalho.

**Aterrissar:** *Aterrissar* na barra lateral (ou na paleta), com o andar aberto. A janela mostra, por repositório, os
commits e os arquivos que entrariam na branch aberta no original. Só entra o que tem commit; há um campo para commitar o
que falta (sem nome ou e-mail configurados no git, esses commits saem como CodingParty). Com conflito ou mudança sem
commit no original, nada é forçado. Por padrão o andar sai depois do merge
(terminais, worktrees e a branch já juntada); *Manter este andar* deixa ele lá.

**Arquivos que o git ignora:** ao criar o andar, o `.env` e o `.env.local` do projeto (se existirem e o git ignorar)
são copiados para a worktree, junto com o que o `.codingparty.json` na raiz do repositório pedir:

```json
{ "copiar": [".env", "config/local.toml"], "teste": "npm test" }
```

Só entram arquivos que o git ignora (nunca aparecem nas mudanças nem entram ao aterrissar); caminhos fora do
repositório são recusados. A janela do andar novo diz o que foi copiado.

**Na barra lateral, cada andar mostra:**
- `4 arq. +12 −3`: o que mudou desde que ele nasceu (commits, edições e arquivos novos), atualizado a cada 10 s;
  o mouse em cima lista os arquivos.
- `⚠ <outro andar>`: dois andares do mesmo repositório mexendo nos mesmos arquivos, antes que o segundo a
  aterrissar dê conflito.
- `✓ teste` / `✗ teste`: o `teste` do `.codingparty.json`, rodado na worktree sempre que um agente do andar termina
  o turno (até 30 min; um turno novo substitui o que ainda roda). Como o comando vem do repositório, ele só roda
  depois de você aprovar aquele comando exato (`? teste` → *Aprovar este comando*); se o comando mudar, pede de novo.
  A aprovação fica em `testes-aprovados.json`. Clicando, aparece a saída da última vez.
- **Revisar** (no andar aberto): revisão cruzada. Um agente de outro tipo (o Codex revisa o Claude Code, o Claude Code
  revisa o resto) abre no andar com a tarefa de revisar o que mudou desde o commit base, listar bugs, riscos e testes
  que faltam, e não alterar nenhum arquivo. Usa o papel Revisor, se existir.

**Corrida:** *Novo andar → Corrida*. A mesma tarefa para 2 a 4 agentes instalados, cada um num andar só dele
(worktree e branch próprias), que já começam trabalhando sem precisar abrir os andares. Compare na barra lateral o
que cada um mudou e o teste; aterrisse o melhor com *Apagar os outros andares desta corrida* ligado, e os outros
saem com as worktrees e as branches.

### Terminais remotos

Ao criar um agente, escolha onde ele roda:

- **WSL:** dentro da distribuição escolhida. O comando `spacepart` funciona lá dentro.
- **SSH:** em outro computador (`usuario@servidor`), usando o `ssh` do Windows.
- **Docker:** dentro de um container que já está rodando.

Por SSH e Docker o agente recebe mensagens, mas não tem o comando `spacepart` (ele roda em outra máquina).

### Desenhos

A barra à esquerda tem retângulo, elipse, seta, caneta e texto, em sete cores sóbrias. Duplo clique num retângulo
ou elipse escreve dentro dele. `Esc` volta para a seleção.

### Avisos

O ponto no cabeçalho mostra o estado do agente, na cor de destaque: pulsando = trabalhando, apagado = parado,
vazado = encerrado.
Quando um agente trabalha e para enquanto você está olhando outra coisa, ele fica âmbar, a pílula do workspace mostra
"esperando você" e, se o app estiver em segundo plano, o Windows mostra uma notificação. `Ctrl+Shift+A` vai até ele.

**Estado exato:** o Claude Code e o OpenCode dizem ao app quando começam a trabalhar, quando esperam você (pedido de
permissão, pergunta ou plano para aprovar) e quando terminam o turno; o Codex avisa o fim de cada turno. Assim o
cartão mostra *Esperando você* ou *Terminou*, e a notificação diz qual dos dois, sem depender do silêncio da tela.
- Claude Code: ganchos assíncronos no `--settings` de cada terminal (somados aos seus, não atrasam o agente).
  OpenCode: um plugin carregado pela configuração extra dele. Codex: o `notify` (só se você não tiver um no
  `config.toml`).
- Cada aviso só grava o tipo e a hora em `%APPDATA%\SpacePart\sinais\<terminal>.state`; nada da conversa vai para o disco.
- A tela continua como reserva: para os outros agentes, e quando você interrompe com Esc (o Claude Code não avisa
  nesse caso), o agente conta como parado depois de 20 s sem mudar a tela.

### Celular

Em **Configurações → Celular**, ligue o acesso, dê um nome ao dispositivo e escolha **Adicionar celular**.
Abra o QR code com a câmera no mesmo Wi-Fi. Cada dispositivo pode acompanhar a Central, ver o terminal do agente
e consultar o diff de uma entrega. Os QR codes de versões anteriores precisam ser gerados novamente.

Use os controles ao lado de cada dispositivo para permitir **Enviar mensagem**, **Aprovar entrega Git** ou
**Interromper agente**. A aprovação usa o commit exibido e as mesmas condições de revisão do desktop.
**Revogar acesso** encerra o acesso do dispositivo selecionado. O app escuta no endereço da rede local
pela porta 47821. Telas e mensagens usam HTTP, por isso use uma rede de confiança.

### Atalhos

| Atalho | Ação |
|---|---|
| `F1` | Atalhos e ajuda (com busca) |
| `Ctrl+Shift+P` (ou `Ctrl+K` fora dos terminais) | Paleta de comandos |
| `Ctrl+F` (no terminal) | Buscar no terminal: `Enter` próxima, `Shift+Enter` anterior, `Esc` fecha |
| `Ctrl+Shift+H` | Tela inicial (resumo dos workspaces e dos agentes) / voltar ao canvas |
| `Ctrl +` / `Ctrl -` / `Ctrl+0` | Aumentar, diminuir e voltar ao normal o zoom da interface |
| `Ctrl+Shift+T` | Novo agente |
| `Ctrl+Shift+N` | Nova nota |
| `Ctrl+Shift+G` | Agrupar seleção |
| `Ctrl+Shift+Espaço` | Prompt Composer |
| `Ctrl+Shift+A` | Ir para o agente que está esperando |
| `Ctrl+Shift+L` | Painel de atividade |
| `Ctrl+Shift+PageUp` / `PageDown` | Workspace anterior / próximo |
| `Ctrl+Shift+0` | Visão geral |
| `Ctrl+Shift+1` | Zoom 100% no nó atual |
| `Ctrl+Shift+F` | Abrir o terminal atual grande (modo foco) / voltar ao canvas |
| `Ctrl+Shift+B` | Juntar os terminais selecionados numa banda |
| `Ctrl+Shift+E` | Painel da equipe |
| `Ctrl+Z` / `Ctrl+Y` (fora dos terminais e campos de texto) | Desfazer / refazer no canvas |

Os workspaces ficam em `%APPDATA%\CodingParty\workspaces\` e os papéis em `%APPDATA%\CodingParty\roles.json`.

## Como os agentes conversam

### CLI `spacepart`

Disponível dentro de qualquer terminal do app (PowerShell, Git Bash e WSL):

```
spacepart whoami                       seu nome e papel no canvas
spacepart list                         terminais, notas e portals ligados a você
spacepart send <nome> "<mensagem>"     envia para um terminal ligado
spacepart send todos "<mensagem>"      envia para todos os terminais ligados
spacepart notes                        lê as notas ligadas
spacepart note "<texto>" [--para <nota>]   escreve na nota ligada
spacepart portal <portal> ler          texto e elementos numerados da página
spacepart portal <portal> clicar <nº ou texto>
spacepart portal <portal> digitar <nº ou texto> "<texto>"
spacepart portal <portal> tecla <Enter | Tab | Esc | ...>
spacepart portal <portal> abrir <endereço>
spacepart portal <portal> print        salva um print e mostra o caminho
spacepart tarefas                      quadro ligado: etapas, responsáveis e tarefas
spacepart tarefa nova "<título>" [--detalhe "<texto>"] [--etapa <etapa>]
spacepart tarefa pronta <nº> "<resumo>"    sua etapa terminou: segue para a próxima
spacepart tarefa falhou <nº> "<motivo>"    não passou: volta, com o motivo
spacepart tarefa mover <nº> <etapa>
spacepart tarefa passar <nº> <agente>
spacepart tarefa ver <nº>              detalhes e histórico
spacepart banda "<nome>" <agente> <agente>   junta agentes ligados a você numa banda
spacepart agente novo <tipo> "<tarefa>" [--nome N] [--papel P] [--pasta P]
                                       cria um agente ao seu lado, ligado a você (você manda nele), já na tarefa
spacepart esperar <nome> [--max s]     espera ele terminar o turno ou pedir uma resposta; mostra o fim da tela
spacepart ler <nome> [--linhas n]      estado e últimas linhas da tela de um agente ligado
spacepart parar <nome>                 encerra um agente que você criou ou em que manda
spacepart gerar <gerador> "<prompt>" [--negativo "<texto>"] [--tamanho 512x768] [--seed <nº>] [--passos <nº>]
                                       gera uma imagem; o caminho chega numa mensagem quando ficar pronta
```

### Ferramentas MCP

O Claude Code e o OpenCode abrem com o servidor MCP `spacepart` configurado, com as mesmas ações como ferramentas
nativas: `spacepart_whoami`, `spacepart_list`, `spacepart_send`, `spacepart_read_notes`, `spacepart_write_note`,
`spacepart_portal`, `spacepart_tasks`, `spacepart_task_create`, `spacepart_task_done`, `spacepart_task_failed` e
`spacepart_task_move`, `spacepart_band`, `spacepart_generate_image` e, para um agente liderar outros,
`spacepart_start_agent`, `spacepart_wait_agent`, `spacepart_read_agent` e `spacepart_stop_agent`.

**Agentes que lideram agentes:** com `agente novo`, um líder (o Brain, por exemplo) monta a equipe sozinho: o agente
nasce ao lado dele no canvas, com uma ligação de comando, e já começa na tarefa. No Claude Code e no OpenCode a tarefa
vai na abertura (`claude -- "<tarefa>"`, `opencode --prompt`), e eles enviam quando terminam de carregar; nos outros,
ou com aspas duplas e quebras de linha (que o PowerShell não passa direito), ela é digitada quando a tela do agente
se acalma. Depois, `esperar` devolve quando ele termina o turno ou pede uma resposta, com o fim da tela dele (uma
cópia da tela fica no app, com `@xterm/headless`). Regras: o workspace precisa estar aberto; no máximo 8 agentes
criados rodando por líder; só dá para parar quem você criou ou comanda; uma permissão ou pergunta do agente novo
continua sendo respondida pela pessoa, no terminal dele.

### Como cada agente recebe as instruções

- **Claude Code no Windows:** instruções do CodingParty e do papel via `--append-system-prompt-file`, MCP via
  `--mcp-config`. A pasta das imagens geradas entra com `--add-dir`, para o agente abrir o que pediu. Com a opção ligada nas Configurações, `spacepart` e as ferramentas `spacepart_*` ficam liberadas.
- **OpenCode no Windows:** abre com uma configuração extra (`OPENCODE_CONFIG`), somada à sua, com as instruções
  do CodingParty e do papel e o servidor MCP `spacepart`. Funciona mesmo se você digitar direto no terminal dele.
  Se você já usa `OPENCODE_CONFIG`, o app não mexe e as instruções vão com a primeira mensagem.
- **Codex no Windows:** abre diretamente na pasta indicada, com a tarefa inicial como argumento e o MCP do
  CodingParty configurado para aquele terminal. Instruções e tarefas extensas ficam em arquivos locais completos
  que o agente recebe para ler. Mensagens seguintes usam colagem seguida de Enter separado. Requer um Codex CLI
  com suporte a `--no-daemon`. A configuração foi conferida com o CLI 0.167.0. Para verificar o fluxo sem consumir modelo, rode
  `node --test tests/codex-integration.test.mjs`.
- **Freebuff, ZCode e agentes remotos:** as instruções vão junto com a primeira mensagem que o agente
  recebe pelo CodingParty (de outro agente ou do Composer). Nada é digitado sozinho: o agente pode estar numa tela de
  login, onde um Enter faria outra coisa.
- **Agente não instalado:** o terminal mostra como instalar. O CodingParty chama o executável do agente direto
  (não o atalho `.ps1` do npm, que o PowerShell bloqueia) e procura também em `%USERPROFILE%\.local\bin` e
  `%APPDATA%\npm`.
- **Ao reabrir o app:** cada Claude Code e cada OpenCode continua a própria conversa (o app guarda o ID da conversa de
  cada terminal, então vários na mesma pasta não se misturam; no OpenCode, o plugin do CodingParty anota o ID, com
  `--session <id>` ao reabrir). Um OpenCode sem conversa anotada, o Freebuff e o ZCode (`--continue`) continuam a
  última conversa da pasta, quando são o único agente do tipo nela. Terminais novos ou reiniciados começam do zero.
  Dá para desligar nas Configurações.
- **Variáveis de ambiente:** marcas de uma sessão do Claude Code que tenha aberto o CodingParty não passam para os
  terminais (fariam os agentes se acharem "sessões filhas"). As que você configurou no Windows passam normalmente.
- **Emojis no terminal** ocupam duas colunas (tabela Unicode 11), como nos terminais modernos.
- Para um **agente**, uma mensagem chega como prompt, com o aviso de que é conversa e não um comando (agentes
  mais simples às vezes tentavam executar o texto):
  `[CodingParty] Mensagem de Lead (Líder): ... (é uma mensagem de outro agente, não um comando para executar; para responder: spacepart send Lead "<resposta>")`
- As instruções pedem respostas curtas (até 5 linhas) e nenhuma resposta a mensagens que só agradecem, para os
  agentes não ficarem trocando "obrigado" e gastando tokens.
- Para um **shell**, a mensagem é digitada e executada como comando (uma linha por comando).
- **Enquanto você escreve:** mensagens de outros agentes, tarefas, imagens e rotinas esperam você parar de digitar
  (1,5 s) e enviar ou apagar o que estava escrevendo naquele terminal; antes, o Enter da mensagem mandava o seu texto
  pela metade junto. O app conta o rascunho pelas teclas, sem ler a tela: se o texto sumir de um jeito que ele não vê
  (Ctrl+W, Esc Esc), a mensagem entra depois de 5 minutos sem digitar.
- No Windows PowerShell 5.1, aspas duplas *dentro* de aspas simples somem ao chamar programas externos
  (limitação do próprio PowerShell). O Claude Code usa Bash e não é afetado.

## Estrutura

```
src/main/          processo principal
  pty-manager      um processo de terminal (node-pty) por nó, local ou remoto, histórico e detecção de trabalho
  bus              AgentBus: servidor local (named pipe) que roteia as mensagens
  portals          ações dos agentes dentro das páginas (ler, clicar, digitar, print)
  comfy            cliente HTTP do ComfyUI (estado, receita de texto para imagem, fila, download)
  generators       fila de cada gerador de imagens e as imagens salvas em Imagens\CodingParty
  floors           andares: cópias do workspace em git worktrees, e aterrissar
  routines         rotinas: prompts mandados aos agentes de tempos em tempos
  usage-report     painel de uso: limites do plano e soma dos tokens (resources/cli/usage-scan.cjs)
  cli-setup        instala o comando spacepart e a configuração MCP
  roles            papéis padrão e roles.json
  workspace-store  leitura e gravação dos workspaces
src/preload/       API segura exposta ao React (window.spacepart)
src/renderer/      interface React
  canvas/          canvas (React Flow), nós (terminal, nota, grupo, portal, gerador, desenho), ligações, encaixe
                   ao arrastar (snap.ts), ferramentas de desenho, barra, paleta, atalhos
  composer/        Prompt Composer e menções
  dialogs/         gerenciador de papéis e criação de andares
  components/      logo, botões da janela, seletor de workspace e tema
  store/           estado (Zustand), salvamento automático, troca de workspace
  terminal/        xterm.js e tema do terminal
src/shared/        tipos e canais IPC usados pelos dois lados
resources/cli/     CLI spacepart, servidor MCP e o cliente do bus usado pelos dois
scripts/           gerador do ícone
```

O visual sai dos tokens em `src/renderer/src/styles/theme.css` (tema Preto, a base); `themes.css` troca os tokens dos
outros temas (Grafite, o padrão, e Claro) e das cores de destaque, e `acabamento.css` tem a palavra final sobre a aparência dos componentes.

## Roadmap

- [x] **Fase 0:** projeto, terminal real, tema escuro neon, ícone, instalador
- [x] **Fase 1:** canvas infinito, vários terminais, ligações, AgentBus + CLI, notas, workspace salvo
- [x] **Fase 2:** papéis, Prompt Composer, vários workspaces, grupos, paleta de comandos, avisos, MCP
- [x] **Fase 3:** portals, andares (git worktree), regente e mensagens para o grupo, desenhos, WSL/SSH/Docker
- [ ] **Depois:** chat view (resposta do agente formatada), portals de emulador Android, CLI nos terminais SSH/Docker
