// Servidor MCP (stdio) do CodingParty: expõe o AgentBus como ferramentas para agentes como o
// Claude Code. Protocolo JSON-RPC 2.0, uma mensagem por linha.
'use strict'

const readline = require('node:readline')
const { request, BusError } = require('./bus-client.cjs')

const SERVER_INFO = { name: 'spacepart', version: '0.2.0' }
const FALLBACK_PROTOCOL = '2025-06-18'

// Descrições e mensagens no idioma do app quando o agente abriu (SPACEPART_LANG, padrão português).
// Os nomes das ferramentas e dos parâmetros não mudam.
const TEXT = {
  pt: {
    progressDesc: "Lê o progresso estruturado dos quadros acessíveis e dos planos preparados por este Cérebro.",
    boardIdOrName: "ID ou nome do quadro.",
    planDesc: "Devolve a proposta editável de um pedido de planejamento feito pelo usuário. Não cria nem executa tarefas.",
    planRequestId: "Identificador do pedido de planejamento recebido.",
    planKey: "Identificador único da tarefa no plano.",
    planAssignee: "Chave do agente na equipe informada no pedido.",
    planDependsOn: "Chaves das tarefas que precisam terminar antes.",
    planCriteria: "Como conferir que a tarefa foi concluída.",
    planRequireGit: "Exige entrega com commit e revisão Git.",
    whoamiDesc: "Mostra seu nome e papel no canvas do CodingParty.",
    listDesc: "Lista os agentes (terminais) e notas ligados a você no canvas. Só eles podem receber suas mensagens.",
    sendDesc: "Envia uma mensagem para outro agente ligado a você. Ela chega como um prompt no terminal dele. Use para delegar tarefas, fazer perguntas ou responder a quem te pediu algo.",
    sendTo: "Nome do agente de destino, como aparece em spacepart_list. Use \"todos\" para todos os ligados a você.",
    sendMessage: "Texto da mensagem.",
    notesDesc: "Lê o conteúdo das notas ligadas a você (plano, decisões, progresso da equipe).",
    noteDesc: "Acrescenta uma linha numa nota ligada a você, para registrar progresso ou decisões.",
    noteText: "Texto a acrescentar.",
    noteName: "Nome da nota, se houver mais de uma ligada.",
    portalDesc: "Usa um portal (página web dentro do canvas) ligado a você, como uma pessoa usaria. \"read\" devolve o texto da página e os elementos interativos numerados; \"click\" e \"type\" usam esses números (ou um trecho do texto do elemento); \"key\" aperta uma tecla; \"open\" navega; \"screenshot\" salva um print.",
    portalName: "Nome do portal, como aparece em spacepart_list.",
    portalTarget: "Para click e type: número do elemento ou trecho do texto dele.",
    portalText: "Para type: texto a digitar.",
    portalKey: "Para key: Enter, Tab, Esc, Backspace, setas…",
    portalUrl: "Para open: endereço.",
    genDesc: "Gera uma imagem num gerador (ComfyUI) ligado a você no canvas. Responde na hora; quando a imagem ficar pronta (pode levar minutos), o caminho do arquivo chega como uma mensagem [CodingParty]. Abra o arquivo para ver o resultado e, se precisar, peça outra versão ajustando o prompt. Escreva o prompt em inglês: os modelos entendem melhor. Escolha o modelo pelo estilo pedido (spacepart_list mostra os modelos e o estilo de cada um): \"anime\" para anime, mangá e personagens de desenho (prompt em tags, ex.: \"1girl, long pink hair, school uniform, smile\"), \"realista\" para fotos e pessoas realistas.",
    genName: "Nome do gerador, como aparece em spacepart_list.",
    genModel: "Modelo: \"anime\", \"realista\" ou o nome (ou parte do nome) do arquivo do modelo. Sem isso, usa o do gerador.",
    genPrompt: "O que a imagem deve mostrar (em inglês, com estilo, luz e composição).",
    genNegative: "O que evitar na imagem (opcional; o gerador já tem um padrão).",
    genWidth: "Largura em pixels (opcional; 512 para modelos SD 1.5, 1024 para SDXL).",
    genHeight: "Altura em pixels (opcional).",
    genSeed: "Semente fixa, para repetir uma imagem com pequenas mudanças (opcional).",
    bandDesc: "Junta agentes ligados a você numa banda: um nó só no canvas, com a lista de quem está trabalhando. Útil para organizar uma equipe grande em grupos (ex.: \"Front\", \"Testes\").",
    bandName: "Nome da banda.",
    bandMembers: "Nomes dos agentes (pelo menos dois).",
    startDesc: "Cria outro agente ao seu lado no canvas, ligado a você (você manda nele), que já começa trabalhando na tarefa. Use para dividir um trabalho grande; depois acompanhe com spacepart_wait_agent. Máximo de 8 rodando por líder.",
    startKind: "Tipo de agente (precisa estar instalado).",
    startTask: "A tarefa, completa e autoexplicativa: o agente novo não sabe nada da sua conversa.",
    startName: "Nome no canvas (opcional).",
    startRole: "Papel (opcional), como Programador, Revisor ou Testador.",
    startFolder: "Pasta onde ele trabalha (opcional; padrão: a sua).",
    waitDesc: "Espera um agente ligado a você terminar o turno, pedir uma resposta (permissão ou pergunta, que só a pessoa responde) ou sair, e devolve o estado e as últimas linhas da tela dele.",
    agentName: "Nome do agente.",
    waitMax: "Tempo máximo de espera (padrão 600, máximo 1800).",
    readDesc: "Mostra o estado e as últimas linhas da tela de um agente ligado a você, sem esperar.",
    readLines: "Quantas linhas (padrão 40, máximo 200).",
    stopDesc: "Encerra um agente que você criou ou em que você manda (ligação de comando). O nó continua no canvas.",
    tasksDesc: "Mostra o quadro de tarefas ligado a você: as etapas do fluxo (com o responsável de cada uma) e as tarefas em cada etapa.",
    boardName: "Nome do quadro, se houver mais de um.",
    createDesc: "Cria uma tarefa no quadro ligado a você. Ela vai sozinha para o responsável da etapa (sem precisar mandar mensagem) e anda pelo fluxo conforme cada um termina; quando chega ao fim, você é avisado.",
    createTitle: "O que fazer, numa frase.",
    createDetail: "Detalhes: onde, como, critérios.",
    createStage: "Etapa inicial (padrão: a primeira com responsável).",
    acceptDesc: "Confirma que você assumiu a tentativa recebida para esta etapa.",
    taskId: "Número da tarefa.",
    acceptAttempt: "Identificador de tentativa recebido na tarefa.",
    boardIdName: "Identificador ou nome do quadro.",
    doneDesc: "Conclui a etapa. Com commit, registra a entrega Git e aguarda aprovação da revisão.",
    doneSummary: "Resumo curto do que foi feito.",
    attemptCurrent: "Use o identificador recebido para a tentativa atual.",
    doneCommit: "Hash completo do commit entregue para revisão.",
    doneBase: "Hash completo da base. Por padrão, usa o primeiro pai do commit.",
    failedDesc: "A tarefa não passou na sua etapa: ela volta (para a etapa configurada ou a anterior) com o motivo.",
    failedReason: "O que falta ou está errado.",
    moveDesc: "Move uma tarefa ainda sem responsável criada por você, ou transfere sua tentativa atual para outro agente com assignTo.",
    moveStage: "Nome da etapa de destino.",
    moveAssignTo: "Nome do agente que passa a cuidar dela.",
    serverInstructions: "Ferramentas para colaborar com outros agentes no canvas do CodingParty. Mensagens de outros agentes chegam como prompts começando com [CodingParty] Mensagem de NOME.",
    invalidJson: "JSON inválido",
    unknownTool: "Ferramenta desconhecida: ",
    unsupported: "Método não suportado: "
  },
  en: {
    progressDesc: "Reads the structured progress of the accessible boards and of the plans prepared by this Brain.",
    boardIdOrName: "ID or name of the board.",
    planDesc: "Returns the editable proposal for a planning request made by the user. Does not create or run tasks.",
    planRequestId: "Identifier of the planning request you received.",
    planKey: "Unique identifier of the task in the plan.",
    planAssignee: "Key of the agent in the team given in the request.",
    planDependsOn: "Keys of the tasks that must finish first.",
    planCriteria: "How to check that the task was completed.",
    planRequireGit: "Requires a delivery with a commit and Git review.",
    whoamiDesc: "Shows your name and role on the CodingParty canvas.",
    listDesc: "Lists the agents (terminals) and notes connected to you on the canvas. Only they can receive your messages.",
    sendDesc: "Sends a message to another agent connected to you. It arrives as a prompt in its terminal. Use it to delegate tasks, ask questions or reply to whoever asked you something.",
    sendTo: "Name of the target agent, as shown in spacepart_list. Use \"all\" for everyone connected to you.",
    sendMessage: "Message text.",
    notesDesc: "Reads the content of the notes connected to you (plan, decisions, team progress).",
    noteDesc: "Appends a line to a note connected to you, to record progress or decisions.",
    noteText: "Text to append.",
    noteName: "Name of the note, if more than one is connected.",
    portalDesc: "Uses a portal (web page inside the canvas) connected to you, the way a person would. \"read\" returns the page text and the numbered interactive elements; \"click\" and \"type\" use those numbers (or a piece of the element text); \"key\" presses a key; \"open\" navigates; \"screenshot\" saves a screenshot.",
    portalName: "Name of the portal, as shown in spacepart_list.",
    portalTarget: "For click and type: element number or a piece of its text.",
    portalText: "For type: text to type.",
    portalKey: "For key: Enter, Tab, Esc, Backspace, arrows…",
    portalUrl: "For open: address.",
    genDesc: "Generates an image in a generator (ComfyUI) connected to you on the canvas. It replies right away; when the image is ready (it may take minutes), the file path arrives as a [CodingParty] message. Open the file to see the result and, if needed, ask for another version by adjusting the prompt. Write the prompt in English: the models understand it better. Pick the model by the requested style (spacepart_list shows the models and the style of each one): \"anime\" for anime, manga and cartoon characters (prompt in tags, e.g. \"1girl, long pink hair, school uniform, smile\"), \"realistic\" for photos and realistic people.",
    genName: "Name of the generator, as shown in spacepart_list.",
    genModel: "Model: \"anime\", \"realistic\" or the name (or part of the name) of the model file. Without it, uses the generator's model.",
    genPrompt: "What the image should show (in English, with style, lighting and composition).",
    genNegative: "What to avoid in the image (optional; the generator already has a default).",
    genWidth: "Width in pixels (optional; 512 for SD 1.5 models, 1024 for SDXL).",
    genHeight: "Height in pixels (optional).",
    genSeed: "Fixed seed, to repeat an image with small changes (optional).",
    bandDesc: "Groups agents connected to you into a band: a single node on the canvas, with the list of who is working. Useful to organize a large team into groups (e.g. \"Front\", \"Tests\").",
    bandName: "Name of the band.",
    bandMembers: "Names of the agents (at least two).",
    startDesc: "Creates another agent next to you on the canvas, connected to you (you command it), that starts working on the task right away. Use it to split a large job; then follow it with spacepart_wait_agent. At most 8 running per lead.",
    startKind: "Kind of agent (must be installed).",
    startTask: "The task, complete and self-explanatory: the new agent knows nothing about your conversation.",
    startName: "Name on the canvas (optional).",
    startRole: "Role (optional), such as Developer, Reviewer or Tester.",
    startFolder: "Folder where it works (optional; default: yours).",
    waitDesc: "Waits for an agent connected to you to finish its turn, ask for an answer (a permission or question only the person can answer) or exit, and returns its state and the last lines of its screen.",
    agentName: "Name of the agent.",
    waitMax: "Maximum wait time (default 600, max 1800).",
    readDesc: "Shows the state and the last lines of the screen of an agent connected to you, without waiting.",
    readLines: "How many lines (default 40, max 200).",
    stopDesc: "Stops an agent you created or that you command (command link). The node stays on the canvas.",
    tasksDesc: "Shows the task board connected to you: the flow stages (with the owner of each one) and the tasks in each stage.",
    boardName: "Name of the board, if there is more than one.",
    createDesc: "Creates a task on the board connected to you. It goes to the stage owner on its own (no message needed) and moves through the flow as each one finishes; when it reaches the end, you are notified.",
    createTitle: "What to do, in one sentence.",
    createDetail: "Details: where, how, criteria.",
    createStage: "Starting stage (default: the first one with an owner).",
    acceptDesc: "Confirms that you took on the attempt received for this stage.",
    taskId: "Task number.",
    acceptAttempt: "Attempt identifier received with the task.",
    boardIdName: "Identifier or name of the board.",
    doneDesc: "Completes the stage. With a commit, records the Git delivery and waits for the review approval.",
    doneSummary: "Short summary of what was done.",
    attemptCurrent: "Use the identifier received for the current attempt.",
    doneCommit: "Full hash of the commit delivered for review.",
    doneBase: "Full hash of the base. By default, uses the commit's first parent.",
    failedDesc: "The task did not pass your stage: it goes back (to the configured stage or the previous one) with the reason.",
    failedReason: "What is missing or wrong.",
    moveDesc: "Moves a task you created that has no owner yet, or hands your current attempt to another agent with assignTo.",
    moveStage: "Name of the target stage.",
    moveAssignTo: "Name of the agent who takes it over.",
    serverInstructions: "Tools to work with other agents on the CodingParty canvas. Messages from other agents arrive as prompts starting with [CodingParty] Message from NAME.",
    invalidJson: "Invalid JSON",
    unknownTool: "Unknown tool: ",
    unsupported: "Unsupported method: "
  }
}
const D = TEXT[process.env.SPACEPART_LANG === 'en' ? 'en' : 'pt']

const TOOLS = [
  {
    name: 'spacepart_execution_progress',
    description: D.progressDesc,
    inputSchema: { type: 'object', properties: { board: { type: 'string', description: D.boardIdOrName } }, additionalProperties: false },
    run: ({ board }) => request('progress', board ? [String(board)] : [])
  },
  {
    name: 'spacepart_plan_propose',
    description: D.planDesc,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        requestId: { type: 'string', description: D.planRequestId },
        steps: {
          type: 'array', minItems: 1, maxItems: 20,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              key: { type: 'string', description: D.planKey },
              title: { type: 'string', maxLength: 140 },
              assignee: { type: 'string', description: D.planAssignee },
              dependsOn: { type: 'array', items: { type: 'string' }, description: D.planDependsOn },
              criteria: { type: 'string', maxLength: 1000, description: D.planCriteria },
              detail: { type: 'string', maxLength: 2000 },
              requireGit: { type: 'boolean', description: D.planRequireGit }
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
    description: D.whoamiDesc,
    inputSchema: { type: 'object', properties: {} },
    run: () => request('whoami', [])
  },
  {
    name: 'spacepart_list',
    description: D.listDesc,
    inputSchema: { type: 'object', properties: {} },
    run: () => request('list', [])
  },
  {
    name: 'spacepart_send',
    description:
      D.sendDesc,
    inputSchema: {
      type: 'object',
      properties: {
        to: {
          type: 'string',
          description: D.sendTo
        },
        message: { type: 'string', description: D.sendMessage }
      },
      required: ['to', 'message']
    },
    run: ({ to, message }) => request('send', [String(to), String(message)])
  },
  {
    name: 'spacepart_read_notes',
    description: D.notesDesc,
    inputSchema: { type: 'object', properties: {} },
    run: () => request('notes', [])
  },
  {
    name: 'spacepart_write_note',
    description: D.noteDesc,
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: D.noteText },
        note: { type: 'string', description: D.noteName }
      },
      required: ['text']
    },
    run: ({ text, note }) => request('note', note ? [String(text), '--para', String(note)] : [String(text)])
  },
  {
    name: 'spacepart_portal',
    description:
      D.portalDesc,
    inputSchema: {
      type: 'object',
      properties: {
        portal: { type: 'string', description: D.portalName },
        action: { type: 'string', enum: ['read', 'click', 'type', 'key', 'open', 'screenshot'] },
        target: { type: 'string', description: D.portalTarget },
        text: { type: 'string', description: D.portalText },
        key: { type: 'string', description: D.portalKey },
        url: { type: 'string', description: D.portalUrl }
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
      D.genDesc,
    inputSchema: {
      type: 'object',
      properties: {
        generator: { type: 'string', description: D.genName },
        model: {
          type: 'string',
          description: D.genModel
        },
        prompt: { type: 'string', description: D.genPrompt },
        negative: { type: 'string', description: D.genNegative },
        width: { type: 'number', description: D.genWidth },
        height: { type: 'number', description: D.genHeight },
        seed: { type: 'number', description: D.genSeed }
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
      D.bandDesc,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: D.bandName },
        members: { type: 'array', items: { type: 'string' }, description: D.bandMembers }
      },
      required: ['name', 'members']
    },
    run: ({ name, members }) => request('banda', [String(name), ...(Array.isArray(members) ? members.map(String) : [])])
  },
  {
    name: 'spacepart_start_agent',
    description:
      D.startDesc,
    inputSchema: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['claude', 'codex', 'opencode', 'kilo', 'qwen', 'kimi', 'pi', 'grok', 'agy', 'freebuff', 'zcode'],
          description: D.startKind
        },
        task: { type: 'string', description: D.startTask },
        name: { type: 'string', description: D.startName },
        role: { type: 'string', description: D.startRole },
        folder: { type: 'string', description: D.startFolder }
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
      D.waitDesc,
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string', description: D.agentName },
        max_seconds: { type: 'number', description: D.waitMax }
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
    description: D.readDesc,
    inputSchema: {
      type: 'object',
      properties: {
        agent: { type: 'string', description: D.agentName },
        lines: { type: 'number', description: D.readLines }
      },
      required: ['agent']
    },
    run: ({ agent, lines }) => request('ler', [String(agent), ...(lines ? ['--linhas', String(lines)] : [])])
  },
  {
    name: 'spacepart_stop_agent',
    description: D.stopDesc,
    inputSchema: { type: 'object', properties: { agent: { type: 'string', description: D.agentName } }, required: ['agent'] },
    run: ({ agent }) => request('parar', [String(agent)])
  },
  {
    name: 'spacepart_tasks',
    description:
      D.tasksDesc,
    inputSchema: { type: 'object', properties: { board: { type: 'string', description: D.boardName } } },
    run: ({ board }) => request('tarefas', board ? ['--quadro', String(board)] : [])
  },
  {
    name: 'spacepart_task_create',
    description:
      D.createDesc,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: D.createTitle },
        detail: { type: 'string', description: D.createDetail },
        stage: { type: 'string', description: D.createStage },
        board: { type: 'string', description: D.boardName }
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
    description: D.acceptDesc,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: D.taskId },
        attempt: { type: 'string', description: D.acceptAttempt },
        board: { type: 'string', description: D.boardIdName }
      },
      required: ['id', 'attempt']
    },
    run: ({ id, attempt, board }) => request('tarefa', [
      'assumir', String(id), '--tentativa', String(attempt), ...(board ? ['--quadro', String(board)] : [])
    ])
  },
  {
    name: 'spacepart_task_done',
    description: D.doneDesc,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: D.taskId },
        summary: { type: 'string', description: D.doneSummary },
        attempt: { type: 'string', description: D.attemptCurrent },
        board: { type: 'string', description: D.boardName },
        commit: { type: 'string', description: D.doneCommit },
        base: { type: 'string', description: D.doneBase }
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
    description: D.failedDesc,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: D.taskId },
        reason: { type: 'string', description: D.failedReason },
        attempt: { type: 'string', description: D.attemptCurrent },
        board: { type: 'string', description: D.boardName }
      },
      required: ['id', 'reason']
    },
    run: ({ id, reason, board, attempt }) =>
      request('tarefa', ['falhou', String(id), String(reason), ...(board ? ['--quadro', String(board)] : []), ...(attempt ? ['--tentativa', String(attempt)] : [])])
  },
  {
    name: 'spacepart_task_move',
    description: D.moveDesc,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: D.taskId },
        stage: { type: 'string', description: D.moveStage },
        assignTo: { type: 'string', description: D.moveAssignTo },
        attempt: { type: 'string', description: D.attemptCurrent },
        board: { type: 'string', description: D.boardName }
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
            D.serverInstructions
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
      if (!tool) return send({ id, error: { code: -32602, message: D.unknownTool + (params && params.name) } })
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
      if (isRequest) send({ id, error: { code: -32601, message: D.unsupported + method } })
  }
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    return send({ id: null, error: { code: -32700, message: D.invalidJson } })
  }
  handle(msg)
})
