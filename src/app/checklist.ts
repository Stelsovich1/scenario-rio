import { dirty, session, patch } from '../project/session'
import { cues } from '../project/model'
import { useTransport } from '../audio/transport'
import { accessWarning, currentFolder } from './files'
import { releases } from './release'

export async function completeCache(key: string, base: URL, currentEntry?: string) {
  if (!(await caches.has(key))) return false
  const storage = await caches.open(key)
  const list = await storage.match(new URL('offline.json', base), { ignoreSearch: true })
  if (!list) return false
  const present = new Set((await storage.keys()).map((req) => new URL(req.url).pathname))
  const names: string[] = await list.json()
  return (
    names.includes('index.html') &&
    (!currentEntry || names.some((name) => new URL(name, base).href === currentEntry)) &&
    names.every((name) => present.has(new URL(name, base).pathname))
  )
}
export async function offlineAvailable() {
  try {
    if (!navigator.serviceWorker?.controller) return false
    const base = new URL(import.meta.env.BASE_URL, document.baseURI)
    const release = await (await releases(base.href)).read()
    const entry = document.querySelector<HTMLScriptElement>('script[type="module"][src]')
    if (release && entry) return await completeCache(release.selected, base, entry.src)
  } catch {}
  return false
}
export async function checkShow() {
  const { project, offline } = session()
  const messages: string[] = []
  if (import.meta.env.PROD) {
    const available = await offlineAvailable()
    if (available !== offline) patch({ offline: available })
    if (!available) messages.push('Нет подтверждения готовности к работе без сети')
  }
  if (dirty(session())) messages.push('Изменения ещё не записаны на диск')
  const warning = await accessWarning(currentFolder())
  if (warning) messages.push(warning)
  const ids = new Set(project.tracks.map((t) => t.id))
  const tags = cues(project.document)
  if (project.document.kind === 'text') {
    const { body } = project.document
    if (!body.textBetween(0, body.content.size, '', '•').trim()) messages.push('Сценарий пуст')
  }
  if (!project.tracks.length) messages.push('В фонотеке нет записей')
  else if (!tags.length) messages.push('В сценарии пока нет звуковых тегов')
  const missing = tags.filter((c) => !ids.has(c.trackId))
  if (missing.length) messages.push('Теги без записи: ' + missing.length)
  const files = project.tracks.slice()
  async function checkFiles() {
    let t
    while ((t = files.shift())) {
      const file = project.audio.get(t.id)
      try {
        if (!file) throw Error()
        await file.slice(0, 1).arrayBuffer()
      } catch {
        messages.push('Файл недоступен: ' + t.file)
      }
    }
  }
  await Promise.all([checkFiles(), checkFiles()])
  const ready = useTransport.getState().ready
  for (const t of project.tracks)
    if (ready[t.id] !== 'готово') messages.push(t.file + ' — ' + (ready[t.id] || 'ожидает проверки'))
  return messages
}
