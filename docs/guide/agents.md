# Agentes

[← Voltar ao README](../../README.md)

Como cada agente trabalha: papéis, modelo, Composer, prompts salvos, conversa, segurança, terminais remotos, uso do plano e rotinas.

## Papéis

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

## Modelo do Claude

Ao criar um Claude Code, escolha o modelo: Padrão (o da sua conta), Opus, Sonnet ou Haiku. A etiqueta do modelo no
cabeçalho do terminal troca depois; reinicie o agente (↻) para valer. Uma boa combinação para economizar: o
Cérebro em Sonnet e os executores em OpenCode ou Freebuff.

## Prompt Composer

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

## Prompts salvos

Mensagens que você usa sempre. No Composer, digite `$` para escolher uma (ela substitui o que foi digitado) ou clique em
*Salvar como prompt* para guardar o texto escrito. Em *Prompts salvos* (barra lateral ou paleta) dá para editar, apagar e
escolher se vale para todos os workspaces ou só para um.

## Visão de conversa (Claude Code)

O botão de balão no cabeçalho de um Claude Code (e no modo foco) troca o terminal por uma **conversa**: as respostas
formatadas (títulos, listas, tabelas, código), as ferramentas que ele usou (clique para ver o resultado) e as
mensagens do CodingParty, com um campo para escrever (Enter envia). É a mesma conversa do terminal, lida do arquivo que
o próprio Claude Code grava; o terminal continua rodando por baixo e volta com um clique. O texto das respostas passa
por uma limpeza (DOMPurify) antes de aparecer. O OpenCode e os outros continuam só como terminal por enquanto.

## Trava de segurança

Ligada por padrão (Configurações → Agentes). Antes de um agente rodar algo **como administrador**, **mexer no registro
do Windows** ou **apagar fora da pasta do projeto**, o CodingParty pede sua aprovação:

- **Claude Code:** um gancho (`PreToolUse`) confere cada comando de Bash e PowerShell. Se for arriscado, aparece um
  cartão no alto da tela (e uma notificação, se o app estiver em segundo plano) com o agente, o motivo e o comando:
  *Permitir desta vez* ou *Bloquear*. Sem resposta em 3 minutos, fica bloqueado e o agente recebe o motivo.
- **OpenCode:** as mesmas situações viram regras "perguntar" na configuração dele, e a pergunta aparece no terminal.
- Comandos comuns (rodar testes, build, git, apagar dentro do projeto) passam direto, sem perguntar.

O que o papel bloqueia (Editor de papéis) vale mais que a trava: se o papel não pode usar administrador, nem pergunta.

## Terminais remotos

Ao criar um agente, escolha onde ele roda:

- **WSL:** dentro da distribuição escolhida. O comando `spacepart` funciona lá dentro.
- **SSH:** em outro computador (`usuario@servidor`), usando o `ssh` do Windows.
- **Docker:** dentro de um container que já está rodando.

Por SSH e Docker o agente recebe mensagens, mas não tem o comando `spacepart` (ele roda em outra máquina).

## Painel de uso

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

## Economia

Quanto do contexto cada agente já usou, com uma barra (verde, âmbar, vermelha):

- **Claude Code:** lido da conversa dele (o arquivo que o próprio Claude Code grava), inclusive quantas vezes editou
  arquivos ou rodou comandos nos últimos 15 minutos.
- **OpenCode:** o contador que ele mostra no rodapé. Freebuff e Codex não mostram quanto usam.

Avisos para economizar: um coordenador (Cérebro, Líder, Regente) fazendo trabalho braçal, um agente perto do limite do
contexto (ele resume a conversa e esquece detalhes) e um coordenador no Opus (para coordenar, o Sonnet costuma bastar).

## Segundo cérebro (Obsidian)

Em *Configurações → Segundo cérebro*, escolha a pasta das suas notas (o cofre do Obsidian ou uma pasta dentro
dele). O app mostra quantas notas achou e por qual começa (`Início.md`, `Home.md`, `Index.md` ou `README.md`).
Agentes com um papel que usa o segundo cérebro recebem acesso à pasta (`--add-dir`) e a instrução de ler essa nota
primeiro, seguir as regras dela, e acrescentar decisões e linha do tempo sem apagar nem reorganizar nada.

## Notas do segundo cérebro

A aba **Notas** mostra as notas da pasta do segundo cérebro: as de hoje (o que os agentes acabaram de registrar) e as
mais recentes. Clique para ler; dá para **abrir no Obsidian** ou **pôr uma cópia no canvas** como nota.

## Rotinas

Prompts mandados a um agente de tempos em tempos (*Rotinas*, na barra lateral ou na paleta): nome, agente, intervalo e
texto. Para mandar em passos, ponha `&&` sozinho numa linha: cada passo só vai depois de o agente terminar o anterior.
Rotinas rodam com o app aberto e com o agente rodando, em qualquer workspace, e ficam em `%APPDATA%\CodingParty\rotinas.json`.
Um agente ocupado não é interrompido: a rotina espera ele terminar. **Cada envio gasta o limite do agente**, então
vale usar intervalos longos ou agentes baratos. Um relógio no cabeçalho marca quem tem rotina ativa.
