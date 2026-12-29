import * as Dialog from '@radix-ui/react-dialog'
import type { Editor } from '@tiptap/core'
import { X } from 'lucide-react'
import { useTransport } from '../audio/transport'
import { useRef } from 'react'
import { cues, type Track, label } from '../project/model'
import { useSession } from '../project/session'
import { seconds } from '../audio/engine'
import { revealCue, insertTrack } from '../editor/cues'
import { replaceTrack } from '../library/actions'
import { Button } from './Button'
import m from './music.module.css'
import s from './shell.module.css'

export function TrackInfo({
  track: t,
  editor,
  close,
}: {
  track: Track
  editor: Editor
  close: () => void
}) {
  const read = useSession((t) => t.read)
  const doc = useSession((t) => t.project.document)
  const state = useTransport((s) => s.ready[t.id])
  const replacement = useRef<HTMLInputElement>(null)
  const destination = useRef<string>(undefined)
  const meta = t.metadata
  const items = cues(doc).filter((c) => c.trackId === t.id)
  const fields = [
    ['Файл', t.file],
    ['Исходное имя', t.original],
    ['Название', meta.title],
    ['Исполнитель', meta.artist],
    ['Альбом', meta.album],
    ['Формат', meta.format],
    ['Битрейт', meta.bitrate && Math.round(meta.bitrate / 1000) + ' кбит/с'],
    ['Частота', meta.sampleRate && meta.sampleRate + ' Гц'],
    ['Каналы', meta.channels],
    ['Время', seconds(t.duration)],
    ['Состояние', state],
  ]
  return (
    <Dialog.Root
      open
      onOpenChange={(value) => {
        if (!value) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={m.backdrop} />
        <Dialog.Content
          className={m.dialog}
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (destination.current) {
              event.preventDefault()
              revealCue(destination.current)
            }
          }}
        >
          <div className={m.selection}>
            <Dialog.Title>{label(t)}</Dialog.Title>
            <span className={s.spacer} />
            <Button icon={X} label="Закрыть" onClick={close} />
          </div>
          {meta.cover && /^data:image\/(jpeg|png|webp);base64,/i.test(meta.cover) && (
            <img src={meta.cover} alt="Обложка" />
          )}
          <dl>
            {fields
              .filter(([, value]) => value !== undefined)
              .map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
          <div className={m.selection}>
            {!!items.length && <strong>Перейти к тегу</strong>}
            {items.map((c, i) => (
              <button
                key={c.id}
                onClick={() => {
                  destination.current = c.id
                  close()
                }}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <div className={m.selection}>
            <button
              disabled={read || doc.kind === 'pdf'}
              onClick={() => {
                insertTrack(editor, t.id)
                close()
              }}
            >
              Вставить у курсора
            </button>
            {!read && (
              <>
                <button type="button" onClick={() => replacement.current?.click()}>
                  Заменить файл…
                </button>
                <input
                  ref={replacement}
                  hidden
                  type="file"
                  accept="audio/*,.m4a,.flac,.opus,.ogg,.aac"
                  onChange={(e) => {
                    const file = e.currentTarget.files?.[0]
                    if (file) void replaceTrack(t.id, file)
                    close()
                  }}
                />
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
