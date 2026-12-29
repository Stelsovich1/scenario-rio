import { create } from 'zustand'
import { fadeTimes, FADE_SECONDS } from '../audio/engine'
import {
  drafts,
  preferences,
  recentProjects,
  recoverable,
  recoverSources,
  remember,
  type Preferences,
  type Recent,
} from '../storage/local'
import { dirty, session, patch, useSession, notify } from '../project/session'
import type { Binding } from '../project/ports'
import type { Project } from '../project/model'

interface LocalState {
  recent: Recent[]
  available: { id: string; name: string; at: number }[]
  status: string
  theme: string
}
export const useLocal = create<LocalState>(() => ({
  recent: [],
  available: [],
  status: '',
  theme: document.documentElement.dataset.theme ?? 'light',
}))
const update = useLocal.setState
let active = '',
  unlock: (() => void) | undefined
let queue = Promise.resolve()
export async function copySources(project: Project) {
  await queue
  return recoverSources(active, project)
}
let timer: number | undefined
export function theme(value: string) {
  document.documentElement.dataset.theme = value
  update({ theme: value })
}
export async function rememberProject(binding: Binding) {
  try {
    await remember(binding)
    update({ recent: await recentProjects() })
  } catch {
    notify('Не удалось обновить недавние проекты')
  }
}
function enqueue(task: () => Promise<void>) {
  queue = queue.then(task).catch(() => {
    update({ status: 'Черновик не сохранён' })
    notify('Не удалось записать черновик. Проверьте свободное место и сохраните проект на диск.')
  })
}
export function releaseDraft() {
  clearTimeout(timer)
  const id = active
  const release = unlock
  active = ''
  unlock = undefined
  update({ status: '' })
  if (id)
    enqueue(async () => {
      try {
        await drafts.discard(id)
      } finally {
        release?.()
      }
    })
}
export async function discardDraft(id: string) {
  try {
    await navigator.locks.request('draft:' + id, { ifAvailable: true }, async (lock) => {
      if (!lock) throw Error()
      await drafts.discard(id)
    })
    update({ available: await recoverable() })
  } catch {
    notify('Не удалось удалить черновик. Проверьте, не открыт ли он в другом окне.')
  }
}
export async function takeDraft(id: string = crypto.randomUUID()) {
  const ready = Promise.withResolvers<boolean>()
  void navigator.locks
    .request('draft:' + id, { ifAvailable: true }, async (lock) => {
      if (!lock) {
        ready.resolve(false)
        return
      }
      const done = Promise.withResolvers<void>()
      unlock = done.resolve
      active = id
      update((s) => ({ available: s.available.filter((d) => d.id !== id) }))
      ready.resolve(true)
      await done.promise
    })
    .catch(() => ready.resolve(false))
  return ready.promise
}
export function connectLocal(binding: () => Binding | undefined) {
  const initial = session()
  const settings = (): Preferences => {
    const { volume, muted, zoom, players, library, fadeSeconds } = session()
    return { volume, muted, zoom, players, library, fadeSeconds, theme: useLocal.getState().theme }
  }
  let stored = JSON.stringify(settings())
  void (async () => {
    try {
      const value = await preferences.get('ui')
      if (value && stored === JSON.stringify(settings()) && session().project === initial.project) {
        const { theme: mode, fadeSeconds, ...rest } = value
        theme(mode)
        patch({
          ...rest,
          fadeSeconds: fadeSeconds && fadeTimes.includes(fadeSeconds) ? fadeSeconds : FADE_SECONDS,
        })
        stored = JSON.stringify(settings())
      }
      update({ available: await recoverable(), recent: await recentProjects() })
    } catch {
      notify('Локальное хранилище недоступно. Сохраняйте изменения на диск.')
    }
  })()
  let prefsTimer = 0
  function prefs() {
    const snapshot = settings()
    if (JSON.stringify(snapshot) === stored) return
    stored = JSON.stringify(snapshot)
    clearTimeout(prefsTimer)
    prefsTimer = window.setTimeout(
      () => void preferences.put(snapshot, 'ui').catch(() => notify('Не удалось сохранить настройки')),
      160,
    )
  }
  const flush = () => {
    clearTimeout(timer)
    if (!dirty(session())) return
    const { project } = session()
    const target = binding()
    enqueue(async () => {
      if (session().project !== project) return
      if (!active && !(await takeDraft())) throw Error('Черновик занят')
      if (session().project !== project) return
      await drafts.put(active, project, target)
      if (session().project === project) update({ status: 'Черновик сохранён' })
    })
  }
  useLocal.subscribe((s, old) => {
    if (s.theme !== old.theme) prefs()
  })
  useSession.subscribe((s, old) => {
    prefs()
    if (s.project === old.project && s.saved === old.saved) return
    clearTimeout(timer)
    if (!dirty(s)) {
      releaseDraft()
      return
    }
    update({ status: 'Есть изменения' })
    timer = window.setTimeout(flush, 550)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush()
  })
  window.addEventListener('beforeunload', (e) => {
    if ((dirty(session()) && useLocal.getState().status !== 'Черновик сохранён') || session().busy) {
      e.preventDefault()
      e.returnValue = true
    }
  })
}
