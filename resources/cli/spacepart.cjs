#!/usr/bin/env node
// CLI `spacepart`: o jeito de um agente falar com os outros agentes do canvas.
// Roda com o executável do CodingParty em modo Node; fala com o AgentBus pelo named pipe.
'use strict'

const { request } = require('./bus-client.cjs')

const HELP = `spacepart: colabore com outros agentes do canvas CodingParty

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
  spacepart tarefas                     Quadro de tarefas ligado a você: etapas e tarefas
  spacepart tarefa nova "<título>" [--detalhe "<texto>"] [--etapa <etapa>]
                                        Cria uma tarefa; ela vai sozinha para o responsável
  spacepart tarefa assumir <nº> --tentativa <id>  Confirma a etapa recebida
  spacepart plano <id-do-pedido> --arquivo <plano.json>
                                        Propõe o plano pedido (array JSON de tarefas num arquivo;
                                        também aceita o JSON direto como um argumento)
  spacepart tarefa pronta <nº> "<resumo>" [--commit <hash>] [--base <hash>]
                                        Terminou sua etapa: a tarefa segue para a próxima
  spacepart tarefa falhou <nº> "<motivo>"
                                        Não passou: a tarefa volta, com o motivo
  spacepart tarefa mover <nº> <etapa>   Leva a tarefa para uma etapa
  spacepart tarefa passar <nº> <agente> Entrega a tarefa a outro agente
  Use --tentativa <id> nos retornos e --quadro <nome ou id> quando indicado.
  spacepart tarefa ver <nº>             Detalhes e histórico da tarefa
                                        (com mais de um quadro: --quadro <nome>)
  spacepart gerar <gerador> "<prompt>" [--modelo anime|realista|<arquivo>] [--negativo "<texto>"]
                  [--tamanho 512x768] [--seed <nº>] [--passos <nº>]
                                        Gera uma imagem no gerador ligado a você (ComfyUI);
                                        o caminho chega numa mensagem quando ficar pronta.
                                        spacepart list mostra os modelos e o estilo de cada um
  spacepart banda "<nome>" <agente> <agente> [...]
                                        Junta agentes ligados a você num nó só no canvas
  spacepart agente novo <tipo> "<tarefa>" [--nome <nome>] [--papel <papel>] [--pasta <pasta>]
                                        (tipo: claude, codex, opencode, kilo, qwen, kimi, pi, grok, agy, freebuff, zcode)
                                        Cria um agente ao seu lado, ligado a você (você manda nele),
                                        que já começa trabalhando na tarefa
  spacepart esperar <agente> [--max <segundos>]
                                        Espera o agente terminar o turno ou pedir uma resposta
                                        (padrão 600 s, máximo 1800) e mostra o fim da tela dele
  spacepart ler <agente> [--linhas <n>] Estado e últimas linhas da tela de um agente ligado
  spacepart parar <agente>              Encerra um agente que você criou ou em que manda
  spacepart help                        Mostra esta ajuda

Só terminais, notas, portals, quadros e geradores ligados no canvas podem ser usados.`

// Gancho da trava de segurança (PreToolUse do Claude Code): lê o pedido da ferramenta no stdin.
// Comando arriscado espera a pessoa aprovar no CodingParty; bloqueado sai com código 2.
const GUARD_WAIT_MS = 200000

async function guard() {
  const { check } = require('./guard.cjs')
  let input = ''
  for await (const chunk of process.stdin) input += chunk
  let data = {}
  try {
    data = JSON.parse(input)
  } catch {
    return
  }
  const command = (data.tool_input && data.tool_input.command) || ''
  const verdict = check(command, data.cwd)
  if (!verdict) return
  try {
    await request('guard', [JSON.stringify({ ...verdict, command })], GUARD_WAIT_MS)
  } catch (err) {
    process.stderr.write('Bloqueado pela trava de segurança do CodingParty: ' + err.message + '\n')
    process.exitCode = 2
  }
}

// Barra de status do Claude Code: ele manda o estado da sessão no stdin, e o que sai daqui aparece
// no rodapé dele. Os limites do plano vão para um arquivo, de onde o painel de uso lê. Nunca falha:
// um erro aqui só deixaria a barra vazia.
async function statusLine() {
  let input = ''
  for await (const chunk of process.stdin) input += chunk
  let data = {}
  try {
    data = JSON.parse(input)
  } catch {
    return
  }
  const { five_hour, seven_day } = data.rate_limits || {}
  const file = process.env.SPACEPART_LIMITS
  if (file && (five_hour || seven_day)) {
    const { renameSync, writeFileSync } = require('node:fs')
    const tmp = `${file}.${process.pid}.tmp`
    try {
      writeFileSync(tmp, JSON.stringify({ at: Date.now(), five_hour, seven_day }))
      renameSync(tmp, file)
    } catch {
      // outro terminal gravou ao mesmo tempo: a próxima resposta atualiza
    }
  }
  const percent = (value) => `${Math.round(value)}%`
  const parts = []
  const context = data.context_window && data.context_window.used_percentage
  if (typeof context === 'number') parts.push(`contexto ${percent(context)}`)
  if (five_hour && typeof five_hour.used_percentage === 'number') parts.push(`5 h ${percent(five_hour.used_percentage)}`)
  if (seven_day && typeof seven_day.used_percentage === 'number') parts.push(`semana ${percent(seven_day.used_percentage)}`)
  if (parts.length) process.stdout.write(parts.join(' · ') + '\n')
}

// Comandos que demoram: esperar fica até o --max; criar um agente espera a interface
function timeoutFor(cmd, args) {
  if (cmd === 'esperar' || cmd === 'wait') {
    const at = args.indexOf('--max')
    const max = at >= 0 ? Math.min(1800, Math.max(5, Number(args[at + 1]) || 600)) : 600
    return (max + 30) * 1000
  }
  if (cmd === 'agente' || cmd === 'agent') return 30000
  return undefined
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2)
  if (cmd === 'guard') return guard()
  if (cmd === 'status-line') return statusLine()
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    process.stdout.write(HELP + '\n')
    return
  }
  try {
    // Plano num arquivo: no PowerShell 5.1 as aspas de dentro de um JSON passado como argumento somem
    if ((cmd === 'plano' || cmd === 'plan') && (args.includes('--arquivo') || args.includes('--file'))) {
      const at = Math.max(args.indexOf('--arquivo'), args.indexOf('--file'))
      const file = args[at + 1]
      if (!file) throw new Error('informe o caminho do arquivo depois de --arquivo.')
      const text = require('node:fs').readFileSync(file, 'utf8').replace(/^﻿/, '')
      args.splice(at, 2)
      args[1] = text
    }
    process.stdout.write((await request(cmd, args, timeoutFor(cmd, args))) + '\n')
  } catch (err) {
    process.stderr.write('spacepart: ' + err.message + '\n')
    process.exitCode = 1
  }
}

main()
