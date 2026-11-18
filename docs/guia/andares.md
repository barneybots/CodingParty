# Andares (git worktree)

[← Voltar ao README](../../README.md)

Cada andar é uma cópia isolada do projeto numa git worktree, com a própria branch e os próprios terminais. Os agentes trabalham ali sem mexer no código dos outros.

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
