// Servidor MCP (stdio) do CodingParty: expõe o AgentBus como ferramentas para agentes como o
// Claude Code. Protocolo JSON-RPC 2.0, uma mensagem por linha.
'use strict'

const readline = require('node:readline')
const { request, BusError } = require('./bus-client.cjs')

const SERVER_INFO = { name: 'spacepart', version: '0.2.0' }
const FALLBACK_PROTOCOL = '2025-06-18'

const TOOLS = [
  {
    name: 'spacepart_execution_progress',
    description: 'Lê o progresso estruturado dos quadros acessíveis e dos planos preparados por este Cérebro.',
    inputSchema: { type: 'object', properties: { board: { type: 'string', description: 'ID ou nome do quadro.' } }, additionalProperties: false },
    run: ({ board }) => request('progress', board ? [String(board)] : [])
  },
  {
    name: 'spacepart_plan_propose',
    description: 'Devolve a proposta editável de um pedido de planejamento feito pelo usuário. Não cria nem executa tarefas.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        requestId: { type: 'string', description: 'Identificador do pedido de planejamento recebido.' },
        steps: {
          type: 'array', minItems: 1, maxItems: 20,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              key: { type: 'string', description: 'Identificador único da tarefa no plano.' },
              title: { type: 'string', maxLength: 140 },
              assignee: { type: 'string', description: 'Chave do agente na equipe informada no pedido.' },
              dependsOn: { type: 'array', items: { type: 'string' }, description: 'Chaves das tarefas que precisam terminar antes.' },
              criteria: { type: 'string', maxLength: 1000, description: 'Como conferir que a tarefa foi concluída.' },
              detail: { type: 'string', maxLength: 2000 },
              requireGit: { type: 'boolean', description: 'Exige entrega com commit e revisão Git.' }
            },
            required: ['key', 'title', 'assignee', 'dependsOn', 'criteria']
          }
        }
      },
      required: ['requestId', 'steps']
    },
    run: ({ requestId, steps }) => request('plano', [String(requestId), JSON.stringify(steps)])
  },
  {
    name: 'spacepart_whoami',
    description: 'Mostra seu nome e papel no canvas do CodingParty.',
    inputSchema: { type: 'object', properties: {} },
    run: () => request('whoami', [])
  },
  {
    name: 'spacepart_list',
    description: 'Lista os agentes (terminais) e notas ligados a você no canvas. Só eles podem receber suas mensagens.',
    inputSchema: { type: 'object', properties: {} },
    run: () => request('list', [])
  },
  {
    name: 'spacepart_send',
    description:
      'Envia uma mensagem para outro agente ligado a você. Ela chega como um prompt no terminal dele. ' +
      'Use para delegar tarefas, fazer perguntas ou responder a quem te pediu algo.',
    inputSchema: {
      type: 'object',
      properties: {
        to: {
          type: 'string',
          description: 'Nome do agente de destino, como aparece em spacepart_list. Use "todos" para todos os ligados a você.'
        },
        message: { type: 'string', description: 'Texto da mensagem.' }
      },
      required: ['to', 'message']
    },
    run: ({ to, message }) => request('send', [String(to), String(message)])
  },
  {
    name: 'spacepart_read_notes',
    description: 'Lê o conteúdo das notas ligadas a você (plano, decisões, progresso da equipe).',
    inputSchema: { type: 'object', properties: {} },
    run: () => request('notes', [])
  },
  {
    name: 'spacepart_write_note',
    description: 'Acrescenta uma linha numa nota ligada a você, para registrar progresso ou decisões.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Texto a acrescentar.' },
        note: { type: 'string', description: 'Nome da nota, se houver mais de uma ligada.' }
      },
      required: ['text']
    },
    run: ({ text, note }) => request('note', note ? [String(text), '--para', String(note)] : [String(text)])
  },
  {
    name: 'spacepart_portal',
    description:
      'Usa um portal (página web dentro do canvas) ligado a você, como uma pessoa usaria. ' +
      '"read" devolve o texto da página e os elementos interativos numerados; "click" e "type" usam esses ' +
      'números (ou um trecho do texto do elemento); "key" aperta uma tecla; "open" navega; "screenshot" salva um print.',
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string', description: 'Nome do portal, como aparece em spacepart_list.' },
        action: { type: 'string', enum: ['read', 'click', 'type', 'key', 'open', 'screenshot'] },
        target: { type: 'string', description: 'Para click e type: número do elemento ou trecho do texto dele.' },
        text: { type: 'string', description: 'Para type: texto a digitar.' },
        key: { type: 'string', description: 'Para key: Enter, Tab, Esc, Backspace, setas…' },
        url: { type: 'string', description: 'Para open: endereço.' }
      },
      required: ['portal', 'action']
    },
    run: ({ portal, action, target, text, key, url }) => {
      const extra = { click: [target], type: [target, text], key: [key], open: [url] }[action] || []
      return request('portal', [String(portal), String(action), ...extra.filter((x) => x !== undefined).map(String)])
    }
  },
  {
    name: 'spacepart_generate_image',
    description:
      'Gera uma imagem num gerador (ComfyUI) ligado a você no canvas. Responde na hora; quando a imagem ficar pronta ' +
      '(pode levar minutos), o caminho do arquivo chega como uma mensagem [CodingParty]. Abra o arquivo para ver o resultado ' +
      'e, se precisar, peça outra versão ajustando o prompt. Escreva o prompt em inglês: os modelos entendem melhor. ' +
      'Escolha o modelo pelo estilo pedido (spacepart_list mostra os modelos e o estilo de cada um): "anime" para anime, ' +
      'mangá e personagens de desenho (prompt em tags, ex.: "1girl, long pink hair, school uniform, smile"), "realista" ' +
      'para fotos e pessoas realistas.',
    inputSchema: {
      type: 'object',
      properties: {
        generator: { type: 'string', description: 'Nome do gerador, como aparece em spacepart_list.' },
        model: {
          type: 'string',
          description: 'Modelo: "anime", "realista" ou o nome (ou parte do nome) do arquivo do modelo. Sem isso, usa o do gerador.'
        },
        prompt: { type: 'string', description: 'O que a imagem deve mostrar (em inglês, com estilo, luz e composição).' },
        negative: { type: 'string', description: 'O que evitar na imagem (opcional; o gerador já tem um padrão).' },
        width: { type: 'number', description: 'Largura em pixels (opcional; 512 para modelos SD 1.5, 1024 para SDXL).' },
        height: { type: 'number', description: 'Altura em pixels (opcional).' },
        seed: { type: 'number', description: 'Semente fixa, para repetir uma imagem com pequenas mudanças (opcional).' }
      },
      required: ['generator', 'prompt']
    },
    run: ({ generator, prompt, model, negative, width, height, seed }) => {
      const args = [String(generator), String(prompt)]
      if (model) args.push('--modelo', String(model))
      if (negative !== undefined) args.push('--negativo', String(negative))
      if (width && height) args.push('--tamanho', `${Number(width)}x${Number(height)}`)
      if (seed !== undefined) args.push('--seed', String(seed))
      return request('gerar', args)
    }
  },
  {
    name: 'spacepart_band',
    description:
      'Junta agentes ligados a você numa banda: um nó só no canvas, com a lista de quem está trabalhando. ' +
      'Útil para organizar uma equipe grande em grupos (ex.: "Front", "Testes").',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Nome da banda.' },
        members: { type: 'array', items: { type: 'string' }, description: 'Nomes dos agentes (pelo menos dois).' }
      },
      required: ['name', 'members']
    },
    run: ({ name, members }) => request('banda', [String(name), ...(Array.isArray(members) ? members.map(String) : [])])
  },
  {
    name: 'spacepart_start_agent',
    description:
      'Cria outro agente ao seu lado no canvas, ligado a você (você manda nele), que já começa trabalhando na tarefa. ' +
      'Use para dividir um trabalho grande; depois acompanhe com spacepart_wait_agent. Máximo de 8 rodando por líder.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['claude', 'codex', 'opencode', 'kilo', 'qwen', 'kimi', 'pi', 'grok', 'agy', 'freebuff', 'zcode'],
          description: 'Tipo de agente (precisa estar instalado).'
        },
        task: { type: 'string', description: 'A tarefa, completa e autoexplicativa: o agente novo não sabe nada da sua conversa.' },
        name: { type: 'string', description: 'Nome no canvas (opcional).' },
        role: { type: 'string', description: 'Papel (opcional), como Programador, Revisor ou Testador.' },
        folder: { type: 'string', description: 'Pasta onde ele trabalha (opcional; padrão: a sua).' }
      },
      required: ['kind', 'task']
    },
    run: ({ kind, task, name, role, folder }) =>
      request(
        'agente',
        [
          'novo',
          String(kind),
          String(task),
          ...(name ? ['--nome', String(name)] : []),
          ...(role ? ['--papel', String(role)] : []),
          ...(folder ? ['--pasta', String(folder)] : [])
        ],
        30000
      )
  },
  {
    name: 'spacepart_wait_agent',
    description:
      'Espera um agente ligado a você terminar o turno, pedir uma resposta (permissão ou pergunta, que só a pessoa responde) ' +
      'ou sair, e devolve o estado e as últimas linhas da tela dele.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string', description: 'Nome do agente.' },
        max_seconds: { type: 'number', description: 'Tempo máximo de espera (padrão 600, máximo 1800).' }
      },
      required: ['agent']
    },
    run: ({ agent, max_seconds }) => {
      const max = Math.min(1800, Math.max(5, Number(max_seconds) || 600))
      return request('esperar', [String(agent), '--max', String(max)], (max + 30) * 1000)
    }
  },
  {
    name: 'spacepart_read_agent',
    description: 'Mostra o estado e as últimas linhas da tela de um agente ligado a você, sem esperar.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string', description: 'Nome do agente.' },
        lines: { type: 'number', description: 'Quantas linhas (padrão 40, máximo 200).' }
      },
      required: ['agent']
    },
    run: ({ agent, lines }) => request('ler', [String(agent), ...(lines ? ['--linhas', String(lines)] : [])])
  },
  {
    name: 'spacepart_stop_agent',
    description: 'Encerra um agente que você criou ou em que você manda (ligação de comando). O nó continua no canvas.',
    inputSchema: { type: 'object', properties: { agent: { type: 'string', description: 'Nome do agente.' } }, required: ['agent'] },
    run: ({ agent }) => request('parar', [String(agent)])
  },
  {
    name: 'spacepart_tasks',
    description:
      'Mostra o quadro de tarefas ligado a você: as etapas do fluxo (com o responsável de cada uma) e as tarefas em cada etapa.',
    inputSchema: { type: 'object', properties: { board: { type: 'string', description: 'Nome do quadro, se houver mais de um.' } } },
    run: ({ board }) => request('tarefas', board ? ['--quadro', String(board)] : [])
  },
  {
    name: 'spacepart_task_create',
    description:
      'Cria uma tarefa no quadro ligado a você. Ela vai sozinha para o responsável da etapa (sem precisar mandar mensagem) ' +
      'e anda pelo fluxo conforme cada um termina; quando chega ao fim, você é avisado.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'O que fazer, numa frase.' },
        detail: { type: 'string', description: 'Detalhes: onde, como, critérios.' },
        stage: { type: 'string', description: 'Etapa inicial (padrão: a primeira com responsável).' },
        board: { type: 'string', description: 'Nome do quadro, se houver mais de um.' }
      },
      required: ['title']
    },
    run: ({ title, detail, stage, board }) =>
      request('tarefa', [
        'nova',
        String(title),
        ...(detail ? ['--detalhe', String(detail)] : []),
        ...(stage ? ['--etapa', String(stage)] : []),
        ...(board ? ['--quadro', String(board)] : [])
      ])
  },
  {
    name: 'spacepart_task_accept',
    description: 'Confirma que você assumiu a tentativa recebida para esta etapa.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'Número da tarefa.' },
        attempt: { type: 'string', description: 'Identificador de tentativa recebido na tarefa.' },
        board: { type: 'string', description: 'Identificador ou nome do quadro.' }
      },
      required: ['id', 'attempt']
    },
    run: ({ id, attempt, board }) => request('tarefa', [
      'assumir', String(id), '--tentativa', String(attempt), ...(board ? ['--quadro', String(board)] : [])
    ])
  },
  {
    name: 'spacepart_task_done',
    description: 'Conclui a etapa. Com commit, registra a entrega Git e aguarda aprovação da revisão.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'Número da tarefa.' },
        summary: { type: 'string', description: 'Resumo curto do que foi feito.' },
        attempt: { type: 'string', description: 'Use o identificador recebido para a tentativa atual.' },
        board: { type: 'string', description: 'Nome do quadro, se houver mais de um.' },
        commit: { type: 'string', description: 'Hash completo do commit entregue para revisão.' },
        base: { type: 'string', description: 'Hash completo da base. Por padrão, usa o primeiro pai do commit.' }
      },
      required: ['id', 'summary']
    },
    run: ({ id, summary, board, attempt, commit, base }) =>
      request('tarefa', [
        'pronta', String(id), String(summary),
        ...(board ? ['--quadro', String(board)] : []), ...(attempt ? ['--tentativa', String(attempt)] : []),
        ...(commit ? ['--commit', String(commit)] : []), ...(base ? ['--base', String(base)] : [])
      ])
  },
  {
    name: 'spacepart_task_failed',
    description: 'A tarefa não passou na sua etapa: ela volta (para a etapa configurada ou a anterior) com o motivo.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'Número da tarefa.' },
        reason: { type: 'string', description: 'O que falta ou está errado.' },
        attempt: { type: 'string', description: 'Use o identificador recebido para a tentativa atual.' },
        board: { type: 'string', description: 'Nome do quadro, se houver mais de um.' }
      },
      required: ['id', 'reason']
    },
    run: ({ id, reason, board, attempt }) =>
      request('tarefa', ['falhou', String(id), String(reason), ...(board ? ['--quadro', String(board)] : []), ...(attempt ? ['--tentativa', String(attempt)] : [])])
  },
  {
    name: 'spacepart_task_move',
    description: 'Move uma tarefa ainda sem responsável criada por você, ou transfere sua tentativa atual para outro agente com assignTo.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'Número da tarefa.' },
        stage: { type: 'string', description: 'Nome da etapa de destino.' },
        assignTo: { type: 'string', description: 'Nome do agente que passa a cuidar dela.' },
        attempt: { type: 'string', description: 'Use o identificador recebido para a tentativa atual.' },
        board: { type: 'string', description: 'Nome do quadro, se houver mais de um.' }
      },
      required: ['id']
    },
    run: ({ id, stage, assignTo, board, attempt }) => {
      const extra = [...(board ? ['--quadro', String(board)] : []), ...(attempt ? ['--tentativa', String(attempt)] : [])]
      if (assignTo) return request('tarefa', ['passar', String(id), String(assignTo), ...extra])
      return request('tarefa', ['mover', String(id), String(stage ?? ''), ...extra])
    }
  }
]

function send(message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
}

async function handle(msg) {
  const { id, method, params } = msg
  const isRequest = id !== undefined && id !== null

  switch (method) {
    case 'initialize':
      return send({
        id,
        result: {
          protocolVersion: (params && params.protocolVersion) || FALLBACK_PROTOCOL,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
          instructions:
            'Ferramentas para colaborar com outros agentes no canvas do CodingParty. ' +
            'Mensagens de outros agentes chegam como prompts começando com [CodingParty] Mensagem de NOME.'
        }
      })
    case 'ping':
      return send({ id, result: {} })
    case 'tools/list':
      return send({
        id,
        result: { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }
      })
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === (params && params.name))
      if (!tool) return send({ id, error: { code: -32602, message: `Ferramenta desconhecida: ${params && params.name}` } })
      try {
        const text = await tool.run((params && params.arguments) || {})
        return send({ id, result: { content: [{ type: 'text', text }] } })
      } catch (err) {
        const text = err instanceof BusError ? err.message : String(err)
        return send({ id, result: { content: [{ type: 'text', text }], isError: true } })
      }
    }
    default:
      // Notificações (sem id) não têm resposta
      if (isRequest) send({ id, error: { code: -32601, message: `Método não suportado: ${method}` } })
  }
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    return send({ id: null, error: { code: -32700, message: 'JSON inválido' } })
  }
  handle(msg)
})
