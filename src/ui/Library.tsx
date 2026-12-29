import { Disc } from './Disc'
import { useRef, useState, memo, useCallback, useEffect } from 'react'
import { tone } from './color'
import {
  useReactTable,
  getCoreRowModel,
  getSortedRowModel,
  type ColumnDef,
  type SortingFn,
} from '@tanstack/react-table'
import * as Menu from '@radix-ui/react-dropdown-menu'
import * as Dialog from '@radix-ui/react-dialog'
import { TrackInfo } from './TrackInfo'
import { Palette } from './Selection'
import { deleteTracks } from '../library/actions'
import { ArrowUp, ArrowDown, Ellipsis, Trash2, Music2, Plus, CheckCircle2 } from 'lucide-react'
import { type Editor } from '@tiptap/core'
import { useSession } from '../project/session'
import { type Track, cues, label } from '../project/model'
import { useTransport } from '../audio/transport'
import { seconds } from '../audio/engine'
import { addMusic, changeTrack } from '../library/actions'
import { beginDrag } from '../editor/drag'
import { insertTrack } from '../editor/cues'
import { Button } from './Button'
import { NameInput } from './NameInput'
import s from './shell.module.css'
import m from './music.module.css'

const names = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' })
const byName: SortingFn<Track> = (a, b, id) =>
  names.compare(a.getValue<string>(id), b.getValue<string>(id))
const columns: ColumnDef<Track>[] = [
  { accessorKey: 'file', header: 'Файл', sortingFn: byName },
  { accessorKey: 'label', header: 'Тег', sortingFn: byName },
  { accessorKey: 'color', header: 'Цвет', sortingFn: 'text' },
  { accessorKey: 'duration', header: 'Время', sortingFn: 'basic' },
  { accessorKey: 'addedAt', header: 'Добавлено', sortingFn: 'basic' },
]

function Cell({ track, field }: { track: Track; field: 'file' | 'label' }) {
  const cell = useRef<HTMLSpanElement>(null)
  const [editing, setEditing] = useState(false)
  const read = useSession((t) => t.read)
  const text = track[field]
  if (editing && !read)
    return (
      <NameInput
        focusAfter={cell}
        label={field === 'file' ? 'Имя файла' : 'Имя тега'}
        value={text}
        cancel={() => setEditing(false)}
        confirm={(value) => {
          changeTrack(track.id, { [field]: value })
          setEditing(false)
        }}
      />
    )
  return (
    <span
      ref={cell}
      className={m.ellipsis}
      title={text || track.file}
      tabIndex={0}
      onFocus={(e) => e.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' })}
      onDoubleClick={() => !read && setEditing(true)}
      onKeyDown={(e) => {
        if (!e.nativeEvent.isComposing && !read && e.key === 'F2') setEditing(true)
      }}
    >
      {text || '—'}
    </span>
  )
}
const Row = memo(function Row({
  track,
  editor,
  checked,
  toggle,
  details,
}: {
  track: Track
  editor: Editor
  checked: boolean
  toggle: (id: string) => void
  details: (id: string) => void
}) {
  const read = useSession((t) => t.read)
  const state = useTransport((t) => t.ready[track.id])
  const active = useTransport((t) => t.playing.some((v) => v.id === track.id))
  return (
    <div
      className={s.columns + ' ' + m.row}
      data-track={track.id}
      title={state}
      onContextMenu={(e) => {
        e.preventDefault()
        details(track.id)
      }}
      data-active={active}
      style={tone(track.color)}
      onPointerDown={(e) => {
        if (!(e.target as HTMLElement).closest('input,button')) beginDrag(e, editor, track)
      }}
      onKeyDown={(e) => {
        if (
          !e.nativeEvent.isComposing &&
          !read &&
          e.key === 'Enter' &&
          e.target instanceof HTMLSpanElement
        )
          insertTrack(editor, track.id)
      }}
    >
      <input
        type="checkbox"
        disabled={read}
        checked={checked}
        onChange={() => toggle(track.id)}
        aria-label={'Выбрать ' + track.file}
      />
      <Disc track={track} />
      <Cell track={track} field="file" />
      <Cell track={track} field="label" />
      <Menu.Root>
        <Menu.Trigger className={m.paint} disabled={read} aria-label={'Цвет ' + label(track)}>
          <span className={m.dot} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content className={s.menu}>
            <Palette track={track} />
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <span>{seconds(track.duration)}</span>
      <span>
        {new Date(track.addedAt).toLocaleDateString('ru-RU', {
          day: '2-digit',
          month: '2-digit',
          year: '2-digit',
        })}
      </span>
      <Button
        icon={Ellipsis}
        aria-label={'Сведения о записи ' + track.file}
        label="Сведения о записи"
        onClick={() => details(track.id)}
      />
    </div>
  )
})
function DeleteTracksDialog({
  ids,
  cancel,
  confirm,
}: {
  ids: Set<string>
  cancel: () => void
  confirm: () => void
}) {
  const doc = useSession((t) => t.project.document)
  const count = cues(doc).filter((cue) => ids.has(cue.trackId)).length
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) cancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={m.backdrop} />
        <Dialog.Content className={`${m.dialog} ${s.prompt}`}>
          <Dialog.Title>{ids.size === 1 ? 'Удалить запись?' : 'Удалить записи?'}</Dialog.Title>
          <Dialog.Description>
            Из фонотеки будут удалены записи ({ids.size}), из документа — связанные теги ({count}).
            Исходные файлы останутся на месте.
          </Dialog.Description>
          <div className={s.actions}>
            <button onClick={cancel}>Отмена</button>
            <button className={s.primary} onClick={confirm}>
              Удалить
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Library({ editor }: { editor: Editor }) {
  const input = useRef<HTMLInputElement>(null)
  const tracks = useSession((t) => t.project.tracks),
    read = useSession((t) => t.read)
  const ready = useTransport((t) => Object.values(t.ready).filter((v) => v === 'готово').length)
  const [info, setInfo] = useState<string>()
  const [pendingDelete, setPendingDelete] = useState<Set<string>>()
  const track = tracks.find((t) => t.id === info)
  const table = useReactTable({
    data: tracks,
    columns,
    getRowId: (t) => t.id,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    sortDescFirst: false,
    enableMultiSort: false,
  })
  const ids = new Set(table.getSelectedRowModel().rows.map((row) => row.id))
  const toggle = useCallback((id: string) => table.getRow(id)?.toggleSelected(), [table])
  const initial = useSession((t) => t.initial)
  useEffect(() => {
    table.resetRowSelection()
    table.resetSorting()
    setInfo(undefined)
    setPendingDelete(undefined)
  }, [initial, table])
  return (
    <aside className={s.library}>
      <div className={s.libHead}>
        <strong>Музыка</strong>
        <small>{tracks.length}</small>
        <div className={s.spacer} />
        {ids.size > 0 && !read && (
          <Button icon={Trash2} label="Удалить записи" onClick={() => setPendingDelete(ids)}>
            Удалить {ids.size}
          </Button>
        )}
        <input
          type="file"
          ref={input}
          accept="audio/*,.m4a,.flac,.opus,.ogg,.aac"
          hidden
          multiple
          disabled={read}
          onChange={(e) => {
            void addMusic(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
        <Button
          icon={Plus}
          label="Добавить"
          disabled={read}
          className={s.primary}
          onClick={() => input.current?.click()}
        >
          Добавить
        </Button>
      </div>
      <div className={s.tableArea}>
        <div className={s.columns + ' ' + m.head}>
          <input
            type="checkbox"
            disabled={read || !tracks.length}
            checked={table.getIsAllRowsSelected()}
            ref={(el) => {
              if (el) el.indeterminate = table.getIsSomeRowsSelected()
            }}
            onChange={table.getToggleAllRowsSelectedHandler()}
            aria-label="Выбрать все записи"
          />
          <span />
          {table.getFlatHeaders().map(({ id, column }) => {
            const direction = column.getIsSorted()
            const title = String(column.columnDef.header)
            const Arrow = direction === 'desc' ? ArrowDown : ArrowUp
            const next =
              direction === 'asc'
                ? 'По убыванию'
                : direction === 'desc'
                  ? 'Исходный порядок'
                  : 'По возрастанию'
            return (
              <button
                key={id}
                className={m.sort}
                type="button"
                aria-label={'Сортировка · ' + title}
                aria-pressed={!!direction}
                aria-description={
                  direction === 'asc'
                    ? 'По возрастанию'
                    : direction === 'desc'
                      ? 'По убыванию'
                      : 'Без сортировки'
                }
                title={title + ' · ' + next}
                data-sort={direction || undefined}
                onClick={column.getToggleSortingHandler()}
              >
                {title}
                <Arrow size={11} aria-hidden="true" />
              </button>
            )
          })}
        </div>
        {table.getRowModel().rows.map((row) => (
          <Row
            key={row.id}
            track={row.original}
            editor={editor}
            checked={row.getIsSelected()}
            toggle={toggle}
            details={setInfo}
          />
        ))}
        {!tracks.length && (
          <div className={s.empty}>
            <Music2 size={21} />
            {read ? 'В фонотеке нет записей' : 'Перетащите сюда аудиофайлы'}
          </div>
        )}
      </div>
      {!!tracks.length && (
        <div className={m.summary}>
          <CheckCircle2 size={14} />
          Готово {ready} из {tracks.length}
        </div>
      )}
      {track && <TrackInfo track={track} editor={editor} close={() => setInfo(undefined)} />}
      {pendingDelete && !read && (
        <DeleteTracksDialog
          ids={pendingDelete}
          cancel={() => setPendingDelete(undefined)}
          confirm={() => {
            if (deleteTracks(pendingDelete, editor)) table.resetRowSelection()
            setPendingDelete(undefined)
          }}
        />
      )}
    </aside>
  )
}
