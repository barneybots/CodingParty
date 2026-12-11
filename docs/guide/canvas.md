# Canvas e workspaces

[← Voltar ao README](../../README.md)

Tudo o que fica no canvas: terminais, notas, grupos, ligações, arquivos, portais e desenhos, e como organizar os workspaces.

## O básico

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

## Workspaces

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

## Ligações com significado

Clique numa ligação para ver a etiqueta e mudar o tipo:

- **Conversa** (padrão): os dois falam à vontade.
- **Comanda** (com seta): um manda no outro. O comandado responde quando recebe algo, mas não começa conversa com quem
  manda nele.
- **Só lê** (tracejada): entre um agente e uma nota, portal ou quadro, o agente lê mas não escreve nem age.
- **Rótulo:** um texto livre na linha ("revisa", "pede testes").
- **Desenho:** cabo (pende e balança) ou trilho (linhas retas, para canvas cheios).

## Modo foco

Para ler e digitar com conforto, abra o terminal grande, fora do zoom do canvas: botão de tela no cabeçalho,
`Abrir` no cartão, duplo clique no cartão ou `Ctrl+Shift+F`. Ele abre como um painel ao lado do canvas (que continua
usável, dá para acompanhar e abrir outros agentes) ou na tela toda. `Ctrl+Shift+F` ou o `×` do painel voltam ao canvas.
O `Esc` continua indo para o agente (o Claude Code usa a tecla para interromper). É o mesmo processo: o histórico
aparece e nada se perde ao abrir ou fechar.

## Arquivos

Arraste arquivos do Explorador para o app:

- **No canvas:** cada arquivo vira um nó com o nome, o caminho, o tamanho e uma prévia (texto ou imagem). O menu `⋯`
  abre o arquivo (programas e scripts só aparecem na pasta, nunca rodam), mostra na pasta, copia o caminho ou cita o
  arquivo no Composer. Ligado a um agente, o arquivo aparece no `spacepart list` dele, com o caminho para ler.
- **Num terminal** (ou no cartão dele, ou numa banda): o caminho é digitado no terminal, como no Windows Terminal.

## Árvore de arquivos

Ícone de árvore na barra do alto, menu do canvas ou paleta: escolha uma pasta e ela vira um nó navegável. Duplo clique
abre o arquivo (programas e scripts só aparecem na pasta, nunca rodam). Passando o mouse numa linha, dá para citar no
Composer, pôr no canvas ou mostrar na pasta. Ligada a um agente, a pasta aparece no `spacepart list` dele. As pastas
`.git` e `node_modules` não aparecem.

## Portals

`+ Portal` abre uma página web dentro do canvas (um site, ou o app que você está desenvolvendo em `localhost`).
Ligue um terminal ao portal e o agente consegue usar a página como uma pessoa: `spacepart portal <nome> ler`
mostra o texto e os elementos interativos numerados (`[3] botão "Entrar"`), e depois `clicar`, `digitar`,
`tecla`, `abrir` e `print` agem nela com cliques e teclas de verdade. Pelo MCP, a ferramenta é `spacepart_portal`.
Cada portal roda isolado, sem acesso ao app nem ao computador.

## Desenhos

A barra à esquerda tem retângulo, elipse, seta, caneta e texto, em sete cores sóbrias. Duplo clique num retângulo
ou elipse escreve dentro dele. `Esc` volta para a seleção.

## Atividade

O ícone de pulso no canto superior direito (ou `Ctrl+Shift+L`) abre o painel com tudo o que passou entre os agentes:
mensagens, notas escritas, ações em portals e o que você mandou pelo Composer. Clicar num item leva até quem recebeu.
Passar o mouse numa ligação mostra a última mensagem que passou por ela.

## Descarregar

Encerra os processos e libera a memória, sem perder nada do canvas:

- **Terminal:** *Descarregar* no menu `⋯`. Ele fica no canvas com um aviso e volta com *Recarregar*, continuando a conversa.
- **Banda:** *Descarregar a banda* no menu `⋯` dela.
- **Workspace:** botão de energia na barra lateral. Os processos voltam quando ele for aberto de novo.

## Avisos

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

## Visual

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

## Fechar janela ou encerrar o app

- **Fechar janela (X)** mantém agentes e rotinas rodando. Use o ícone do CodingParty perto do relógio do Windows ou abra o atalho do app novamente para voltar à mesma janela.
- No primeiro fechamento com trabalho em andamento, escolha **Manter em segundo plano**, **Parar tudo e sair** ou **Voltar**.
- **Parar tudo e sair** fica no menu do ícone da bandeja, na barra lateral e na paleta de comandos. A confirmação mostra quantas sessões serão encerradas. Na próxima abertura, use **Recarregar** nos terminais que quiser retomar.
