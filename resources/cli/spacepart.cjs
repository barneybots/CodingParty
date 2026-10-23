#!/usr/bin/env node
// CLI `spacepart`: o jeito de um agente falar com os outros agentes do canvas.
// Roda com o executável do SpacePart em modo Node; fala com o AgentBus pelo named pipe.
'use strict'

const { request } = require('./bus-client.cjs')

const HELP = `spacepart: colabore com outros agentes do canvas SpacePart

Uso:
  spacepart whoami                      Seu nome e papel no canvas
  spacepart list                        Terminais e notas ligados a você
  spacepart send <nome> "<mensagem>"    Envia uma mensagem para um terminal ligado
  spacepart send todos "<mensagem>"     Envia para todos os terminais ligados a você
  spacepart notes                       Lê as notas ligadas a você
  spacepart note "<texto>" [--para <nota>]
                                        Escreve na nota ligada a você
  spacepart portal <portal> ler         Retrato da página: texto e elementos numerados
  spacepart portal <portal> clicar <nº ou texto>
  spacepart portal <portal> digitar <nº ou texto> "<texto>"
  spacepart portal <portal> tecla <Enter | Tab | Esc | ...>
  spacepart portal <portal> abrir <endereço>
  spacepart portal <portal> print       Salva um print da página e mostra o caminho
  spacepart help                        Mostra esta ajuda

Só terminais, notas e portals ligados no canvas podem ser usados.`

async function main() {
  const [cmd, ...args] = process.argv.slice(2)
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    process.stdout.write(HELP + '\n')
    return
  }
  try {
    process.stdout.write((await request(cmd, args)) + '\n')
  } catch (err) {
    process.stderr.write('spacepart: ' + err.message + '\n')
    process.exitCode = 1
  }
}

main()
