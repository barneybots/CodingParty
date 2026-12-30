import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { motionOn } from '../motion'

// Animações do console. Tudo passa por aqui: com as animações desligadas (no app ou no Windows),
// cada coisa aparece direto no estado final. A ação nunca espera a animação terminar.

export const TIME = { quick: 120, short: 160, base: 220, slow: 380 } as const
const OUT = 'cubic-bezier(0.16, 1, 0.3, 1)'

export function anim(el: Element | null | undefined, frames: Keyframe[], ms: number = TIME.base, options: KeyframeAnimationOptions = {}): Animation | null {
  return el && motionOn() ? el.animate(frames, { duration: ms, easing: OUT, ...options }) : null
}

export const arrive = (el: Element | null | undefined, ms: number = TIME.short, delay = 0): Animation | null =>
  anim(el, [{ transform: 'translateY(10px)', opacity: 0 }, { transform: 'none', opacity: 1 }], ms, { delay, fill: 'backwards' })

export const shake = (el: Element | null | undefined): Animation | null =>
  anim(el, [0, -6, 5, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })), TIME.short, { easing: 'linear' })

// Pisca duas vezes e para
export const call = (el: Element | null | undefined): Animation | null =>
  anim(el, [{ opacity: 1 }, { opacity: 0.2 }, { opacity: 1 }], TIME.slow, { iterations: 2 })

// Chega uma vez, ao montar
export function useArrive<T extends Element>(ms?: number, delay?: number): RefObject<T | null> {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    arrive(ref.current, ms, delay)
  }, [ms, delay])
  return ref
}

// A tela "desliga" numa linha, como uma TV antiga. Volta sozinha: a janela pode só ter ido para a bandeja
export function turnOff(): void {
  anim(document.querySelector('.cp-app'), [
    { transform: 'none', opacity: 1 },
    { transform: 'scaleY(0.004)', opacity: 1, offset: 0.32 },
    { transform: 'scale(0, 0.004)', opacity: 0, offset: 0.44 },
    { transform: 'scale(0, 0.004)', opacity: 0 }
  ], 500, { easing: 'ease-in' })
}

// O número anda até o valor novo em vez de pular
export function useCount(value: number): number {
  const [shown, setShown] = useState(value)
  const now = useRef(value)
  useEffect(() => {
    const from = now.current
    const start = performance.now()
    let frame = 0
    const step = (at: number): void => {
      const part = motionOn() && !document.hidden ? Math.min(1, Math.max(0, at - start) / TIME.slow) : 1
      setShown((now.current = from + (value - from) * part))
      if (part < 1) frame = requestAnimationFrame(step)
    }
    if (from !== value) step(document.hidden ? Infinity : start)
    return () => cancelAnimationFrame(frame)
  }, [value])
  return shown
}

// O que saiu da lista é riscado e some no lugar em que estava
function fade(box: HTMLElement, el: HTMLElement, at: DOMRect): void {
  const base = box.getBoundingClientRect()
  const ghost = el.cloneNode(true) as HTMLElement
  ghost.classList.add('cp-gone')
  ghost.inert = true
  ghost.setAttribute('aria-hidden', 'true')
  ghost.style.cssText = `left:${at.left - base.left + box.scrollLeft}px;top:${at.top - base.top + box.scrollTop}px;width:${at.width}px;height:${at.height}px`
  box.append(ghost)
  const run = anim(ghost, [{ transform: 'none', opacity: 0.8 }, { transform: 'scaleY(0)', opacity: 0 }])
  if (run) run.onfinish = run.oncancel = () => ghost.remove()
  else ghost.remove()
}

// Peças que mudam de lugar deslizam até o lugar novo. `key` diz quando conferir.
export function useSlide<T extends HTMLElement>(selector: string, key: unknown): RefObject<T | null> {
  const ref = useRef<T>(null)
  const places = useRef(new Map<string, DOMRect>())
  const pieces = useRef(new Map<string, HTMLElement>())
  useLayoutEffect(() => {
    const next = new Map<string, DOMRect>()
    const shown = new Map<string, HTMLElement>()
    for (const el of ref.current?.querySelectorAll<HTMLElement>(`${selector}:not(.cp-gone)`) ?? []) {
      const id = el.dataset.id
      if (!id) continue
      const now = el.getBoundingClientRect()
      const before = places.current.get(id)
      next.set(id, now)
      shown.set(id, el)
      if (!before) {
        if (places.current.size) arrive(el, TIME.base)
        continue
      }
      const [x, y] = [before.left - now.left, before.top - now.top]
      if (Math.abs(x) > 1 || Math.abs(y) > 1) anim(el, [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }])
    }
    const gone = [...pieces.current.keys()].filter((id) => !shown.has(id))
    // Uma só, e as outras continuam aqui: foi removida (e não uma troca de quadro ou de filtro)
    const [last] = gone
    const left = pieces.current.get(last)
    if (ref.current && left && gone.length === 1 && shown.size === pieces.current.size - 1 && !left.matches('.cp-term') && motionOn()) fade(ref.current, left, places.current.get(last)!)
    places.current = next
    pieces.current = shown
  }, [selector, key])
  return ref
}

// Texto do app aparece como se fosse digitado, em no máximo 400 ms. O leitor de tela recebe a
// frase inteira de uma vez.
export function useTyped(text: string, on = true): RefObject<HTMLSpanElement | null> {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.textContent = text
    if (!on || !motionOn()) return
    const total = Math.min(400, text.length * 8)
    const start = performance.now()
    let frame = 0
    const step = (now: number): void => {
      const n = Math.ceil(text.length * Math.min(1, Math.max(0, now - start) / total))
      el.textContent = text.slice(0, n)
      if (n < text.length) frame = requestAnimationFrame(step)
    }
    el.textContent = ''
    frame = requestAnimationFrame(step)
    return () => {
      cancelAnimationFrame(frame)
      el.textContent = text
    }
  }, [text, on])
  return ref
}

// A moldura se desenha pelos quatro lados
export function drawFrame(el: HTMLElement | null | undefined): void {
  if (!el || !motionOn()) return
  const sides: [string, string, string][] = [
    ['top:0;left:0;right:0;height:1px', 'scaleX', 'left'],
    ['top:0;right:0;bottom:0;width:1px', 'scaleY', 'top'],
    ['bottom:0;left:0;right:0;height:1px', 'scaleX', 'right'],
    ['top:0;left:0;bottom:0;width:1px', 'scaleY', 'bottom']
  ]
  const cover = document.createElement('div')
  cover.className = 'cp-outline'
  for (const [css, scale, origin] of sides) {
    const side = document.createElement('i')
    side.style.cssText = `${css};transform-origin:${origin}`
    cover.append(side)
    anim(side, [{ transform: `${scale}(0)` }, { transform: `${scale}(1)` }])
  }
  el.append(cover)
  setTimeout(() => cover.remove(), TIME.base + 60)
}

// Tudo pronto: letras coloridas caem pela tela
export function party(box: HTMLElement | null): void {
  if (!box || !motionOn()) return
  const colors = ['accent', 'text-2', 'ok', 'warn']
  for (let i = 0; i < 56; i++) {
    const piece = document.createElement('span')
    piece.textContent = '*+·▪~◦'[i % 6]
    piece.style.cssText = `left:${(i * 37) % 100}%;color:var(--cp-${colors[i % 4]})`
    box.append(piece)
    const side = ((i * 53) % 160) - 80
    piece.animate(
      [{ transform: 'none', opacity: 1 }, { transform: `translate(${side}px, ${box.clientHeight * (0.5 + ((i * 29) % 50) / 100)}px) rotate(${side * 4}deg)`, opacity: 0 }],
      { duration: 900, delay: (i * 13) % 200, easing: 'cubic-bezier(.2,.6,.5,1)', fill: 'both' }
    ).onfinish = () => piece.remove()
  }
}

// Um relógio só para todos os giros da tela; para com a janela escondida
const SPIN = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'
let turn = 0
setInterval(() => {
  if (document.hidden) return
  turn++
  const glyph = motionOn() ? SPIN[turn % SPIN.length] : '●'
  for (const el of document.querySelectorAll('.cp-spin')) if (el.textContent !== glyph) el.textContent = glyph
}, 90)
