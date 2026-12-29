import * as Dialog from '@radix-ui/react-dialog'
import { useState } from 'react'
import { useFilePrompt, type NamePrompt } from '../app/files'
import { applyUpdate, deferUpdate, useUpdate } from '../app/updates'
import { useTransport } from '../audio/transport'
import { dirty, useSession } from '../project/session'
import m from './music.module.css'
import s from './shell.module.css'

function ProjectNameDialog({ initial, answer }: NamePrompt) {
  const [value, setValue] = useState(initial)
  const folders = typeof window.showDirectoryPicker === 'function'
  const submit = (zip: boolean) => {
    if (value.trim()) answer({ name: value.trim(), zip })
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) answer(null)
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={m.backdrop} />
        <Dialog.Content
          className={`${m.dialog} ${s.prompt}`}
          onPointerDownOutside={(e) => e.preventDefault()}
        >
          <Dialog.Title>Сохранить проект как</Dialog.Title>
          <Dialog.Description>
            {folders
              ? 'Укажите название проекта и выберите, где создать его папку.'
              : 'Браузер не поддерживает выбор папки. Скачайте копию проекта и распакуйте ZIP на компьютере.'}
          </Dialog.Description>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit(!folders)
            }}
          >
            <input
              className={s.projectName}
              aria-label="Название папки проекта"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onFocus={(e) => e.target.select()}
            />
            <div className={s.actions}>
              <button type="button" onClick={() => answer(null)}>
                Отмена
              </button>
              {folders && (
                <button type="button" disabled={!value.trim()} onClick={() => submit(true)}>
                  Скачать ZIP
                </button>
              )}
              <button className={s.primary} disabled={!value.trim()} type="submit">
                {folders ? 'Выбрать папку' : 'Скачать ZIP'}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function ProjectDialogs() {
  const namePrompt = useFilePrompt((t) => t.namePrompt)
  const prompt = useFilePrompt((t) => t.prompt)
  const { candidate, deferred, applying } = useUpdate()
  const silent = useTransport((s) => !s.playing.length)
  const paused = useSession((s) => !s.read && !s.busy && !s.importing && !s.dropping)
  const unsaved = useSession(dirty)
  const name = useSession((s) => s.project.name)
  const saved = useSession((s) => !!s.saved)
  if (namePrompt) return <ProjectNameDialog {...namePrompt} />
  if (!prompt && (!candidate || deferred || !paused || !silent)) return null
  const cancel = () => (prompt ? prompt.answer('cancel') : deferUpdate())
  const choose = prompt?.kind === 'folder'
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) cancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={m.backdrop} />
        <Dialog.Content
          className={`${m.dialog} ${s.prompt}`}
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          {prompt ? (
            <>
              <Dialog.Title>
                {choose ? 'Проект сохранён' : saved ? 'Сохранить изменения?' : 'Сохранить проект?'}
              </Dialog.Title>
              <Dialog.Description>
                {choose
                  ? 'Выберите папку проекта, который хотите открыть.'
                  : `Если продолжить без сохранения, изменения в проекте «${name}» будут потеряны.`}
              </Dialog.Description>
              <div className={s.actions}>
                <button onClick={cancel}>Отмена</button>
                {!choose && <button onClick={() => prompt.answer('discard')}>Не сохранять</button>}
                <button className={s.primary} onClick={() => prompt.answer(choose ? 'choose' : 'save')}>
                  {choose ? 'Выбрать папку' : 'Сохранить'}
                </button>
              </div>
            </>
          ) : (
            <>
              <Dialog.Title>Доступно обновление</Dialog.Title>
              <Dialog.Description>
                {unsaved
                  ? 'Сохраните проект перед обновлением. Затем выберите «Обновить приложение» в меню «Файл».'
                  : 'Новая версия Scenario-rio готова. Приложение перезапустится после обновления.'}
              </Dialog.Description>
              <div className={s.actions}>
                <button disabled={applying} onClick={deferUpdate}>
                  Не сейчас
                </button>
                <button
                  className={s.primary}
                  disabled={unsaved || applying}
                  onClick={() => void applyUpdate()}
                >
                  {applying ? 'Обновляем…' : 'Обновить'}
                </button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
