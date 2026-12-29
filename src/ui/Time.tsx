import { useRef } from 'react'
import { useFrames } from './frames'
import { audio } from '../audio/transport'
import { seconds } from '../audio/engine'
export function Time({ id, duration }: { id: string; duration?: number }) {
  const ref = useRef<HTMLElement>(null)
  useFrames(ref, true, () => {
    const value = audio.position(id)
    if (!ref.current) return
    if (ref.current.textContent !== seconds(value)) ref.current.textContent = seconds(value)
    if (duration)
      ref.current.parentElement?.style.setProperty('--progress', (100 * value) / duration + '%')
  })
  return <small ref={ref}>0:00</small>
}
