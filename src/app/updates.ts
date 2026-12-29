import { create } from 'zustand'
import { useTransport } from '../audio/transport'
import { dirty, notify, session, patch } from '../project/session'
import { releases } from './release'
import { completeCache, offlineAvailable } from './checklist'

export const useUpdate = create(() => ({ candidate: '', deferred: false, applying: false }))
const base = new URL(import.meta.env.BASE_URL, document.baseURI)
const windowLock = 'scenario:window:' + base.href
const deferredKey = 'scenario:deferred:' + base.href
let registration: ServiceWorkerRegistration | undefined
let registered = false

function offer(candidate: string) {
  if (!candidate || useUpdate.getState().candidate === candidate) return
  let deferred = false
  try {
    deferred = localStorage.getItem(deferredKey) === candidate
  } catch {
    /* Session only */
  }
  useUpdate.setState({ candidate, deferred })
}
export function deferUpdate() {
  const { candidate, applying } = useUpdate.getState()
  if (applying) return
  try {
    localStorage.setItem(deferredKey, candidate)
  } catch {
    /* Session only */
  }
  useUpdate.setState({ deferred: true })
}

function ready() {
  const state = session()
  return (
    !state.busy &&
    !state.importing &&
    !state.read &&
    !dirty(state) &&
    !useTransport.getState().playing.length
  )
}
async function waitForActivation(worker: ServiceWorker) {
  if (worker.state === 'activated') return
  await new Promise<void>((resolve, reject) => {
    function changed() {
      if (worker.state !== 'activated' && worker.state !== 'redundant') return
      worker.removeEventListener('statechange', changed)
      if (worker.state === 'activated') resolve()
      else reject(Error('Обновление прервано'))
    }
    worker.addEventListener('statechange', changed)
    changed()
  })
}
async function register() {
  const reg = await navigator.serviceWorker.register(new URL('sw.js', base), {
    scope: base.href,
    updateViaCache: 'none',
  })
  registration = reg
  function announceWaiting() {
    reg.waiting?.postMessage({ type: 'GET_RELEASE' })
  }
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.source === reg.waiting && event.data?.type === 'RELEASE') offer(event.data.key)
  })
  const watch = () => {
    const candidate = reg.installing
    if (!candidate) return
    candidate.addEventListener('statechange', () => {
      if (candidate.state === 'installed' && reg.active) announceWaiting()
    })
  }
  reg.addEventListener('updatefound', watch)
  watch()
  await navigator.serviceWorker.ready
  if (reg.active) await waitForActivation(reg.active)
  const state = await (await releases(base.href)).read()
  patch({ offline: await offlineAvailable() })
  if (reg.waiting) announceWaiting()
  else if (state && state.latest !== state.selected) offer(state.latest)
}
export function checkUpdates() {
  navigator.serviceWorker?.addEventListener(
    'controllerchange',
    () => void offlineAvailable().then((offline) => patch({ offline })),
  )
  // Register every app window, even a first load that the SW does not control yet.
  void navigator.locks
    .request(windowLock, { mode: 'shared' }, () => {
      registered = true
      return new Promise<void>(() => {})
    })
    .catch(() => {
      registered = false
    })
  let lastCheck = 0
  let checking = false
  async function check(force = false) {
    if (checking || useUpdate.getState().applying) return
    if (
      registration &&
      (!navigator.onLine ||
        registration.installing ||
        (!force && (document.hidden || Date.now() - lastCheck < 60_000)))
    )
      return
    checking = true
    lastCheck = Date.now()
    try {
      if (!registration) await register()
      else await registration.update()
    } catch {
      // A failed network probe must never interrupt an offline session.
      if (!registration && !navigator.serviceWorker?.controller)
        notify('Не удалось подготовить автономную работу')
    } finally {
      checking = false
    }
  }
  const resume = () => void check()
  window.addEventListener('online', () => void check(true))
  window.addEventListener('pageshow', resume)
  window.addEventListener('focus', resume)
  document.addEventListener('visibilitychange', resume)
  window.setInterval(resume, 60_000)
  void check()
}
async function alone() {
  const locks = await navigator.locks.query()
  return registered && locks.held?.filter((l) => l.name === windowLock).length === 1
}
export async function applyUpdate() {
  if (!ready() || !registration || useUpdate.getState().applying) return
  useUpdate.setState({ applying: true })
  try {
    const blocked = 'Закройте другие окна приложения и повторите обновление.'
    if (!(await alone())) return notify(blocked)
    if (!ready()) return
    const next = registration.waiting
    if (next) {
      next.postMessage({ type: 'SKIP_WAITING' })
      await waitForActivation(next)
    }
    const state = await releases(base.href)
    const data = await state.read()
    if (!data || data.latest === data.selected || !(await completeCache(data.latest, base)))
      throw Error()
    if (!(await alone())) return notify(blocked)
    if (!ready()) return
    await state.write({ latest: data.latest, selected: data.latest })
    if (ready()) window.location.reload()
    else await state.write(data)
  } catch {
    notify('Обновление недоступно. Проверьте подключение и повторите позже.')
  } finally {
    useUpdate.setState({ applying: false })
  }
}
