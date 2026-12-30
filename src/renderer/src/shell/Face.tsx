import { useEffect, useState } from 'react'
import { motionOn } from '../motion'
import { useAgents } from './agents'
import { useShell } from './state'

// O rosto do pet, em letras: muda com o que os agentes estão fazendo e pisca de vez em quando
export function Face(): React.JSX.Element {
  const agents = useAgents()
  const happy = useShell((s) => s.happyUntil)
  const [blink, setBlink] = useState(false)
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.hidden || !motionOn()) return
      setBlink(true)
      setTimeout(() => setBlink(false), 260)
    }, 4900)
    return () => clearInterval(timer)
  }, [])
  const face = happy > Date.now() ? '^o^' : agents.some(({ state }) => state === 'waiting') ? 'o_o' : blink ? '-_-' : agents.some(({ state }) => state === 'working') ? '•_•' : '^_^'
  return <span className="cp-top__face" aria-hidden="true">[{face}]</span>
}
