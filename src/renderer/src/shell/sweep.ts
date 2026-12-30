import { motionOn } from '../motion'
import { TIME } from './feel'

// Troca de tema: uma faixa desce, e as cores mudam enquanto ela cobre a tela
let running: Animation | undefined
export function sweep(change: () => void, visible = true): void {
  const band = document.querySelector<HTMLElement>('.cp-sweep')
  if (!band || !visible || !motionOn()) return change()
  running?.cancel()
  band.style.visibility = 'visible'
  running = band.animate([{ transform: 'translateY(-100%)' }, { transform: 'none', offset: 0.5 }, { transform: 'translateY(100%)' }], { duration: TIME.slow })
  const mine = running
  setTimeout(change, TIME.slow / 2)
  setTimeout(() => {
    if (running === mine) band.style.visibility = 'hidden'
  }, TIME.slow)
}
