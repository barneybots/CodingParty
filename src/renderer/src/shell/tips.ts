import { t, type Key } from '@shared/i18n'
import { commands, nameOfCommand } from './commands'
import { say } from './state'

// Dicas que aparecem uma vez só, quando a pessoa repete a mesma coisa três vezes. Quantas vezes
// cada uma aconteceu fica guardado neste computador.

const TIMES = 3
const STORE = 'cp-dicas'

function counts(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

// true só na terceira vez
export function third(id: string): boolean {
  const all = counts()
  if (all[id] >= TIMES) return false
  all[id] = (all[id] ?? 0) + 1
  localStorage.setItem(STORE, JSON.stringify(all))
  return all[id] === TIMES
}

// Clique num botão que também tem comando (data-cmd): na terceira vez, conta que dá para digitar
export function watchClicks(): () => void {
  const onClick = (e: MouseEvent): void => {
    // detail 0: foi pelo teclado
    const id = e.detail ? (e.target as Element).closest?.<HTMLElement>('[data-cmd]')?.dataset.cmd : undefined
    const command = commands().find((one) => one.id === id)
    if (command && third(`cmd:${id}`)) say(t('con.tip.command' as Key, { name: nameOfCommand(command) }))
  }
  window.addEventListener('click', onClick, true)
  return () => window.removeEventListener('click', onClick, true)
}
