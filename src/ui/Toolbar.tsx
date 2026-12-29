import { useEditorState, type Editor } from '@tiptap/react'
import { useRef, useEffect, useState } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Minus,
  Plus,
  Redo2,
  Underline,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useSession, master, patch, travel } from '../project/session'
import { Button } from './Button'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { Tag } from 'lucide-react'
import { label } from '../project/model'
import { insertTrack } from '../editor/cues'
import style from './shell.module.css'
function px(value?: string) {
  if (!value) return 0
  return Math.round(parseFloat(value) * (value.endsWith('pt') ? 4 / 3 : 1) * 100) / 100
}

export function Toolbar({ editor }: { editor: Editor }) {
  const colorPicker = useRef<HTMLInputElement>(null)
  const marker = useRef<HTMLInputElement>(null)
  const [highlightColor, changeHighlight] = useState('#ffcfeb')
  useEffect(() => {
    const input = colorPicker.current!
    const commit = () => {
      if (editor.isEditable) editor.chain().focus().setColor(input.value).run()
    }
    const background = marker.current!
    const apply = () => {
      changeHighlight(background.value)
      if (editor.isEditable) editor.chain().focus().setHighlight({ color: background.value }).run()
    }
    background.addEventListener('change', apply)
    input.addEventListener('change', commit)
    return () => {
      input.removeEventListener('change', commit)
      background.removeEventListener('change', apply)
    }
  }, [editor])
  const tracks = useSession((t) => t.project.tracks)
  const read = useSession((s) => s.read || s.project.document.kind === 'pdf')
  const undo = useSession((s) => s.past.length > 0 && !s.read),
    redo = useSession((s) => s.future.length > 0 && !s.read)
  const zoom = useSession((s) => s.zoom)
  const muted = useSession((s) => s.muted),
    volume = useSession((s) => s.volume)
  const format = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      highlight: e.isActive('highlight'),
      font: String(e.getAttributes('textStyle').fontFamily ?? 'Segoe UI').replace(/["']/g, ''),
      size: px(e.getAttributes('textStyle').fontSize) || 16,
      color: e.getAttributes('textStyle').color ?? '#222326',
    }),
  })
  const chain = () => editor.chain().focus()
  const indent = (amount: number) => {
    const type = editor.isActive('heading') ? 'heading' : 'paragraph'
    const before = px(editor.getAttributes(type).indent) || 0
    chain()
      .updateAttributes(type, { indent: Math.max(0, before + amount) + 'px' })
      .run()
  }
  return (
    <div className={style.toolbar} aria-label="Инструменты">
      <Button icon={Undo2} label="Отменить · Ctrl+Z" disabled={!undo} onClick={() => travel('undo')} />
      <Button
        icon={Redo2}
        label="Повторить · Ctrl+Shift+Z"
        disabled={!redo}
        onClick={() => travel('redo')}
      />
      <span className={style.line} />
      <fieldset disabled={read} className={style.format}>
        <select
          aria-label="Шрифт"
          value={format.font}
          onChange={(e) => chain().setFontFamily(e.target.value).run()}
        >
          {Array.from(
            new Set([
              'Inter Variable',
              'Arial',
              'Georgia',
              'Segoe UI',
              'Times New Roman',
              'Courier New',
              format.font,
            ]),
          ).map((f) => (
            <option key={f} value={f}>
              {f.replace(' Variable', '')}
            </option>
          ))}
        </select>
        <select
          aria-label="Размер шрифта"
          value={format.size}
          onChange={(e) =>
            chain()
              .setFontSize(e.target.value + 'px')
              .run()
          }
        >
          {Array.from(new Set([10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 42, 48, 56, 64, format.size]))
            .sort((a, b) => a - b)
            .map((n) => (
              <option key={n}>{n}</option>
            ))}
        </select>
        <Button
          icon={Bold}
          label="Полужирный"
          aria-pressed={format.bold}
          onClick={() => chain().toggleBold().run()}
        />
        <Button
          icon={Italic}
          label="Курсив"
          aria-pressed={format.italic}
          onClick={() => chain().toggleItalic().run()}
        />
        <Button
          icon={Underline}
          label="Подчёркивание"
          aria-pressed={format.underline}
          onClick={() => chain().toggleUnderline().run()}
        />
        <label className={style.letter} title="Цвет текста">
          A
          <input type="color" aria-label="Цвет текста" ref={colorPicker} defaultValue={format.color} />
        </label>
        <Button
          icon={Highlighter}
          label="Выделение"
          aria-pressed={format.highlight}
          onClick={() =>
            format.highlight
              ? chain().unsetHighlight().run()
              : chain().setHighlight({ color: highlightColor }).run()
          }
        />
        <label className={style.letter} title="Цвет выделения" style={{ padding: '0 2px' }}>
          <span
            style={{
              display: 'block',
              width: 12,
              height: 14,
              borderRadius: 3,
              background: highlightColor,
              border: '1px solid var(--line)',
            }}
          />
          <input type="color" aria-label="Цвет выделения" ref={marker} defaultValue={highlightColor} />
        </label>
        <span className={style.line} />
        <Button
          icon={AlignLeft}
          label="По левому краю"
          onClick={() => chain().setTextAlign('left').run()}
        />
        <Button
          icon={AlignCenter}
          label="По центру"
          onClick={() => chain().setTextAlign('center').run()}
        />
        <Button
          icon={AlignRight}
          label="По правому краю"
          onClick={() => chain().setTextAlign('right').run()}
        />
        <Button icon={List} label="Список" onClick={() => chain().toggleBulletList().run()} />
        <Button icon={ListOrdered} label="Нумерация" onClick={() => chain().toggleOrderedList().run()} />
        <Button icon={IndentDecrease} label="Уменьшить отступ" onClick={() => indent(-24)} />
        <Button icon={IndentIncrease} label="Увеличить отступ" onClick={() => indent(24)} />
        <Menu.Root>
          <Menu.Trigger disabled={read || !tracks.length} aria-label="Вставить тег" title="Вставить тег">
            <Tag size={16} />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content className={style.menu}>
              {tracks.map((t) => (
                <Menu.Item key={t.id} onSelect={() => insertTrack(editor, t.id)}>
                  {label(t)}
                </Menu.Item>
              ))}
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </fieldset>
      <div className={style.spacer} />
      <div className={style.group}>
        <Button
          icon={Minus}
          label="Уменьшить масштаб"
          onClick={() => patch({ zoom: zoom === 80 ? 75 : zoom === 75 ? 70 : Math.max(50, zoom - 10) })}
        />
        <button title="Сбросить масштаб" onClick={() => patch({ zoom: 100 })}>
          {zoom}%
        </button>
        <Button
          icon={Plus}
          label="Увеличить масштаб"
          onClick={() => patch({ zoom: zoom === 70 ? 75 : zoom === 75 ? 80 : Math.min(250, zoom + 10) })}
        />
        <span className={style.line} />
        <Button
          icon={muted || !volume ? VolumeX : Volume2}
          label="Мастер-звук"
          aria-pressed={muted}
          onClick={() => master(volume, !muted)}
        />
        <input
          type="range"
          aria-label="Мастер-громкость"
          min={0}
          max={100}
          value={volume}
          onChange={(e) => master(e.target.valueAsNumber)}
        />
        <output>{muted ? 'Выкл.' : volume + '%'}</output>
      </div>
    </div>
  )
}
