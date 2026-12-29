import { useRef } from 'react'
import { audio, useTransport } from '../audio/transport'
import { useFrames } from './frames'

export function Meter() {
  const ref = useRef<HTMLCanvasElement>(null)
  const active = useTransport((s) => s.playing.length > 0)
  useFrames(ref, active, () => {
    const ctx = ref.current!.getContext('2d')!
    ctx.clearRect(0, 0, 105, 12)
    audio.levels().forEach((peak, channel) => {
      const limit = Math.max(0, Math.min(21, Math.ceil(((20 * Math.log10(peak) + 60) * 21) / 60)))
      for (let i = 0; i < limit; i++) {
        ctx.fillStyle = i >= 19 ? '#ef5954' : i >= 14 ? '#ffbb44' : '#13b779'
        ctx.fillRect(5 * i, 7 * channel, 3, 5)
      }
    })
  })
  return (
    <canvas
      key={String(active)}
      width="105"
      height="12"
      aria-label="Уровень звука"
      role="img"
      ref={ref}
    />
  )
}
