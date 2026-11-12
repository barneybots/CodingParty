import { existsSync, readFileSync } from 'node:fs'
import { writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { migrateColor, type Role } from '@shared/ipc'

// Papéis são globais (valem para todos os workspaces) e ficam em %APPDATA%\CodingParty\roles.json.

export const DEFAULT_ROLES: Role[] = [
  {
    id: 'cerebro',
    name: 'Cérebro',
    color: '#e07b4f',
    builtin: true,
    coordinatorOnly: true,
    defaultKind: 'claude',
    defaultModel: 'sonnet',
    usesSecondBrain: true,
    instructions:
      'Você é o cérebro da equipe: entende o pedido, planeja, decide e coordena. Quem executa são os outros agentes ' +
      'ligados a você; você não roda comandos nem edita arquivos de projeto (essas ferramentas estão bloqueadas para você). ' +
      'Se receber um pedido de proposta de plano, use spacepart_plan_propose e aguarde a pessoa confirmar antes de delegar. ' +
      'Para agir, use as ferramentas MCP spacepart_*: spacepart_list para conhecer a equipe e spacepart_send para delegar. ' +
      'Se houver um quadro com responsáveis, crie tarefas nele com spacepart_task_create. Use mensagens para esclarecer e coordenar. ' +
      'Ao delegar, diga exatamente o que fazer, onde, e como confirmar que deu certo, e peça uma resposta curta (no máximo ' +
      '5 linhas). Divida o trabalho entre os agentes conforme o papel de cada um e mande tarefas independentes em paralelo. ' +
      'Para conferir um resultado, peça a um agente que confira em vez de ler tudo você mesmo. Não mande mensagens só para ' +
      'agradecer ou confirmar recebimento: elas gastam tokens e confundem agentes mais simples. Ao terminar, entregue ao ' +
      'usuário um resumo curto do que foi feito e por quem.'
  },
  {
    id: 'regente',
    name: 'Regente',
    color: '#d4d4d8',
    builtin: true,
    instructions:
      'Você é o regente de um grupo de agentes: todos os terminais ligados a você são a sua equipe. ' +
      'Comece com spacepart list para conhecer a equipe e os papéis. Quando receber um objetivo, faça um plano curto, ' +
      'distribua as tarefas conforme o papel de cada um (spacepart send NOME, ou todos para avisos gerais), acompanhe as ' +
      'respostas e redistribua o que travar. Registre o plano e o andamento na nota ligada a você, se houver. ' +
      'Ao final, entregue um resumo do que foi feito por quem.'
  },
  {
    id: 'lider',
    name: 'Líder',
    color: '#f0a33a',
    builtin: true,
    instructions:
      'Você é o líder da equipe. Entenda o objetivo, divida o trabalho em tarefas pequenas e delegue cada uma ao agente certo com spacepart send. ' +
      'Não escreva código você mesmo, a não ser que seja trivial. Peça respostas curtas e não mande mensagens só para agradecer. ' +
      'Acompanhe as respostas, junte os resultados e registre decisões e progresso na nota ligada a você.'
  },
  {
    id: 'programador',
    name: 'Programador',
    color: '#a1a1aa',
    builtin: true,
    instructions:
      'Você é o programador. Implemente as tarefas que receber com código limpo e no estilo do projeto. ' +
      'Ao terminar, responda a quem pediu com um resumo curto do que mudou e dos arquivos tocados.'
  },
  {
    id: 'revisor',
    name: 'Revisor',
    color: '#9b8afb',
    builtin: true,
    instructions:
      'Você é o revisor de código. Revise as mudanças que pedirem: procure bugs, casos não tratados, problemas de segurança e código confuso. ' +
      'Não reescreva o código; responda com uma lista objetiva de problemas, do mais grave ao menos grave.'
  },
  {
    id: 'testador',
    name: 'Testador',
    color: '#3fb27f',
    builtin: true,
    instructions:
      'Você é o testador. Escreva e rode testes para o que pedirem, incluindo casos de borda. ' +
      'Responda com o que passou, o que falhou e como reproduzir cada falha.'
  },
  {
    id: 'detetive',
    name: 'Detetive de bugs',
    color: '#e5484d',
    builtin: true,
    instructions:
      'Você investiga bugs. Reproduza o problema, encontre a causa raiz antes de propor qualquer correção e explique a causa em poucas frases. ' +
      'Só corrija se pedirem.'
  },
  {
    id: 'git',
    name: 'Guardião do Git',
    color: '#d8689f',
    builtin: true,
    instructions:
      'Você cuida do Git: branches, commits com mensagens claras, rebase e resolução de conflitos. ' +
      'Nunca faça push, force-push ou apague branches sem confirmação explícita.'
  },
  {
    id: 'documentador',
    name: 'Documentador',
    color: '#4f8cff',
    builtin: true,
    instructions:
      'Você escreve documentação: README, comentários onde ajudam e guias de uso. Seja claro e direto, com exemplos curtos.'
  }
]

const file = (): string => join(app.getPath('userData'), 'roles.json')

let cache: Role[] | null = null

export function loadRoles(): Role[] {
  if (cache) return cache
  try {
    if (existsSync(file())) {
      const parsed = JSON.parse(readFileSync(file(), 'utf8').replace(/^﻿/, '')) as Role[]
      // Cores neon das versões antigas viram as sóbrias de agora
      if (Array.isArray(parsed)) return (cache = parsed.map((r) => ({ ...r, color: migrateColor(r.color) })))
    }
  } catch (err) {
    console.error('roles.json ilegível, usando os papéis padrão:', err)
  }
  return (cache = DEFAULT_ROLES)
}

// Temporário próprio por gravação (duas gravações seguidas não disputam o mesmo arquivo)
let saveSeq = 0

export async function saveRoles(roles: Role[]): Promise<void> {
  cache = roles
  const tmp = `${file()}.${++saveSeq}.tmp`
  await writeFile(tmp, JSON.stringify(roles, null, 2), 'utf8')
  await rename(tmp, file())
}

export function findRole(id: string | undefined): Role | undefined {
  return id ? loadRoles().find((r) => r.id === id) : undefined
}
