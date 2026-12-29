import { useEffect, useState, useRef } from 'react'
import { Repeat2, Layers, Plus, Minus, Trash2, Check } from 'lucide-react'
import type { Editor } from '@tiptap/core'
import { colors, cues, type Cue, type Track } from '../project/model'
import { patch, useSession } from '../project/session'
import { modifyCues, removeCues } from '../editor/cues'
import { changeTrack, resetPalette } from '../library/actions'
import { tone } from './color'
import { HexColorPicker } from 'react-colorful'
import * as Menu from '@radix-ui/react-context-menu'
import { Button } from './Button'
import m from './music.module.css'
import s from './shell.module.css'

export function Palette({ track }: { track: Track }) {
  const palette = useSession((s) => s.project.palette)
  const [custom, setCustom] = useState<string>()
  const show = custom !== undefined
  const selected = palette.findIndex((color) => color.toLowerCase() === track.color.toLowerCase())
  const changed = palette.some((color, i) => color.toLowerCase() !== colors[i])
  // A tag can retain a custom color after reset, or come from an older project.
  const slot =
    selected >= 0
      ? selected
      : Math.max(
          0,
          palette.findIndex((color, i) => color === colors[i]),
        )
  function apply(color: string, index?: number) {
    changeTrack(track.id, { color }, index)
    setCustom(undefined)
  }
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const target = show ? '[role=slider]' : 'button'
      panel.current?.querySelector<HTMLElement>(target)?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [show])
  return (
    <div
      ref={panel}
      className={m.palette}
      data-selection=""
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation()
        const slider = (e.target as HTMLElement).closest('[role=slider]')
        if (slider && e.key !== 'Tab') return
        const controls = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>('button:enabled,[role=slider]'),
        )
        const index = controls.indexOf(document.activeElement as HTMLElement)
        const step =
          e.key === 'Tab'
            ? e.shiftKey
              ? -1
              : 1
            : ['ArrowLeft', 'ArrowUp'].includes(e.key)
              ? -1
              : ['ArrowRight', 'ArrowDown'].includes(e.key)
                ? 1
                : 0
        if (step) {
          e.preventDefault()
          controls[(index + step + controls.length) % controls.length]?.focus()
        }
      }}
    >
      <div>
        {palette.map((color, i) => {
          const preview = show && slot === i ? custom : color
          const active = show ? slot === i : selected === i
          return (
            <button
              key={i}
              title={preview}
              aria-label={'Цвет ' + preview}
              aria-pressed={active}
              onClick={() => apply(preview, show && slot === i ? i : undefined)}
              style={{ ...tone(preview), background: preview }}
            >
              {active && <Check size={14} />}
            </button>
          )
        })}
      </div>
      <div className={m.paletteActions}>
        <button onClick={() => setCustom(show ? undefined : track.color)} aria-expanded={show}>
          Другой цвет…
        </button>
        <button
          disabled={!changed}
          onClick={() => {
            resetPalette()
            setCustom(undefined)
          }}
        >
          Сброс
        </button>
      </div>
      {show && (
        <>
          <HexColorPicker color={custom} onChange={setCustom} />
          <button onClick={() => apply(custom, slot)}>Применить цвет</button>
        </>
      )}
    </div>
  )
}
export function Size({ editor, items, inMenu }: { editor: Editor; items: Cue[]; inMenu?: boolean }) {
  const size = items[0].size
  const same = items.every((c) => c.size === size)
  function adjust(n: number) {
    modifyCues(
      editor,
      items.map((c) => c.id),
      (c) => ({ size: Math.max(12, Math.min(34, c.size + n)) }),
    )
  }
  function step(n: number) {
    const label = n < 0 ? 'Уменьшить тег' : 'Увеличить тег'
    const disabled = items.every((c) => (n < 0 ? c.size <= 12 : c.size >= 34))
    const button = (
      <Button
        label={label}
        icon={n < 0 ? Minus : Plus}
        aria-disabled={disabled}
        disabled={!inMenu && disabled}
        onClick={() => {
          if (!disabled) adjust(n)
        }}
      />
    )
    return inMenu ? (
      <Menu.Item asChild data-disabled={disabled ? '' : undefined} onSelect={(e) => e.preventDefault()}>
        {button}
      </Menu.Item>
    ) : (
      button
    )
  }
  return (
    <div className={m.size} data-menu={inMenu || undefined}>
      {inMenu && <span>Размер</span>}
      {step(-1)}
      <span>{same ? size : '—'}</span>
      {step(1)}
    </div>
  )
}
export function Selection({ editor }: { editor: Editor }) {
  const ids = useSession((t) => t.selected)
  const doc = useSession((t) => t.project.document)
  const read = useSession((t) => t.read)
  useEffect(() => {
    const outside = (e: MouseEvent) => {
      if (
        ids.length &&
        e.target instanceof Element &&
        !e.target.closest('[data-cue],[data-selection],[role=menu],[role=dialog]')
      )
        patch({ selected: [] })
    }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  }, [ids])
  if (read || !ids.length) return null
  const items = cues(doc).filter((c) => ids.includes(c.id))
  if (!items.length) return null
  const mixed = (key: 'loop' | 'mix') =>
    items.every((c) => c[key]) ? true : items.some((c) => c[key]) ? 'mixed' : false
  const control = (key: 'loop' | 'mix', name: string) => (
    <Button
      icon={key === 'loop' ? Repeat2 : Layers}
      label={name}
      aria-pressed={mixed(key)}
      onClick={() => modifyCues(editor, ids, { [key]: mixed(key) !== true })}
    >
      {name}
      {mixed(key) === 'mixed' ? ' ±' : ''}
    </Button>
  )
  return (
    <div className={m.selection} data-selection="">
      <strong>Выбрано {items.length}</strong>
      <span className={s.line} />
      <Size editor={editor} items={items} />
      {control('loop', 'По кругу')}
      {control('mix', 'Играть в фоне')}
      <Button icon={Trash2} label="Удалить выбранные теги" onClick={() => removeCues(editor, ids)} />
      <Button icon={Check} label="Готово" onClick={() => patch({ selected: [] })}>
        Готово
      </Button>
    </div>
  )
}
