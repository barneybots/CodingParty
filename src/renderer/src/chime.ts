import { useWorkspace } from './store/workspace'

// Sons do app, sintetizados (sem arquivo de áudio). O volume e o que toca ficam nas configurações.
let ctx: AudioContext | null = null

export function tone(freq: number, ms: number, delay = 0, strength = 1): void {
  const { volume } = useWorkspace.getState().prefs
  if (!volume) return
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const at = ctx.currentTime + 0.01 + delay
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.linearRampToValueAtTime(volume * 0.24 * strength, at + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + ms / 1000)
    osc.connect(gain).connect(ctx.destination)
    osc.start(at)
    osc.stop(at + ms / 1000)
  } catch {
    // sem áudio no computador: segue sem som
  }
}

// Alguém espera a pessoa (duas notas subindo) ou terminou (uma nota)
export function playChime(kind: 'waiting' | 'done'): void {
  if (kind === 'waiting') {
    tone(660, 180)
    tone(880, 260, 0.14)
  } else tone(520, 280)
}

const extra = (play: () => void) => (): void => {
  if (useWorkspace.getState().prefs.uiSounds) play()
}
export const sound = {
  key: extra(() => tone(1500, 22, 0, 0.3)),
  send: extra(() => tone(740, 80, 0, 0.6)),
  // Ronrom
  pet: extra(() => [180, 210, 180, 210].forEach((freq, i) => tone(freq, 110, i * 0.1, 0.7))),
  party: extra(() => [523, 659, 784, 1047].forEach((freq, i) => tone(freq, 200, i * 0.09)))
}

// Com a janela em segundo plano, é o processo principal que pede o som (ver notifyIdle)
window.spacepart.app.onChime(playChime)
