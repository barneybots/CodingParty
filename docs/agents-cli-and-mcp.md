# Como os agentes conversam

[← Voltar ao README](../README.md)

Os agentes ligados no canvas trocam mensagens pela CLI `spacepart` (ou `codingparty`) e pelas ferramentas MCP `spacepart_*`. Este guia explica os comandos e como cada agente recebe as instruções.

## CLI `spacepart`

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

## Ferramentas MCP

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

## Como cada agente recebe as instruções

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
- **Papéis em agentes sem as ferramentas `spacepart_*`** (Freebuff, ZCode, Kilo, Qwen Code, Kimi Code, Pi, Grok Build e
  Antigravity): eles conversam, delegam e criam tarefas pelo comando `spacepart`. Num papel que "só coordena" (como o
  Cérebro), as instruções liberam só esse comando e trazem o equivalente de cada ferramenta; o plano pedido pelo app vai com
  `spacepart plano <id> --arquivo plano.json`. O bloqueio de verdade (comandos e edição) só existe no Claude Code e no
  OpenCode; no Codex e nos outros, o papel vale como instrução, e a tela avisa ao escolher.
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
