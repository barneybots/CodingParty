# CodingParty

<img src="build/icon.png" width="88" alt="Ícone do CodingParty: um computador sorridente de chapéu de festa, em tons de grafite">

**Sua equipe de agentes de IA, toda junta num canvas.**

Cada agente (Claude Code, Codex, OpenCode, Kilo, Qwen Code, Kimi Code, Pi, Grok Build, Antigravity, Freebuff, ZCode ou
um shell) roda no seu terminal, num canvas infinito. Ligue os terminais e eles conversam entre si, dividem tarefas e
entregam o trabalho para você revisar.

![Uma equipe de quatro agentes no canvas do CodingParty, no tema Grafite](docs/imagens/canvas-grafite.png)

## O que ele faz

| | |
|---|---|
| **Equipes** | Equipes prontas (líder, programador, revisor, testador…) ou um plano feito pelo Cérebro, com responsável, dependências e critérios de aceite em cada tarefa. |
| **Execuções** | Tarefas independentes rodam em paralelo; as dependentes recebem o resumo das anteriores. Pause, retome, cancele ou troque o agente. |
| **Entregas conferidas** | Cada entrega de código fica ligada ao commit, com o diff, o teste do projeto numa cópia limpa e a sua aprovação. |
| **Andares** | Cada tarefa pode trabalhar numa git worktree própria, sem um agente pisar no código do outro. No fim, o app combina, testa e integra. |
| **Central de trabalho** | O que espera você, o que travou e o que terminou, de todos os projetos, numa fila só. |
| **Avisos** | Estado exato de cada agente (trabalhando, esperando você, terminou), com notificação, som e a barra de tarefas piscando. |
| **Celular** | Acompanhe e responda os agentes pelo celular, na sua rede. |

## Instalar

1. Baixe o `CodingParty-Setup-<versão>.exe` na [página de versões](https://github.com/barneybots/SpacePart-releases/releases/latest)
   (Windows 10 e 11, 64 bits). A versão portátil (`CodingParty-Portable-<versão>.exe`) roda sem instalar.
2. **Aviso do Windows:** o instalador ainda não tem assinatura digital, então o Windows pode mostrar "O Windows protegeu o
   computador". Clique em **Mais informações** e depois em **Executar assim mesmo**.
3. Siga o instalador. Deixe marcada a página **Ferramentas dos agentes**: na primeira vez que o app abrir, ele confere se o
   Node.js e o Git já estão no computador e instala só o que faltar (o Windows pede permissão de administrador).
   Nas próximas versões, o app avisa e se atualiza com um clique.

## Primeiros passos

1. Na primeira abertura, **Primeiros passos** mostra quais agentes estão instalados. Instale pelo menos um (o botão
   **Instalar** cuida disso) e entre com a sua conta nele: cada agente usa a conta da empresa dele.
2. Crie um workspace no **+** da barra lateral.
3. Clique em **Agente** (ou `Ctrl+Shift+T`), escolha o tipo e a pasta do projeto e escreva a tarefa. Para vários de uma
   vez, use **Equipe pronta**.
4. Ligue dois terminais arrastando de um para o outro: eles passam a trocar mensagens.
5. Aperte **F1** a qualquer momento para ver todos os atalhos.

## Guias

| Guia | O que tem |
|---|---|
| [Canvas e workspaces](docs/guia/canvas.md) | Terminais, notas, grupos, ligações, arquivos, portais, desenhos, modo foco, visual e avisos |
| [Agentes](docs/guia/agentes.md) | Papéis, modelo do Claude, Composer, prompts salvos, segurança, terminais remotos, uso do plano e rotinas |
| [Equipes e execuções](docs/guia/equipes-e-execucoes.md) | Equipes prontas e salvas, partituras, bandas, quadro de tarefas, execução automática e Central |
| [Andares](docs/guia/andares.md) | Git worktrees por tarefa, teste do projeto, revisão cruzada, corrida e integração |
| [Celular](docs/guia/celular.md) | Acesso pelo celular na rede local, permissões por aparelho |
| [Gerador de imagens](docs/guia/gerador-de-imagens.md) | ComfyUI no seu computador, modelos e `spacepart gerar` |
| [Atalhos](docs/guia/atalhos.md) | Todos os atalhos do teclado (no app: **F1**) |
| [Como os agentes conversam](docs/agentes-cli-e-mcp.md) | A CLI `spacepart`, as ferramentas MCP e como cada agente recebe as instruções |
| [Desenvolvimento](docs/desenvolvimento.md) | Rodar do código, testes, gerar o instalador e publicar uma versão |

O que mudou em cada versão está em [`novidades/`](novidades/) e na [página de versões](https://github.com/barneybots/SpacePart-releases/releases).

## Privacidade

O CodingParty não coleta nada: não tem conta, telemetria nem análise de uso. Workspaces, notas, logs e relatórios de queda
ficam no seu computador (`%APPDATA%\CodingParty`). O app só usa a internet para procurar versões novas dele e dos agentes,
e para o que você pedir: sites nos portais, instalar um agente ou baixar o gerador de imagens. Cada agente (Claude Code,
Codex…) segue as regras de privacidade da empresa dele. O acesso pelo celular vem desligado e só funciona na rede local.

## Ajuda

- **Algo deu errado?** Em *Configurações → Sobre*, **Reportar problema** gera um relatório na Área de Trabalho (versão,
  Windows e o fim dos logs). Confira o que tem dentro e mande para [Barney'Dev](https://lowrender.xyz). Nada sai do
  computador sozinho.
- **Nome antigo:** o CodingParty se chamava SpacePart. O comando `spacepart` dos agentes, os arquivos `.spacepart` e o
  repositório de versões continuam com o nome antigo (o comando `codingparty` também funciona).

---

Feito por **Barney'Dev** · [lowrender.xyz](https://lowrender.xyz)
