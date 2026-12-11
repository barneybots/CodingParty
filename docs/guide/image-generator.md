# Gerador de imagens (ComfyUI)

[← Voltar ao README](../../README.md)

Gere imagens no canvas e deixe os agentes pedirem imagens com `spacepart gerar`, tudo no seu computador.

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
