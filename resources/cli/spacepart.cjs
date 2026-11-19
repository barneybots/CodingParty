#!/usr/bin/env node
// CLI `spacepart`: o jeito de um agente falar com os outros agentes do canvas.
// Roda com o executável do CodingParty em modo Node; fala com o AgentBus pelo named pipe.
'use strict'

const { request } = require('./bus-client.cjs')

// Textos no idioma do app quando o agente abriu (SPACEPART_LANG, padrão português).
// Os comandos e opções em português continuam valendo nos dois idiomas.
const TEXT = {
  pt: {
    help: `spacepart: colabore com outros agentes do canvas CodingParty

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

Só terminais, notas, portals, quadros e geradores ligados no canvas podem ser usados.`,
    blocked: 'Bloqueado pela trava de segurança do CodingParty: ',
    context: 'contexto',
    week: 'semana',
    noFile: 'informe o caminho do arquivo depois de --arquivo.'
  },
  en: {
    help: `spacepart: work with other agents on the CodingParty canvas

Usage:
  spacepart whoami                      Your name and role on the canvas
  spacepart list                        Terminals and notes connected to you
  spacepart send <name> "<message>"     Sends a message to a connected terminal
  spacepart send all "<message>"        Sends to every terminal connected to you
  spacepart notes                       Reads the notes connected to you
  spacepart note "<text>" [--to <note>]
                                        Writes to the note connected to you
  spacepart portal <portal> read        Snapshot of the page: text and numbered elements
  spacepart portal <portal> click <no. or text>
  spacepart portal <portal> type <no. or text> "<text>"
  spacepart portal <portal> key <Enter | Tab | Esc | ...>
  spacepart portal <portal> open <address>
  spacepart portal <portal> screenshot  Saves a screenshot of the page and shows the path
  spacepart tasks                       Task board connected to you: stages and tasks
  spacepart task new "<title>" [--detalhe "<text>"] [--etapa <stage>]
                                        Creates a task; it goes to the owner on its own
  spacepart task accept <no.> --tentativa <id>  Confirms the stage you received
  spacepart plan <request-id> --file <plan.json>
                                        Proposes the requested plan (JSON array of tasks in a file;
                                        the JSON can also be passed directly as one argument)
  spacepart task done <no.> "<summary>" [--commit <hash>] [--base <hash>]
                                        Finished your stage: the task moves on to the next one
  spacepart task fail <no.> "<reason>"
                                        Did not pass: the task goes back, with the reason
  spacepart task move <no.> <stage>     Moves the task to a stage
  spacepart task assign <no.> <agent>   Hands the task to another agent
  Use --tentativa <id> on replies and --quadro <name or id> when told to.
  spacepart task show <no.>             Task details and history
                                        (with more than one board: --quadro <name>)
  spacepart generate <generator> "<prompt>" [--modelo anime|realistic|<file>] [--negativo "<text>"]
                  [--tamanho 512x768] [--seed <no.>] [--passos <no.>]
                                        Generates an image in the generator connected to you (ComfyUI);
                                        the path arrives in a message when it is ready.
                                        spacepart list shows the models and the style of each one
  spacepart band "<name>" <agent> <agent> [...]
                                        Groups agents connected to you into one node on the canvas
  spacepart agent new <kind> "<task>" [--name <name>] [--role <role>] [--cwd <folder>]
                                        (kind: claude, codex, opencode, kilo, qwen, kimi, pi, grok, agy, freebuff, zcode)
                                        Creates an agent next to you, connected to you (you command it),
                                        that starts working on the task right away
  spacepart wait <agent> [--max <seconds>]
                                        Waits for the agent to finish its turn or ask for an answer
                                        (default 600 s, max 1800) and shows the end of its screen
  spacepart read <agent> [--lines <n>]  State and last lines of the screen of a connected agent
  spacepart stop <agent>                Stops an agent you created or that you command
  spacepart help                        Shows this help

Only terminals, notes, portals, boards and generators connected on the canvas can be used.`,
    blocked: 'Blocked by the CodingParty safety guard: ',
    context: 'context',
    week: 'week',
    noFile: 'give the file path after --file.'
  }
}
const L = TEXT[process.env.SPACEPART_LANG === 'en' ? 'en' : 'pt']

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
    process.stderr.write(L.blocked + err.message + '\n')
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
  if (typeof context === 'number') parts.push(`${L.context} ${percent(context)}`)
  if (five_hour && typeof five_hour.used_percentage === 'number') parts.push(`5 h ${percent(five_hour.used_percentage)}`)
  if (seven_day && typeof seven_day.used_percentage === 'number') parts.push(`${L.week} ${percent(seven_day.used_percentage)}`)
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
    process.stdout.write(L.help + '\n')
    return
  }
  try {
    // Plano num arquivo: no PowerShell 5.1 as aspas de dentro de um JSON passado como argumento somem
    if ((cmd === 'plano' || cmd === 'plan') && (args.includes('--arquivo') || args.includes('--file'))) {
      const at = Math.max(args.indexOf('--arquivo'), args.indexOf('--file'))
      const file = args[at + 1]
      if (!file) throw new Error(L.noFile)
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
