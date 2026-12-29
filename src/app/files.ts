import { newProject, uniqueFile, type Manifest, type Project } from '../project/model'
import { create } from 'zustand'
import {
  session,
  patch,
  dirty,
  openProject,
  notify,
  bindSaved,
  preserveHistory,
} from '../project/session'
import { folderStore, readManifest } from '../storage/folder'
import { same } from '../storage/revisions'
import { getSchema } from '@tiptap/core'
import { extensions } from '../editor/schema'
import { audio } from '../audio/transport'

import type { Binding } from '../project/ports'
import { drafts } from '../storage/local'
import { rememberProject, releaseDraft, takeDraft, copySources } from './recovery'
let binding: Binding | undefined
export const currentFolder = () => binding
export function errorText(e: unknown) {
  if (e instanceof SyntaxError)
    return 'Повреждены данные проекта. Проверьте папку или откройте резервную копию.'
  if (e instanceof DOMException) {
    if (e.name === 'AbortError') return 'Выбор отменён'
    if (e.name === 'NotAllowedError')
      return 'Нет разрешения. Предоставьте доступ или сохраните проект в другую папку.'
    if (e.name === 'QuotaExceededError') return 'Недостаточно свободного места'
    if (e.name === 'NoModificationAllowedError')
      return 'Проект занят другим окном. Повторите сохранение позже.'
    if (e.name === 'NotFoundError') return 'Не найдена папка проекта или обязательный файл'
    if (e.name === 'NotReadableError') return 'Файл недоступен. Проверьте диск и права доступа.'
  }
  return e instanceof Error && e.name !== 'ZodError'
    ? e.message
    : 'Проверьте имя, структуру проекта и данные файлов'
}
async function picker(mode: FileSystemPermissionMode) {
  if (!window.showDirectoryPicker)
    throw Error('Для работы с папками откройте приложение в настольном Chrome или Edge')
  return window.showDirectoryPicker({ mode, id: 'scenario-project' })
}
let saving: Promise<boolean> | undefined
let repeat = false
export function saveProject(copy = false): Promise<boolean> {
  if (saving) {
    if (useFilePrompt.getState().namePrompt) return saving
    if (copy) {
      notify('Дождитесь завершения записи перед выбором другой папки')
      return Promise.resolve(false)
    }
    repeat = true
    return saving
  }
  saving = runSaves(copy).finally(() => {
    saving = undefined
    repeat = false
  })
  return saving
}
async function runSaves(copy: boolean) {
  do {
    repeat = false
    if (!(await saveOnce(copy))) return false
    copy = false
  } while (repeat && dirty(session()))
  return true
}
async function saveOnce(copy: boolean) {
  document.querySelector<HTMLInputElement>('[data-name-input]:focus')?.blur()
  const current = session()
  if (current.busy) return false
  patch({ busy: true })
  try {
    const snapshot = current.project
    let output: Project = snapshot
    let target: FileSystemDirectoryHandle, previous: Manifest | undefined
    if (copy || !binding) {
      const choice = await askProjectName(binding ? snapshot.name + ' — копия' : snapshot.name)
      if (!choice) return false
      const safe = uniqueFile(choice.name, [])
      const parent = choice.zip ? null : await picker('readwrite')
      if (parent && binding && (await binding.root.resolve(parent)) !== null)
        throw Error('Выберите папку за пределами текущего проекта')
      const sources = await copySources(snapshot)
      output = {
        ...sources,
        id: crypto.randomUUID(),
        name: safe,
        source: snapshot.source === 'Сценарий.docx' ? uniqueFile(safe + '.docx', []) : snapshot.source,
      }
      if (!parent) {
        const { downloadCopy } = await import('../storage/download')
        await downloadCopy(output)
        notify('Запрошено скачивание ZIP. Распакуйте архив, чтобы открыть папку проекта.')
        // A download has no writable handle and cannot confirm a disk commit.
        return false
      }
      target = await parent.getDirectoryHandle(safe, { create: true })
    } else {
      target = binding.root
      if ((await target.requestPermission({ mode: 'readwrite' })) !== 'granted')
        throw new DOMException('', 'NotAllowedError')
      previous = binding.manifest
    }
    let accepted = snapshot
    const manifest = await folderStore.save(target, output, previous, (files) => {
      accepted = preserveHistory(files)?.get(snapshot) ?? snapshot
    })
    // A committed revision is the base for retries even if opening a media
    // file for the verification pass fails. Keep unsaved edits in the session.
    if (previous) binding = { root: target, manifest }
    const result = await folderStore.load(target, previous ? current.saved : undefined)
    if (!same(result.manifest, manifest))
      throw Error('Во время сохранения проект изменился. Сохраните копию.')
    if (result.warnings.length) throw Error(result.warnings.join('. '))
    binding = { root: target, manifest }
    void rememberProject(binding)
    bindSaved(accepted, {
      ...output,
      audio: result.project.audio,
      assets: result.project.assets,
      original: result.project.original,
    })
    notify(
      dirty(session())
        ? 'Есть новые несохранённые изменения'
        : 'Проект записан на диск · ' + target.name,
    )
    return true
  } catch (error) {
    notify(errorText(error))
    return false
  } finally {
    patch({ busy: false })
  }
}
type Choice = 'save' | 'discard' | 'cancel' | 'choose'
type Prompt = { kind: 'unsaved' | 'folder'; answer: (choice: Choice) => void }
type Destination = { name: string; zip: boolean } | null
export type NamePrompt = { initial: string; answer: (name: Destination) => void }
export const useFilePrompt = create<{ prompt?: Prompt; namePrompt?: NamePrompt }>(() => ({}))
function askProjectName(initial: string) {
  return new Promise<Destination>((resolve) => {
    useFilePrompt.setState({
      namePrompt: {
        initial,
        answer(name) {
          useFilePrompt.setState({ namePrompt: undefined })
          resolve(name)
        },
      },
    })
  })
}
function ask(kind: Prompt['kind']) {
  return new Promise<Choice>((resolve) => {
    useFilePrompt.setState({
      prompt: {
        kind,
        answer(choice) {
          useFilePrompt.setState({ prompt: undefined })
          resolve(choice)
        },
      },
    })
  })
}
async function canLeave(needsPicker = false) {
  if (session().read || session().busy || session().importing || useFilePrompt.getState().prompt)
    return false
  document.querySelector<HTMLInputElement>('[data-name-input]:focus')?.blur()
  if (!dirty(session())) return true
  const choice = await ask('unsaved')
  if (choice === 'discard') return true
  if (choice !== 'save' || !(await saveProject()) || dirty(session())) return false
  // The first save may consume the user gesture needed for the second picker.
  if (needsPicker && !navigator.userActivation.isActive)
    return (await ask('folder')) === 'choose' && !dirty(session())
  return true
}
export async function createProject() {
  if (!(await canLeave())) return
  audio.stop()
  binding = undefined
  openProject(newProject(getSchema(extensions).topNodeType.createAndFill()!))
}
export async function loadProject(recent?: FileSystemDirectoryHandle) {
  if (!(await canLeave(!recent))) return
  const previous = session().project
  patch({ busy: true })
  try {
    const root = recent ?? (await picker('readwrite'))
    if (recent && (await root.requestPermission({ mode: 'read' })) !== 'granted')
      throw new DOMException('', 'NotAllowedError')
    const { project, manifest, warnings } = await folderStore.load(root)
    if (session().project !== previous || session().read)
      throw Error('При открытии изменился текущий документ. Повторите загрузку.')
    audio.stop()
    binding = { root, manifest }
    void rememberProject(binding)
    openProject(project, project)
    if (warnings.length) notify(warnings.join('. '))
  } catch (error) {
    notify(errorText(error))
  } finally {
    patch({ busy: false })
  }
}
export async function restoreProject(id: string) {
  if (!(await canLeave())) return
  const previous = session().project
  patch({ busy: true })
  try {
    const restored = await drafts.restore(id)
    const warning = await accessWarning(restored.binding)
    if (session().project !== previous || session().read)
      throw Error('Сценарий изменился. Повторите восстановление.')
    releaseDraft()
    if (!(await takeDraft(id))) throw Error('Черновик уже открыт в другом окне.')
    audio.stop()
    binding = restored.binding
    openProject(restored.project, undefined, true)
    notify('Черновик восстановлен. ' + (warning || 'Файлы на диске не изменены.'))
  } catch (error) {
    notify(errorText(error))
  } finally {
    patch({ busy: false })
  }
}

export async function accessWarning(target: Binding | undefined) {
  if (!target) return ''
  try {
    if ((await target.root.queryPermission({ mode: 'read' })) !== 'granted')
      return 'Нет доступа к папке проекта'
    if (!same(await readManifest(target.root), target.manifest))
      return 'На диске другая версия проекта. Проверьте изменения и сохраните копию.'
    return ''
  } catch (error) {
    return errorText(error)
  }
}
