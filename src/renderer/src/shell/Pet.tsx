import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { petPaths, petRows, PET_HEIGHT, PET_WIDTH, type Mood, type Pose } from '@shared/pet'
import { t as t0 } from '@shared/i18n'
import { useT } from '../i18n'
import { sound } from '../chime'
import { motionOn } from '../motion'
import { useWorkspace } from '../store/workspace'
import { goTo, useAgents, type AgentState } from './agents'
import { nextWaiting } from './commands'
import { anim } from './feel'
import { askText, choose, currentTab, focusLine, say, useShell } from './state'

// O pet. Ele sente o que os agentes fazem, passeia na beirada de baixo quando há espaço livre ao lado
// das falas e, com a tela ocupada, fica sentado dentro da linha. Nunca passa por cima de texto.

// Cada pixel do desenho vale 2 na linha e 3 quando ele está solto
const SMALL = 44
const BIG = 66
const SPEED = 55 // pixels por segundo
const NAP_AFTER_MS = 180_000
const JOY_MS = 3200

export const petName = (): string => useWorkspace.getState().prefs.petName || t0('con.pet.name')

type Feeling = 'idle' | 'working' | 'waiting' | 'error' | 'joy' | 'nap'

// Some o que ele faz sozinho (piscar, olhar em volta, dormir) ao que está acontecendo
function useFeeling(): { feeling: Feeling; mood: Mood; cheerUp(): void } {
  const agents = useAgents()
  const party = useShell((s) => s.happyUntil)
  const [joy, setJoy] = useState(0)
  const [beat, setBeat] = useState(0)
  const [nap, setNap] = useState(false)
  const touched = useRef(Date.now())
  const before = useRef(new Map<string, AgentState>())
  const some = (state: AgentState): boolean => agents.some((entry) => entry.state === state)
  const states = agents.map(({ agent, state }) => agent.id + state).join()

  // Um agente terminou: comemora
  useEffect(() => {
    for (const { agent, state } of agents) {
      if (before.current.get(agent.id) === 'working' && (state === 'done' || state === 'idle')) setJoy(Date.now() + JOY_MS)
      before.current.set(agent.id, state)
    }
  }, [states])
  useEffect(() => {
    const wake = (): void => {
      touched.current = Date.now()
      setNap(false)
    }
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const
    for (const name of events) window.addEventListener(name, wake, { passive: true, capture: true })
    const timer = setInterval(() => {
      if (document.hidden) return
      setBeat((n) => n + 1)
      if (Date.now() - touched.current > NAP_AFTER_MS) setNap(true)
    }, 900)
    return () => {
      for (const name of events) window.removeEventListener(name, wake, { capture: true })
      clearInterval(timer)
    }
  }, [])

  const now = Date.now()
  const feeling: Feeling = some('waiting') ? 'waiting' : Math.max(joy, party) > now ? 'joy' : some('working') ? 'working' : some('error') ? 'error' : nap ? 'nap' : 'idle'
  const still = !motionOn()
  const mood: Mood = {
    waiting: 'wide', joy: 'joy', error: 'sad', nap: 'blink',
    // Trabalhando, ele lê a tela de um lado para o outro
    working: still ? 'open' : (['left', 'open', 'right', 'open'] as const)[beat % 4],
    idle: !still && beat % 6 === 5 ? 'blink' : 'happy'
  }[feeling] as Mood
  return { feeling, mood, cheerUp: () => setJoy(Date.now() + JOY_MS) }
}

export function PetArt({ mood, pose = 'sit', size }: { mood: Mood; pose?: Pose; size: number }): React.JSX.Element {
  const paths = useMemo(() => Object.entries(petPaths(petRows(mood, pose))), [mood, pose])
  return (
    <svg className="cp-pet__art" width={size} height={size} viewBox={`0 0 ${PET_WIDTH} ${PET_HEIGHT}`} shapeRendering="crispEdges" aria-hidden="true">
      {paths.map(([color, d]) => <path key={color} className={`cp-pet__${color === 'H' ? 'stripe' : color}`} d={d} />)}
    </svg>
  )
}

// Uma letra sobe dele e some
function puff(box: HTMLElement | null, glyph: string, tone: string): void {
  if (!box || !motionOn()) return
  const piece = document.createElement('span')
  piece.className = `cp-pet__puff ${tone}`
  piece.textContent = glyph
  piece.style.left = `${20 + Math.random() * 60}%`
  box.append(piece)
  const side = (Math.random() - 0.5) * 30
  piece.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${side}px, -34px)`, opacity: 0 }], { duration: 900, easing: 'ease-out', fill: 'both' }).onfinish = () => piece.remove()
}

const hop = (el: Element | null, high = 10): void =>
  void anim(el, [{ transform: 'none' }, { transform: `translateY(-${high}px)`, easing: 'ease-in' }, { transform: 'none' }], 300, { easing: 'ease-out', iterations: 2 })

function petIt(box: HTMLElement | null, cheerUp: () => void): void {
  cheerUp()
  sound.pet()
  hop(box?.querySelector('.cp-pet__art') ?? null, 6)
  for (let i = 0; i < 4; i++) setTimeout(() => puff(box, '♥', 'cp-error'), i * 110)
}

// /pet, ou o botão direito nele
export async function petMenu(): Promise<void> {
  const { prefs, setPrefs } = useWorkspace.getState()
  const name = petName()
  const pick = await choose<'stroke' | 'name' | 'show'>(t0('con.pet.title', { name }), [
    ...(prefs.pet ? [{ label: t0('con.pet.stroke'), hint: t0('con.pet.strokeHint'), value: 'stroke' as const }] : []),
    { label: t0('con.pet.rename'), hint: name, value: 'name' },
    { label: t0(prefs.pet ? 'con.pet.hide' : 'con.pet.show'), hint: t0(prefs.pet ? 'con.pet.hideHint' : 'con.pet.showHint', { name }), value: 'show' }
  ])
  if (pick === 'stroke') window.dispatchEvent(new Event('cp-pet'))
  if (pick === 'show') setPrefs({ pet: !prefs.pet })
  if (pick === 'name') {
    const next = (await askText(t0('con.pet.nameTitle'), name))?.trim().slice(0, 20)
    if (!next) return
    setPrefs({ petName: next === t0('con.pet.name') ? '' : next })
    say(t0('con.pet.named', { name: next }))
  }
}

// O pet grande da tela inicial
export function BigPet(): React.JSX.Element | null {
  const { t } = useT()
  const box = useRef<HTMLButtonElement>(null)
  const { mood, cheerUp } = useFeeling()
  const name = useWorkspace((s) => s.prefs.petName) || t('con.pet.name')
  const shown = useWorkspace((s) => s.prefs.pet)
  usePetting(box, cheerUp)
  if (!shown) return null
  return (
    <button type="button" className="cp-pet cp-pet--big cp-clear" ref={box} title={name} aria-label={t('con.pet.strokeName', { name })} onMouseDown={(e) => e.preventDefault()}
      onClick={() => petIt(box.current, cheerUp)} onContextMenu={() => void petMenu()}>
      <PetArt mood={mood} size={110} />
    </button>
  )
}

function usePetting(box: React.RefObject<HTMLElement | null>, cheerUp: () => void): void {
  useEffect(() => {
    const onPet = (): void => petIt(box.current, cheerUp)
    window.addEventListener('cp-pet', onPet)
    return () => window.removeEventListener('cp-pet', onPet)
  }, [])
}

// Onde ele pode ficar, medido a partir da esquerda do rodapé
interface Place { free: boolean; from: number; to: number }

function findPlace(foot: HTMLElement): Place {
  const base = foot.getBoundingClientRect()
  const flow = currentTab() === 'console' && document.querySelector('.cp-stage .cp-flow')?.getBoundingClientRect()
  const stage = document.querySelector('.cp-stage')!
  if (flow) {
    const from = flow.right + 16
    const to = stage.getBoundingClientRect().left + stage.clientWidth - BIG - 16
    if (to - from > 40) return { free: true, from: from - base.left, to: to - base.left }
  }
  const actions = foot.querySelector('.cp-line__actions')?.getBoundingClientRect().left ?? base.right
  const spot = actions - base.left - SMALL - 12
  return { free: false, from: spot, to: spot }
}

export function Pet({ home }: { home: boolean }): React.JSX.Element | null {
  const shown = useWorkspace((s) => s.prefs.pet)
  // Na tela inicial e num projeto sem agentes quem aparece é o pet grande
  const alone = useWorkspace((s) => !s.nodes.some((node) => node.type === 'terminal') && currentTab() === 'console')
  return shown && !home && !alone ? <Walker /> : null
}

function Walker(): React.JSX.Element {
  const { t } = useT()
  const box = useRef<HTMLDivElement>(null)
  const x = useRef(-1)
  const place = useRef<Place>({ free: false, from: 0, to: 0 })
  const walk = useRef<Animation | null>(null)
  const { feeling, mood, cheerUp } = useFeeling()
  const [free, setFree] = useState(false)
  const [step, setStep] = useState(0)
  const [left, setLeft] = useState(false)
  const name = useWorkspace((s) => s.prefs.petName) || t('con.pet.name')
  const feels = useRef(feeling)
  feels.current = feeling
  usePetting(box, cheerUp)

  const put = (to: number): void => {
    walk.current?.cancel()
    x.current = to
    box.current!.style.transform = `translateX(${Math.round(to)}px)`
  }
  const go = (to: number): void => {
    const from = x.current
    if (Math.abs(to - from) < 24) return
    put(to)
    setLeft(to < from)
    const run = anim(box.current, [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], (Math.abs(to - from) / SPEED) * 1000, { easing: 'linear' })
    walk.current = run
    if (!run) return
    const legs = setInterval(() => setStep((n) => (n % 2) + 1), 150)
    run.onfinish = run.oncancel = () => {
      clearInterval(legs)
      setStep(0)
    }
  }

  // O espaço muda com a janela, a aba, o painel do lado e os botões da linha
  useLayoutEffect(() => {
    const foot = box.current!.parentElement!
    const look = (): void => {
      if (!box.current) return
      const next = findPlace(foot)
      const was = place.current
      if (x.current >= 0 && next.free === was.free && Math.abs(next.from - was.from) < 1 && Math.abs(next.to - was.to) < 1) return
      place.current = next
      foot.dataset.pet = next.free ? 'free' : 'line'
      setFree(next.free)
      const moved = x.current >= 0 && next.free !== was.free
      put(x.current < 0 || moved ? next.to : Math.min(next.to, Math.max(next.from, x.current)))
      if (moved) hop(box.current!.querySelector('.cp-pet__art'))
    }
    look()
    const seen = new ResizeObserver(look)
    for (const el of [foot, document.querySelector('.cp-stage'), foot.querySelector('.cp-line__field')]) if (el) seen.observe(el)
    const off = useWorkspace.subscribe((s, prev) => void (s.view !== prev.view && requestAnimationFrame(look)))
    const timer = setInterval(look, 1000)
    return () => {
      seen.disconnect()
      off()
      clearInterval(timer)
      walk.current?.cancel()
      delete foot.dataset.pet
    }
  }, [])

  // Passeia de vez em quando, só quando nada pede atenção
  useEffect(() => {
    const timer = setInterval(() => {
      const { free: open, from, to } = place.current
      if (!open || document.hidden || !motionOn() || walk.current?.playState === 'running') return
      if (feels.current === 'idle' && Math.random() < 0.35) go(from + Math.random() * (to - from))
    }, 4000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (feeling === 'idle' || feeling === 'working') return
    walk.current?.finish()
    const art = box.current?.querySelector('.cp-pet__art') ?? null
    if (feeling === 'joy') {
      hop(art, 14)
      for (let i = 0; i < 6; i++) setTimeout(() => puff(box.current, '*+·▪~◦'[i], i % 2 ? 'cp-ok' : ''), i * 90)
    }
    if (feeling === 'error') return
    const say = (): void => (feeling === 'waiting' ? hop(art, 8) : feeling === 'nap' ? puff(box.current, 'z', 'cp-dim') : undefined)
    if (feeling === 'waiting') say()
    const timer = setInterval(() => !document.hidden && say(), feeling === 'nap' ? 1800 : 5000)
    return () => clearInterval(timer)
  }, [feeling])

  const pose: Pose = step ? (step === 1 ? 'step1' : 'step2') : feeling === 'nap' ? 'sleep' : 'sit'
  const waiting = feeling === 'waiting' ? nextWaiting() : undefined
  const hint = waiting ? t('con.pet.waiting', { name: waiting.data.title }) : t('con.pet.strokeName', { name })
  return (
    <div className="cp-pet-walk" ref={box} data-free={free || undefined} data-feeling={feeling}>
      <button type="button" className="cp-pet" title={hint} aria-label={hint} onMouseDown={(e) => e.preventDefault()}
        onClick={() => (waiting ? goTo(waiting.id) : petIt(box.current, cheerUp))}
        onContextMenu={() => {
          void petMenu()
          focusLine()
        }}>
        {waiting && <span className="cp-pet__call cp-warn" aria-hidden="true">!</span>}
        <span className="cp-pet__side" data-left={left || undefined}><PetArt mood={mood} pose={pose} size={free ? BIG : SMALL} /></span>
      </button>
    </div>
  )
}
