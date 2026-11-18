// Som de aviso do app, sintetizado (sem arquivo de áudio): duas notas suaves subindo quando um
// agente espera você e uma nota só quando ele termina. Volume baixo, cerca de meio segundo.
let ctx: AudioContext | null = null

export function playChime(kind: 'waiting' | 'done'): void {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const notes = kind === 'waiting' ? [659.25, 880] : [784]
    const start = ctx.currentTime + 0.02
    notes.forEach((freq, i) => {
      const at = start + i * 0.14
      const osc = ctx!.createOscillator()
      const gain = ctx!.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(0.12, at + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.42)
      osc.connect(gain).connect(ctx!.destination)
      osc.start(at)
      osc.stop(at + 0.45)
    })
  } catch {
    // sem áudio no computador: segue sem som
  }
}

// O processo principal pede o som (ver notifyIdle em main/index.ts)
window.spacepart.app.onChime(playChime)
