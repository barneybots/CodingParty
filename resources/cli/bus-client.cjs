// Cliente do AgentBus do CodingParty, usado pela CLI e pelo servidor MCP.
'use strict'

const net = require('node:net')

const TIMEOUT_MS = 10000

// Mensagens no idioma do app quando o agente abriu (SPACEPART_LANG, padrão português)
const TEXT = {
  pt: {
    outside: 'este comando só funciona dentro de um terminal do CodingParty.',
    noAnswer: 'o CodingParty não respondeu.',
    sandbox: 'a área protegida (sandbox) do agente bloqueou a conexão com o CodingParty. ' +
      'Use as ferramentas MCP spacepart_* (por exemplo spacepart_send e spacepart_whoami), que funcionam fora dela.',
    unreachable: 'não foi possível falar com o CodingParty. O app está aberto?',
    invalid: 'resposta inválida do CodingParty.'
  },
  en: {
    outside: 'this command only works inside a CodingParty terminal.',
    noAnswer: 'CodingParty did not respond.',
    sandbox: "the agent's sandbox blocked the connection to CodingParty. " +
      'Use the spacepart_* MCP tools (for example spacepart_send and spacepart_whoami), which work outside it.',
    unreachable: 'could not reach CodingParty. Is the app open?',
    invalid: 'invalid response from CodingParty.'
  }
}
const L = TEXT[process.env.SPACEPART_LANG === 'en' ? 'en' : 'pt']

class BusError extends Error {}

// Envia um comando ao AgentBus e devolve o texto da resposta (ou lança BusError).
function request(cmd, args, timeoutMs = TIMEOUT_MS) {
  const { SPACEPART_BUS: bus, SPACEPART_TOKEN: token, SPACEPART_TERMINAL_ID: from } = process.env
  if (!bus || !token || !from) {
    return Promise.reject(new BusError(L.outside))
  }

  return new Promise((resolve, reject) => {
    const socket = net.connect(bus)
    let response = ''
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new BusError(L.noAnswer))
    }, timeoutMs)

    socket.setEncoding('utf8')
    socket.on('connect', () => socket.write(JSON.stringify({ token, from, cmd, args }) + '\n'))
    socket.on('data', (chunk) => (response += chunk))
    socket.on('error', (err) => {
      clearTimeout(timer)
      // A sandbox do Codex no Windows bloqueia a conexão com o app (EPERM); com o app fechado o erro é ENOENT.
      if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
        return reject(new BusError(L.sandbox))
      }
      reject(new BusError(L.unreachable))
    })
    socket.on('end', () => {
      clearTimeout(timer)
      let reply
      try {
        reply = JSON.parse(response)
      } catch {
        return reject(new BusError(L.invalid))
      }
      if (reply.ok) resolve(reply.output)
      else reject(new BusError(reply.error))
    })
  })
}

module.exports = { request, BusError }
