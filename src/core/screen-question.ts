// Perguntas que um agente faz na tela e das quais ele não avisa: confiar na pasta, entrar na conta,
// escolher numa lista. Digitar um pedido por cima responderia a pergunta (o Enter do pedido
// escolheria "não, sair" no Claude Code).

const CHOICE = [/\b(enter|return) to (confirm|continue|select)\b/i, /\besc to (cancel|exit)\b/i]
// Só antes do primeiro pedido: depois, estas palavras podem ser parte de uma resposta
const OPENING = [
  /\btrust\b[^\n]{0,40}\b(folder|files|directory|workspace|contents?)\b/i,
  /\b(sign|log) ?in (with|to)\b/i,
  /\bselect (a )?login method\b/i,
  /\bpaste (the |your )?(code|api key)\b/i
]

const end = (screen: string, lines: number): string => screen.split('\n').slice(-lines).join('\n')

export function isAsking(screen: string, opening: boolean): boolean {
  return CHOICE.some((sign) => sign.test(end(screen, 6))) || (opening && OPENING.some((sign) => sign.test(end(screen, 24))))
}
