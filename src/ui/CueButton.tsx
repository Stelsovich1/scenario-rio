import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import { Play, Square, Repeat2, Layers } from 'lucide-react'
import { useState, useRef } from 'react'
import { tone } from './color'
import * as Menu from '@radix-ui/react-context-menu'
import { audio, fade, toggleCue, useTransport } from '../audio/transport'
import { type Cue, label } from '../project/model'
import { patch, useSession } from '../project/session'
import { beginDrag } from '../editor/drag'
import { selectCue, removeCues, modifyCues, resizeCue } from '../editor/cues'
import { Palette, Size } from './Selection'
import { cues } from '../project/model'
import { changeTrack } from '../library/actions'
import { NameInput } from './NameInput'
import { Time } from './Time'
import { seconds } from '../audio/engine'
import s from './music.module.css'
import shell from './shell.module.css'

export function CueNode({ editor, node }: NodeViewProps) {
  return (
    <NodeViewWrapper as="span" contentEditable={false} className={s.wrapper}>
      <CueButton editor={editor} cue={node.attrs as Cue} />
    </NodeViewWrapper>
  )
}
export function CueButton({ editor, cue }: { editor: Editor; cue: Cue }) {
  const track = useSession((t) => t.project.tracks.find((item) => item.id === cue.trackId))
  const read = useSession((t) => t.read)
  const duration = useSession((t) => t.fadeSeconds)
  const pdf = useSession((t) => t.project.document.kind === 'pdf')
  const selected = useSession((t) => t.selected.includes(cue.id))
  const active = useTransport((t) => t.playing.some((v) => v.cueId === cue.id))
  const pending = useTransport((t) => t.playing.some((v) => v.cueId === cue.id && v.pending))
  const [editing, setEditing] = useState(false)
  const rename = useRef(false)
  const trigger = useRef<HTMLSpanElement>(null)
  const returnFocus = useRef(false)
  const [menu, setMenu] = useState(false)
  const fading = useTransport((t) => t.playing.some((v) => v.cueId === cue.id && !!v.until))
  const ids = selected ? useSession.getState().selected : [cue.id]
  const menuDocument = useSession((state) => (menu ? state.project.document : undefined))
  const items = menuDocument ? cues(menuDocument).filter((c) => ids.includes(c.id)) : [cue]
  if (!track) return <span>Запись недоступна</span>
  const name = label(track)
  const many = ids.length > 1
  const checked = (key: 'loop' | 'mix') =>
    items.every((c) => c[key]) ? true : items.some((c) => c[key]) ? ('indeterminate' as const) : false
  const play = () => {
    patch({ focusId: cue.id })
    toggleCue(cue)
  }
  return (
    <Menu.Root onOpenChange={setMenu}>
      <Menu.Trigger asChild disabled={read}>
        <span
          ref={trigger}
          className={s.tag}
          role="button"
          tabIndex={0}
          data-cue={cue.id}
          data-active={active}
          data-playing={active && !pending}
          data-selected={selected}
          title={name}
          aria-label={
            name +
            (cue.loop ? ', по кругу' : '') +
            (cue.mix ? ', в фоне' : '') +
            (pending ? ', подготовка' : active ? ', играет' : '')
          }
          data-width={cue.width ?? undefined}
          style={{ ...tone(track.color), fontSize: cue.size, width: cue.width ?? undefined }}
          onFocus={() => patch({ focusId: cue.id })}
          onPointerDown={(e) => {
            if (editing || e.button !== 0) return
            e.preventDefault()
            e.stopPropagation()
            e.currentTarget.focus({ preventScroll: true })
            if (e.ctrlKey || e.metaKey) {
              if (!read) selectCue(cue.id, true)
              return
            }
            const generation = audio.stopGeneration
            beginDrag(e, editor, cue, () => {
              if (generation === audio.stopGeneration) play()
            })
          }}
          onClick={(e) => {
            if (!editing && !e.detail && !e.ctrlKey) play()
          }}
        >
          {cue.loop && <Repeat2 className={s.loop} aria-hidden="true" />}
          {cue.mix && <Layers className={s.mix} aria-hidden="true" />}
          <span className={s.icon} aria-hidden="true">
            {active ? (
              <Square size="0.5em" fill="currentColor" />
            ) : (
              <Play size="0.56em" fill="currentColor" />
            )}
          </span>
          {editing ? (
            <NameInput
              focusAfter={trigger}
              label="Имя тега"
              value={track.label}
              cancel={() => setEditing(false)}
              confirm={(text) => {
                changeTrack(track.id, { label: text })
                setEditing(false)
              }}
            />
          ) : (
            <span className={s.ellipsis}>{name}</span>
          )}
          {pending ? (
            <small>…</small>
          ) : active ? (
            <Time id={track.id} duration={track.duration} />
          ) : (
            pdf && <small>{seconds(track.duration)}</small>
          )}
          {selected &&
            !read &&
            !editing &&
            ([0, 1, 2, 3, 'left', 'right'] as const).map((i) => (
              <span
                key={i}
                data-corner={typeof i === 'number' ? i : undefined}
                data-side={typeof i === 'string' ? i : undefined}
                title={typeof i === 'string' ? 'Изменить ширину' : 'Изменить масштаб'}
                className={s.handle}
                onPointerDown={(e) => resizeCue(e, editor, cue, i)}
              />
            ))}
        </span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className={shell.menu}
          onEscapeKeyDown={() => {
            returnFocus.current = true
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            if (rename.current) {
              rename.current = false
              setEditing(true)
            } else if (returnFocus.current) trigger.current?.focus({ preventScroll: true })
            returnFocus.current = false
          }}
        >
          <Size inMenu editor={editor} items={items.length ? items : [cue]} />
          {items.some((c) => c.width) && (
            <Menu.Item onSelect={() => modifyCues(editor, ids, { width: null })}>
              Ширина по названию
            </Menu.Item>
          )}
          <Menu.Separator />
          {many ? (
            <Menu.Label>Выбрано тегов · {ids.length}</Menu.Label>
          ) : (
            <>
              <Menu.Item
                onSelect={() => {
                  rename.current = true
                }}
              >
                Переименовать
              </Menu.Item>
              <Menu.Sub>
                <Menu.SubTrigger>Цвет тега</Menu.SubTrigger>
                <Menu.Portal>
                  <Menu.SubContent
                    className={shell.menu}
                    onEscapeKeyDown={() => {
                      returnFocus.current = true
                    }}
                  >
                    <Palette track={track} />
                  </Menu.SubContent>
                </Menu.Portal>
              </Menu.Sub>
              <Menu.Item onSelect={() => selectCue(cue.id)}>Переместить</Menu.Item>
            </>
          )}
          <Menu.CheckboxItem
            checked={checked('loop')}
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(loop) => modifyCues(editor, ids, { loop })}
          >
            <Repeat2 />
            Играть по кругу
            <span className={s.switchTrack} aria-hidden="true" />
          </Menu.CheckboxItem>
          <Menu.CheckboxItem
            checked={checked('mix')}
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(mix) => modifyCues(editor, ids, { mix })}
          >
            <Layers />
            Играть в фоне
            <span className={s.switchTrack} aria-hidden="true" />
          </Menu.CheckboxItem>
          {active && !many && (
            <Menu.Item onSelect={() => (fading ? audio.cancelFade(track.id) : fade(track.id))}>
              {fading ? 'Отмена затухания' : `Затухание ${duration} с`}
            </Menu.Item>
          )}
          {many ? (
            <Menu.Item onSelect={() => patch({ selected: [] })}>Снять выделение</Menu.Item>
          ) : (
            <Menu.Item onSelect={() => removeCues(editor, [cue.id])}>Удалить тег</Menu.Item>
          )}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}
