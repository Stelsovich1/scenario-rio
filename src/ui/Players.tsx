import { useRef } from 'react'
import * as Menu from '@radix-ui/react-context-menu'
import { tone } from './color'
import { useFrames } from './frames'
import {
  Play,
  Square,
  SkipBack,
  SkipForward,
  ChartNoAxesColumnDecreasing,
  Undo2,
  Repeat,
  Layers,
  Check,
} from 'lucide-react'
import { patch, useSession } from '../project/session'
import { audio, fade, useTransport } from '../audio/transport'
import { fadeTimes, seconds, type Playing } from '../audio/engine'
import { label, cues } from '../project/model'
import { focusCue, navigate } from '../editor/cues'
import { Button } from './Button'
import { Time } from './Time'
import s from './shell.module.css'
import m from './music.module.css'

function FadeButton({ id, fading }: { id?: string; fading: boolean }) {
  const duration = useSession((t) => t.fadeSeconds)
  const text = `Затухание ${duration} с`
  const label = id ? (fading ? 'Отмена' : 'Затухание дорожки') : fading ? 'Отмена затухания' : text
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <Button
          icon={fading ? Undo2 : ChartNoAxesColumnDecreasing}
          label={label}
          title={`${fading ? label : text} · ПКМ — выбрать длительность`}
          onClick={() => (fading ? audio.cancelFade(id) : fade(id))}
        >
          {!id && (fading ? 'Отмена' : text)}
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className={s.menu} collisionPadding={8}>
          <Menu.Label className={s.menuLabel}>Длительность затухания</Menu.Label>
          <Menu.RadioGroup
            value={String(duration)}
            onValueChange={(value) => {
              const seconds = fadeTimes.find((n) => String(n) === value)
              if (seconds) patch({ fadeSeconds: seconds })
            }}
          >
            {fadeTimes.map((n) => (
              <Menu.RadioItem key={n} value={String(n)}>
                {n} сек
                <Menu.ItemIndicator className={s.chosen}>
                  <Check />
                </Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}
function Player({ voice: v }: { voice: Playing }) {
  const track = useSession((t) => t.project.tracks.find((x) => x.id === v.id))
  const progress = useRef<HTMLInputElement>(null)
  const remaining = useRef<HTMLSpanElement>(null)
  useFrames(progress, true, () => {
    const amount = audio.position(v.id)
    if (progress.current && track) {
      progress.current.value = String(amount)
      progress.current.parentElement?.style.setProperty(
        '--remaining',
        Math.max(0, 100 - (amount / track.duration) * 100) + '%',
      )
    }
    if (v.until && remaining.current)
      remaining.current.textContent = Math.max(0, (v.until - performance.now()) / 1000).toFixed(1) + ' с'
  })
  if (!track) return null
  const bars = audio.waveform(v.id) ?? Array.from({ length: 96 }, (_, i) => (i % 8 === 0 ? 0.65 : 0.32))
  return (
    <div className={m.player} style={tone(track.color)}>
      <button aria-label={'Стоп ' + label(track)} className={m.disc} onClick={() => audio.stop(v.id)}>
        <Square size={12} fill="currentColor" />
      </button>
      <div>
        <div className={m.caption}>
          <button
            className={m.ellipsis}
            title={label(track)}
            onClick={() => v.cueId && focusCue(v.cueId)}
          >
            {label(track)}
          </button>
          {v.loop && <Repeat size={12} aria-label="По кругу" />}
          {v.mix && v.cueId && <Layers size={12} aria-label="Играть в фоне" />}
          {v.pending ? (
            'Подготовка…'
          ) : v.until ? (
            <span key="fade" ref={remaining} />
          ) : (
            <span key="clock">
              <Time id={v.id} /> / {seconds(track.duration)}
            </span>
          )}
          <FadeButton id={v.id} fading={!!v.until} />
        </div>
        <div className={m.wave}>
          {[0, 1].map((layer) => (
            <div aria-hidden key={layer}>
              {bars.map((height, i) => (
                <i key={i} style={{ height: Math.max(15, height * 100) + '%' }} />
              ))}
            </div>
          ))}
          <input
            type="range"
            aria-label={'Позиция ' + label(track)}
            ref={progress}
            min={0}
            step={0.01}
            max={track.duration}
            defaultValue="0"
            onChange={(e) => audio.seek(v.id, e.currentTarget.valueAsNumber)}
          />
        </div>
      </div>
    </div>
  )
}
export function Players() {
  const playing = useTransport((t) => t.playing)
  const enabled = useSession((t) => cues(t.project.document).length > 0)
  const fading = playing.length > 0 && playing.every((v) => v.until)
  return (
    <div data-players="" className={s.players}>
      {!playing.length ? (
        <div className={s.idle}>
          <Play size={14} fill="currentColor" />
          <div>
            <div>Нет активных звуков</div>
            <hr />
          </div>
          0:00
        </div>
      ) : (
        <div className={m.deck}>
          {playing.map((v) => (
            <Player key={v.id} voice={v} />
          ))}
        </div>
      )}
      <span className={s.line} />
      <Button icon={SkipBack} label="Предыдущий тег" disabled={!enabled} onClick={() => navigate(-1)} />
      <Button icon={SkipForward} label="Следующий тег" disabled={!enabled} onClick={() => navigate(1)} />
      <FadeButton fading={fading} />
    </div>
  )
}
export function PlaybackStatus() {
  const playing = useTransport((t) => t.playing)
  const visible = useSession((t) => t.players)
  const timer = useRef<HTMLSpanElement>(null)
  const until = Math.max(0, ...playing.map((v) => v.until ?? 0))
  useFrames(timer, !visible && !!until, () => {
    if (timer.current)
      timer.current.textContent = Math.max(0, (until - performance.now()) / 1000).toFixed(1) + ' с'
  })
  return (
    <>
      {!visible && playing.some((v) => v.until) && (
        <button aria-label="Вернуть звук" onClick={() => audio.cancelFade()}>
          Вернуть звук <span ref={timer} />
        </button>
      )}
      <span>
        Играет {playing.filter((v) => !v.pending).length}
        {playing.some((v) => v.pending) && ' · Подготовка…'}
      </span>
    </>
  )
}
