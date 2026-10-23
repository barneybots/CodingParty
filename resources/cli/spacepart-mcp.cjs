// Servidor MCP (stdio) do SpacePart: expõe o AgentBus como ferramentas para agentes como o
// Claude Code. Protocolo JSON-RPC 2.0, uma mensagem por linha.
'use strict'

const readline = require('node:readline')
const { request, BusError } = require('./bus-client.cjs')

const SERVER_INFO = { name: 'spacepart', version: '0.2.0' }
const FALLBACK_PROTOCOL = '2025-06-18'

const TOOLS = [
  {
    name: 'spacepart_whoami',
    description: 'Mostra seu nome e papel no canvas do SpacePart.',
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
        to: { type: 'string', description: 'Nome do agente de destino, como aparece em spacepart_list.' },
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
            'Ferramentas para colaborar com outros agentes no canvas do SpacePart. ' +
            'Mensagens de outros agentes chegam como prompts começando com [SpacePart] Mensagem de NOME.'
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
