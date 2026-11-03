import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const SHOW_DELAY_MS = 350
const GAP = 10
const MARGIN = 8

type Pos = 'top' | 'bottom' | 'left' | 'right'

interface Tip {
  text: string
  anchor: DOMRect
  pos: Pos
}

// Dica dos botões (atributo data-tip): uma camada só, por cima de tudo. Antes cada botão desenhava a
// dele, que ficava cortada na beira da janela e presa atrás de barras como a da seleção. Aqui ela
// muda de lado quando não cabe e nunca sai da janela.
export function TipLayer(): React.JSX.Element | null {
  const [tip, setTip] = useState<Tip | null>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current: Element | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const hide = (): void => {
      clearTimeout(timer)
      current = null
      setTip(null)
      setPlace(null)
    }
    const onOver = (e: MouseEvent): void => {
      const anchor = (e.target as Element | null)?.closest?.('[data-tip]') ?? null
      if (anchor === current) return
      hide()
      if (!anchor) return
      current = anchor
      timer = setTimeout(() => {
        const text = anchor.getAttribute('data-tip')
        if (!text || !anchor.isConnected) return
        setTip({ text, anchor: anchor.getBoundingClientRect(), pos: (anchor.getAttribute('data-tip-pos') as Pos | null) ?? 'bottom' })
      }, SHOW_DELAY_MS)
    }
    document.addEventListener('mouseover', onOver)
    // Clicar, digitar ou rolar: a dica já não ajuda e pode estar sobre o que mudou
    for (const type of ['mousedown', 'keydown', 'wheel'] as const) document.addEventListener(type, hide, true)
    window.addEventListener('blur', hide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mouseover', onOver)
      for (const type of ['mousedown', 'keydown', 'wheel'] as const) document.removeEventListener(type, hide, true)
      window.removeEventListener('blur', hide)
    }
  }, [])

  useLayoutEffect(() => {
    const size = box.current?.getBoundingClientRect()
    if (!tip || !size) return
    const { anchor } = tip
    const [viewW, viewH] = [window.innerWidth, window.innerHeight]
    const above = anchor.top - size.height - GAP
    const below = anchor.bottom + GAP
    const centered = anchor.left + anchor.width / 2 - size.width / 2
    let left = centered
    let top = below
    if (tip.pos === 'top') top = above >= MARGIN ? above : below
    else if (tip.pos === 'bottom') top = below + size.height <= viewH - MARGIN ? below : above
    else if (tip.pos === 'left') left = anchor.right - size.width
    else {
      left = anchor.right + GAP
      top = anchor.top + anchor.height / 2 - size.height / 2
      if (left + size.width > viewW - MARGIN) left = anchor.left - size.width - GAP
    }
    setPlace({
      left: Math.max(MARGIN, Math.min(left, viewW - size.width - MARGIN)),
      top: Math.max(MARGIN, Math.min(top, viewH - size.height - MARGIN))
    })
  }, [tip])

  if (!tip) return null
  return createPortal(
    <div ref={box} className={`tip-layer${place ? ' is-placed' : ''}`} style={place ?? undefined} role="tooltip">
      {tip.text}
    </div>,
    document.body
  )
}
