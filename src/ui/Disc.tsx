import { Play, Square } from 'lucide-react'
import { useRef } from 'react'
import { audio, useTransport } from '../audio/transport'
import { label, type Track } from '../project/model'
import { useFrames } from './frames'
import s from './music.module.css'

export function Disc({ track }: { track: Track }) {
  const { id, duration } = track
  const active = useTransport((t) => t.playing.some((v) => v.id === id))
  const btn = useRef<HTMLButtonElement>(null)
  const swiping = useRef(false)
  const press = useRef<{ generation: number; stop: boolean } | undefined>(undefined)
  const arm = () => {
    press.current = { generation: audio.stopGeneration, stop: active }
  }
  const dot = useRef<SVGCircleElement>(null)
  const ring = useRef<SVGCircleElement>(null)
  useFrames(btn, active, () => {
    const fraction = audio.position(id) / duration
    const angle = fraction * 2 * Math.PI
    if (dot.current && ring.current) {
      dot.current.setAttribute('cx', String(17 + 15 * Math.sin(angle)))
      dot.current.setAttribute('cy', String(17 - 15 * Math.cos(angle)))
      ring.current.setAttribute('stroke-dasharray', fraction * 100 + ' 100')
    }
  })
  function seek(e: React.PointerEvent) {
    const rect = btn.current!.getBoundingClientRect()
    const angle = Math.atan2(e.clientX - rect.x - rect.width / 2, rect.y + rect.height / 2 - e.clientY)
    audio.seek(id, ((angle / (2 * Math.PI) + 1) % 1) * duration)
  }
  return (
    <button
      ref={btn}
      className={s.disc}
      aria-label={(active ? 'Остановить ' : 'Воспроизвести ') + label(track)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === ' ' || e.key === 'Enter') {
          if (e.repeat) e.preventDefault()
          else arm()
        }
      }}
      onPointerDown={(e) => {
        swiping.current = false
        arm()
        if (active && (e.target as Element).closest('[data-knob]')) {
          swiping.current = true
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
        }
      }}
      onPointerMove={(e) => {
        if (swiping.current && e.currentTarget.hasPointerCapture(e.pointerId)) seek(e)
      }}
      onClick={(e) => {
        const intent = press.current
        press.current = undefined
        if (intent && intent.generation !== audio.stopGeneration) return
        if (e.detail && swiping.current) {
          swiping.current = false
          return
        }
        if (intent?.stop ?? active) audio.stop(id)
        else void audio.play(id)
      }}
    >
      {active ? (
        <>
          <Square size={10} fill="currentColor" />
          <svg className={s.ring} viewBox="0 0 34 34" aria-hidden>
            <circle
              ref={ring}
              cx="17"
              cy="17"
              r="15"
              transform="rotate(-90 17 17)"
              pathLength="100"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeDasharray="0 100"
            />
            <circle
              ref={dot}
              data-knob=""
              cx="17"
              cy="2"
              r="3.5"
              fill="currentColor"
              stroke="transparent"
              strokeWidth="5"
              pointerEvents="all"
            />
          </svg>
        </>
      ) : (
        <Play size={13} fill="currentColor" />
      )}
    </button>
  )
}
