# SpacePart

Canvas infinito para orquestrar agentes de IA (Claude Code, Codex, OpenCode, shell), cada um no seu terminal.
Ligue os terminais no canvas e os agentes trocam mensagens entre si, pela CLI `spacepart` ou por ferramentas MCP.

## Rodar

```bash
npm install
npm run dev
```

## Comandos de desenvolvimento

| Comando | O que faz |
|---|---|
| `npm run dev` | Abre o app com recarregamento automático |
| `npm run typecheck` | Checa os tipos (main, preload e renderer) |
| `npm run icon` | Gera `build/icon.png` e `build/icon.ico` |
| `npm run dist` | Gera o instalador e a versão portátil em `dist/` |

## Usando

- **Novo agente:** botão `+ Agente`, `Ctrl+Shift+T` ou botão direito no canvas. Escolha nome, tipo, papel e pasta.
- **Nota:** `+ Nota`, `Ctrl+Shift+N` ou botão direito no canvas.
- **Grupo:** `+ Grupo`, ou selecione nós e aperte `Ctrl+Shift+G`. Arrastar o título do grupo leva junto tudo que está dentro.
- **Ligar:** passe o mouse num nó e arraste um dos pontos das bordas até outro nó.
  Só terminais ligados conversam; um terminal ligado a uma nota pode ler e escrever nela.
- **Renomear:** duplo clique no título. **Apagar:** `×` no cabeçalho, ou selecione e aperte `Delete`.
- **Zoom 100% no nó:** duplo clique no cabeçalho ou `Ctrl+Shift+1`. O terminal fica nítido e a seleção de texto, precisa.

### Papéis

Instruções reutilizáveis (Líder, Programador, Revisor, Testador, Detetive de bugs, Guardião do Git, Documentador,
ou os seus). Escolha o papel ao criar o agente ou clicando na etiqueta do papel no cabeçalho do terminal.
O papel entra nas instruções do agente quando ele inicia; ao trocar o papel de um agente rodando, reinicie-o (↻).
Edite os papéis em *Comandos → Gerenciar papéis*. Eles valem para todos os workspaces.

### Prompt Composer

`Ctrl+Shift+Espaço` ou o botão ✎ do terminal. Um editor maior para escrever prompts:
`@` cita outros agentes e notas (o conteúdo da nota citada vai junto), imagens coladas com `Ctrl+V` viram arquivos
que o agente consegue abrir, e cada terminal guarda o próprio rascunho. `Ctrl+Enter` envia.

### Workspaces

Clique no nome do workspace na barra de título para trocar, criar, renomear ou apagar.
`Ctrl+Shift+PageUp` / `PageDown` alternam entre eles. Os terminais de um workspace continuam rodando enquanto
você está em outro, e ao voltar o terminal mostra tudo o que aconteceu.

### Avisos

O ponto no cabeçalho mostra o estado do agente: ciano pulsando = trabalhando, verde = parado.
Quando um agente trabalha e para enquanto você está olhando outra coisa, ele fica âmbar, a barra de título mostra
"esperando você" e, se o app estiver em segundo plano, o Windows mostra uma notificação. `Ctrl+Shift+A` vai até ele.

### Atalhos

| Atalho | Ação |
|---|---|
| `Ctrl+Shift+P` (ou `Ctrl+K` fora dos terminais) | Paleta de comandos |
| `Ctrl+Shift+T` | Novo agente |
| `Ctrl+Shift+N` | Nova nota |
| `Ctrl+Shift+G` | Agrupar seleção |
| `Ctrl+Shift+Espaço` | Prompt Composer |
| `Ctrl+Shift+A` | Ir para o agente que está esperando |
| `Ctrl+Shift+PageUp` / `PageDown` | Workspace anterior / próximo |
| `Ctrl+Shift+0` | Visão geral |
| `Ctrl+Shift+1` | Zoom 100% no nó atual |

Os workspaces ficam em `%APPDATA%\SpacePart\workspaces\` e os papéis em `%APPDATA%\SpacePart\roles.json`.

## Como os agentes conversam

### CLI `spacepart`

Disponível dentro de qualquer terminal do app (PowerShell e Git Bash):

```
spacepart whoami                       seu nome e papel no canvas
spacepart list                         terminais e notas ligados a você
spacepart send <nome> "<mensagem>"     envia para um terminal ligado
spacepart notes                        lê as notas ligadas
spacepart note "<texto>" [--para <nota>]   escreve na nota ligada
```

### Ferramentas MCP

O Claude Code abre com o servidor MCP `spacepart` configurado, com as mesmas ações como ferramentas nativas:
`spacepart_whoami`, `spacepart_list`, `spacepart_send`, `spacepart_read_notes` e `spacepart_write_note`.
Na primeira vez, o Claude Code pede sua permissão para usar cada ferramenta.

### Como cada agente recebe as instruções

- **Claude Code:** instruções do SpacePart e do papel via `--append-system-prompt`, MCP via `--mcp-config`.
- **Codex e OpenCode:** as instruções são enviadas como primeira mensagem quando o agente fica pronto.
- Para um **agente**, uma mensagem chega como prompt:
  `[SpacePart] Mensagem de Lead (Líder) (responda com: spacepart send Lead "<resposta>"): ...`
- Para um **shell**, a mensagem é digitada e executada como comando (uma linha por comando).
- No Windows PowerShell 5.1, aspas duplas *dentro* de aspas simples somem ao chamar programas externos
  (limitação do próprio PowerShell). O Claude Code usa Bash e não é afetado.

## Estrutura

```
src/main/          processo principal
  pty-manager      um processo de terminal (node-pty) por nó, histórico e detecção de trabalho
  bus              AgentBus: servidor local (named pipe) que roteia as mensagens
  cli-setup        instala o comando spacepart e a configuração MCP
  roles            papéis padrão e roles.json
  workspace-store  leitura e gravação dos workspaces
src/preload/       API segura exposta ao React (window.spacepart)
src/renderer/      interface React
  canvas/          canvas (React Flow), nós, grupos, ligações neon, barra, paleta, atalhos
  composer/        Prompt Composer e menções
  dialogs/         gerenciador de papéis
  components/      logo e seletor de workspace
  store/           estado (Zustand), salvamento automático, troca de workspace
  terminal/        xterm.js e tema do terminal
src/shared/        tipos e canais IPC usados pelos dois lados
resources/cli/     CLI spacepart, servidor MCP e o cliente do bus usado pelos dois
scripts/           gerador do ícone
```

O visual sai dos tokens em `src/renderer/src/styles/theme.css`.

## Roadmap

- [x] **Fase 0:** projeto, terminal real, tema escuro neon, ícone, instalador
- [x] **Fase 1:** canvas infinito, vários terminais, ligações, AgentBus + CLI, notas, workspace salvo
- [x] **Fase 2:** papéis, Prompt Composer, vários workspaces, grupos, paleta de comandos, avisos, MCP
- [ ] **Fase 3:** portals, worktrees, orquestrador, chat view, WSL/SSH/Docker
