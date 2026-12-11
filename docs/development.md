# Desenvolvimento

[← Voltar ao README](../README.md)

Como rodar o CodingParty do código, testar, gerar o instalador e publicar uma versão.

Antes se chamava SpacePart: o comando `spacepart` dos agentes, os arquivos `.spacepart` e a pasta de dados continuam com o
nome antigo (o comando `codingparty` também funciona). Os agentes trocam mensagens pela CLI `spacepart` ou por ferramentas MCP.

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
| `npm run verificar` | Verificação de ponta a ponta (96 itens) no app de desenvolvimento |
| `node tests/e2e/prints.mjs` | Prints do visual (temas, cartões, configurações) num perfil separado, só com shells |

### Verificação automática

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
  continua privado). Com versão nova, abre a tela de atualização (`src/main/update-window.ts`, nas cores do tema) com o que mudou
  separado em Novidades e Correções, e oferece **Atualizar agora** (baixa só a diferença, com o andamento na mesma tela,
  instala sem perguntar nada e reabre) ou **Depois**. Sem internet, abre normal.
  *Configurações → Sobre* procura de novo. A versão portátil não se atualiza sozinha: só avisa e leva à página.
- **Publicar uma versão:** suba a versão no `package.json`, escreva o que mudou em `novidades/v<versão>.md`, separado em `## Novidades` e `## Correções` (aparece
  na pergunta de atualização), faça commit e crie a tag igual (`git tag v0.2.0` e `git push --tags`). O workflow *Publicar versão* (`.github/workflows/publicar.yml`) monta no Windows e sobe para o
  repositório de versões; ele precisa do segredo `RELEASES_TOKEN` (token com escrita em *Contents* no
  SpacePart-releases). A versão sobe como rascunho e só é publicada no fim, com todos os arquivos. Para publicar do
  seu PC: `GH_TOKEN=<token> npm run publicar` e depois
  `gh release edit v<versão> --repo barneybots/SpacePart-releases --draft=false --latest`.
- **Testar sem publicar:** `SPACEPART_UPDATE_URL=<pasta com um latest.yml>` faz o app conferir ali (vale também no
  `npm run dev`), e `SPACEPART_UPDATE_ANSWER=depois|agora` responde a pergunta sozinho.
- **Node.js e Git pelo instalador:** a página *Ferramentas dos agentes* do instalador (`build/installer.nsh`) grava
  `FerramentasAgentes=1` em `HKCUSoftwareSpacePart`. No primeiro início o app lê e apaga a marca
  (`takeToolsPending` em `src/main/setup-runner.ts`), confere o que já existe e instala só o que falta: pelo winget e,
  sem ele ou se falhar, pelo instalador oficial (nodejs.org e o GitHub do Git para Windows), com a saída na janela de
  instalação. Com os dois instalados, nada roda.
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

## Testes da execução automática

Para conferir a Regência, o pedido direto, os rascunhos e o plano paralelo com agentes simulados,
execute o build e depois rode o teste no Windows:

```bash
npm run build
node tests/e2e/regencia.mjs
```

O teste de isolamento e integração usa um repositório temporário real. Rode
`node --test tests/execution-git.test.mjs`. A fila global e as permissões de celular têm regressões em
`node --test tests/work-center.test.mjs`.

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
