import * as Dialog from '@radix-ui/react-dialog'
import { useState, useRef } from 'react'
import { BookOpen } from 'lucide-react'
import { checkShow } from '../app/checklist'
import { useSession, session, patch } from '../project/session'
import { Button } from './Button'
import m from './music.module.css'
import s from './shell.module.css'

export function ShowMode() {
  const read = useSession((state) => state.read)
  const importing = useSession((s) => s.importing)
  const busy = useSession((s) => s.busy)
  const [warnings, setWarnings] = useState<string[]>([])
  const [checking, setChecking] = useState(false)
  const [checkedAt, setCheckedAt] = useState('')
  const project = useSession((s) => s.project)
  const attempt = useRef(0)
  const blocked = !!importing || busy
  function close() {
    attempt.current++
    setChecking(false)
    setWarnings([])
  }
  function enter() {
    close()
    patch({ read: true, selected: [] })
  }
  async function check() {
    const id = ++attempt.current
    setChecking(true)
    const messages = await checkShow().catch(() => ['Не удалось проверить доступность файлов'])
    if (attempt.current !== id) return
    const current = session()
    if (current.project !== project || current.busy || current.importing) return close()
    if (!messages.length) return enter()
    setWarnings(messages)
    setCheckedAt(new Date().toLocaleTimeString('ru-RU'))
    setChecking(false)
  }
  return (
    <>
      <Button
        icon={BookOpen}
        aria-pressed={read}
        aria-busy={checking}
        disabled={!read && (checking || blocked)}
        label={read ? 'Редактировать' : 'Эфир'}
        onClick={() => (read ? patch({ read: false }) : void check())}
      >
        <span>{read ? 'Редактировать' : 'Эфир'}</span>
      </Button>
      <Dialog.Root
        open={warnings.length > 0}
        onOpenChange={(open) => {
          if (!open) close()
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={m.backdrop} />
          <Dialog.Content className={m.dialog} aria-describedby={undefined}>
            <div className={m.selection}>
              <Dialog.Title>Проверка перед эфиром</Dialog.Title>
            </div>
            <div className={m.report}>
              {blocked ? (
                'Завершаем работу с файлами…'
              ) : checking ? (
                'Проверяем проект…'
              ) : (
                <ul>
                  {warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
              {!checking && !blocked && (
                <p>
                  Проверено записей — {project.tracks.length} · {checkedAt}
                </p>
              )}
              {import.meta.env.DEV && <p>В режиме разработки доступ без сети не проверяется.</p>}
              <p>Текст и теги будут защищены от правок. Звук продолжит играть.</p>
            </div>
            <div className={m.selection}>
              <button onClick={close}>К редактированию</button>
              <button onClick={check} disabled={checking || blocked}>
                Проверить снова
              </button>
              <button className={s.primary} disabled={checking || blocked} onClick={enter}>
                В эфир
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}
