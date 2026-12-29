import { ShowMode } from './ShowMode'
import { applyUpdate, useUpdate } from '../app/updates'
import { ProjectDialogs } from './ProjectDialogs'
import { NameInput } from './NameInput'
import { useTransport } from '../audio/transport'
import { Meter } from './Meter'
import { Library } from './Library'
import { Selection } from './Selection'
import { Players, PlaybackStatus } from './Players'
import music from './music.module.css'
import { useState, useMemo, useRef } from 'react'
import { importDocument, exportDocument } from '../app/documents'
import { lazy, Suspense } from 'react'
const PdfView = lazy(() => import('./PdfView'))
import {
  ChevronDown,
  FolderOpen,
  History,
  FileInput,
  FileOutput,
  FilePlus2,
  Save,
  SaveAll,
  Moon,
  Sun,
  PanelRight,
  AudioLines,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { EditorContent, type Editor } from '@tiptap/react'
import { Toolbar } from './Toolbar'
import { Button } from './Button'
import { createProject, saveProject, loadProject, restoreProject } from '../app/files'
import { useLocal, theme, discardDraft } from '../app/recovery'
import { cues, fileName } from '../project/model'
import { edit, notify, patch, useSession, dirty as unsaved } from '../project/session'
import s from './shell.module.css'

function Header() {
  const players = useSession((s) => s.players)
  const input = useRef<HTMLInputElement>(null)
  const pdf = useSession((t) => t.project.format === 'pdf')
  const { recent, theme: mode, status } = useLocal()
  const dark = mode === 'dark'
  const read = useSession((t) => t.read),
    library = useSession((t) => t.library)
  const name = useSession((t) => t.project.name)
  const title = useRef<HTMLElement>(null)
  const [renaming, setRenaming] = useState(false)
  const dirty = useSession(unsaved)
  const saved = useSession((t) => !!t.saved)
  const busy = useSession((t) => t.busy)
  const importing = useSession((t) => !!t.importing)
  const { candidate, applying } = useUpdate()
  const playing = useTransport((s) => !!s.playing.length)
  return (
    <header className={s.head}>
      <img
        width="29"
        height="29"
        alt="Scenario-rio"
        title={`Scenario-rio ${import.meta.env.VITE_APP_VERSION}`}
        src={import.meta.env.BASE_URL + 'scroll.svg'}
      />
      <input
        type="file"
        ref={input}
        data-document-import=""
        hidden
        aria-label="Документ для импорта"
        disabled={read || busy}
        accept=".docx,.txt,.md,.markdown,.html,.htm,.pdf"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          if (file) void importDocument(file)
          e.target.value = ''
        }}
      />
      <Menu.Root>
        <Menu.Trigger>
          Файл
          <ChevronDown size={13} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content className={s.menu} align="start" sideOffset={6}>
            <Menu.Item disabled={read || busy || importing} onSelect={() => void createProject()}>
              <FilePlus2 />
              Новый проект
            </Menu.Item>
            <Menu.Item disabled={read || busy || importing} onSelect={() => void loadProject()}>
              <FolderOpen />
              Открыть…
            </Menu.Item>
            <Menu.Separator />
            <Menu.Item disabled={busy} onSelect={() => void saveProject()}>
              <Save />
              Сохранить<kbd>Ctrl+S</kbd>
            </Menu.Item>
            <Menu.Item disabled={busy} onSelect={() => void saveProject(true)}>
              <SaveAll />
              Сохранить как…<kbd>Ctrl+Shift+S</kbd>
            </Menu.Item>
            <Menu.Sub>
              <Menu.SubTrigger disabled={busy || read || importing || !recent.length}>
                <History />
                Недавние проекты
              </Menu.SubTrigger>
              <Menu.Portal>
                <Menu.SubContent className={s.menu}>
                  {recent.map((r) => (
                    <Menu.Item key={r.id} onSelect={() => void loadProject(r.root)} title={r.name}>
                      {r.name} <kbd>{new Date(r.at).toLocaleDateString('ru')}</kbd>
                    </Menu.Item>
                  ))}
                </Menu.SubContent>
              </Menu.Portal>
            </Menu.Sub>
            <Menu.Separator />
            <Menu.Item disabled={read || busy} onSelect={() => input.current?.click()}>
              <FileInput />
              Импорт документа…
            </Menu.Item>
            <Menu.Sub>
              <Menu.SubTrigger disabled={busy}>
                <FileOutput />
                Экспорт документа…
              </Menu.SubTrigger>
              <Menu.Portal>
                <Menu.SubContent className={s.menu}>
                  <Menu.Item onSelect={() => void exportDocument(false)}>
                    {pdf ? 'Исходный PDF' : 'Без меток'}
                  </Menu.Item>
                  {!pdf && (
                    <Menu.Item onSelect={() => void exportDocument(true)}>
                      С текстовыми метками
                    </Menu.Item>
                  )}
                </Menu.SubContent>
              </Menu.Portal>
            </Menu.Sub>
            <Menu.Separator />
            <Menu.Label className={s.menuLabel}>
              Scenario-rio {import.meta.env.VITE_APP_VERSION}
            </Menu.Label>
            {candidate && !read && !playing && (
              <Menu.Item
                disabled={busy || importing || applying}
                onSelect={() => {
                  if (dirty) useUpdate.setState({ deferred: false })
                  else void applyUpdate()
                }}
              >
                <RefreshCw /> Обновить приложение
              </Menu.Item>
            )}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <div className={s.title} title={name}>
        {renaming && !read ? (
          <NameInput
            label="Название проекта"
            focusAfter={title}
            value={name}
            cancel={() => setRenaming(false)}
            confirm={(value) => {
              setRenaming(false)
              if (!value || value === name) return
              if (!fileName.safeParse(value).success) {
                notify('Недопустимое название проекта. Проверьте длину и символы в имени.')
                return
              }
              edit('renameProject', (p) => ({ ...p, name: value }))
            }}
          />
        ) : (
          <strong
            ref={title}
            tabIndex={read ? undefined : 0}
            onDoubleClick={() => !read && setRenaming(true)}
            onKeyDown={(e) => {
              if (!read && e.key === 'F2') setRenaming(true)
            }}
          >
            {name}
          </strong>
        )}
        {dirty ? (
          <span title={status || 'Не сохранено на диск'} aria-label={status}>
            {' '}
            {status === 'Черновик не сохранён' ? '⚠' : '•'} <small>{status}</small>
          </span>
        ) : (
          saved && <CheckCircle2 size={13} aria-label="Сохранено" />
        )}
      </div>
      <ShowMode />
      <Button
        icon={dark ? Sun : Moon}
        label="Сменить тему"
        onClick={() => {
          theme(dark ? 'light' : 'dark')
        }}
      />
      <Button
        icon={AudioLines}
        label="Плееры"
        aria-pressed={players}
        onClick={() => patch({ players: !players })}
      />
      <Button
        icon={PanelRight}
        label="Фонотека"
        aria-expanded={library}
        onClick={() => patch({ library: !library })}
      />
    </header>
  )
}
function Status() {
  const doc = useSession((t) => t.project.document),
    read = useSession((t) => t.read),
    offline = useSession((t) => t.offline)
  const count = useMemo(() => cues(doc).length, [doc])
  return (
    <footer className={s.status}>
      <span
        title={
          import.meta.env.DEV
            ? 'Режим разработки требует подключения к локальному серверу'
            : offline
              ? 'Для работы без сети всё готово'
              : 'Автономная работа ещё не подтверждена'
        }
      >
        {read ? 'Эфир' : 'Редактирование'}
      </span>
      <span>·</span>
      <span>Тегов {count}</span>
      <div className={s.spacer} />
      <PlaybackStatus />
      <div className={s.meter}>
        <Meter />
      </div>
      <span className={s.line} />
      <span className={s.keys}>
        <kbd>Alt ← →</kbd> Фокус <kbd>+</kbd> <kbd>−</kbd> Громкость
      </span>
      <kbd>F8</kbd> Затухание <kbd>Esc</kbd> Стоп всё
    </footer>
  )
}
export function Shell({ editor }: { editor: Editor }) {
  const [later, setLater] = useState(false)
  const draft = useLocal((t) => t.available[0])
  const canRestore = useSession((t) => !t.busy && !t.read)
  const library = useSession((t) => t.library),
    zoom = useSession((t) => t.zoom)
  const dropping = useSession((t) => t.dropping)
  const pdf = useSession((t) => (t.project.document.kind === 'pdf' ? t.project.document : undefined))
  const original = useSession((t) => t.project.original)
  const failures = useSession((t) => t.failures)
  const players = useSession((t) => t.players),
    notice = useSession((t) => t.notice)
  return (
    <main className={s.shell}>
      <Header />
      <ProjectDialogs />
      {draft && !later && canRestore && (
        <div className={s.recovery}>
          <span>
            Черновик «{draft.name}» · {new Date(draft.at).toLocaleString('ru')}
          </span>
          <button className={s.primary} onClick={() => void restoreProject(draft.id)}>
            Восстановить
          </button>
          <button onClick={() => setLater(true)}>Позже</button>
          <button
            onClick={() => {
              if (confirm('Удалить этот локальный черновик?')) void discardDraft(draft.id)
            }}
          >
            Удалить черновик
          </button>
        </div>
      )}
      <Toolbar editor={editor} />
      {players && <Players />}
      <Group orientation="horizontal" className={s.workspace}>
        <Panel id="document" minSize="30%">
          <div className={s.editPane}>
            <Selection editor={editor} />
            <article data-document="" className={s.document}>
              <div hidden={!!pdf} style={{ zoom: zoom / 100 }}>
                <EditorContent editor={editor} />
              </div>
              {pdf && original && (
                <Suspense fallback="Открываем PDF…">
                  <div style={{ zoom: zoom / 100 }}>
                    <PdfView editor={editor} file={original} pins={pdf.pins} />
                  </div>
                </Suspense>
              )}
            </article>
          </div>
        </Panel>
        {library && <Separator className={s.separator} />}
        {library && (
          <Panel id="library" defaultSize="44%" minSize="24%">
            <Library editor={editor} />
          </Panel>
        )}
      </Group>
      <Status />
      {dropping && <div className={music.drop}>Добавить в фонотеку</div>}
      {failures.length > 0 && (
        <section role="alert" className={s.failure}>
          <strong>Пропущено файлов · {failures.length}</strong>
          <button onClick={() => patch({ failures: [] })}>Закрыть</button>
          <ul>
            {failures.map((failure, i) => (
              <li key={i}>{failure}</li>
            ))}
          </ul>
        </section>
      )}
      {notice && (
        <div role="status" className={s.notice}>
          {notice}
        </div>
      )}
    </main>
  )
}
