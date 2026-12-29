import { z } from 'zod'
import { Manifest } from '../project/model'
import { type Directory, bodyPath, manifestPath, read, write, missing, json, digest } from './io'

const journalPath = '.scenario/pending.json'
export const previousPath = '.scenario/backups/previous.json'
// Limit path length on Windows. Always verify the entire digest before using a backup.
export const archive = (hash: string) => '.scenario/backups/' + hash.slice(0, 32)
const Journal = z.object({
  before: Manifest.optional(),
  after: Manifest,
  absent: z.array(z.string()).optional(),
})
export function paths(m: Manifest) {
  const original = '.scenario/original.' + m.format
  return [
    bodyPath,
    m.source,
    ...m.tracks.map((t) => 'Music/' + t.file),
    ...m.assets.map((n) => 'Assets/' + n),
    ...(m.digests[original] ? [original] : []),
  ]
}
export async function optional(root: Directory, path: string) {
  try {
    return await read(root, path)
  } catch (error) {
    if (!missing(error)) throw error
  }
}
async function remove(root: Directory, path: string) {
  const parts = path.split('/')
  const name = parts.pop()!
  for (const part of parts) root = await root.getDirectoryHandle(part)
  await root.removeEntry(name)
}
export function same(a?: Manifest, b?: Manifest) {
  return JSON.stringify(a) === JSON.stringify(b)
}
export async function pending(root: Directory) {
  const raw = await optional(root, journalPath)
  if (!raw?.size) return
  try {
    return Journal.parse(JSON.parse(await raw.text()))
  } catch {
    throw Error('Журнал записи повреждён. Сохраните копию.')
  }
}
function conflict(path: string) {
  throw Error('Внешнее изменение «' + path + '». Сохраните как новый проект.')
}
// Only the swap inside close() is outside the browser's read/compare API.
async function guard(root: Directory, path: string, expected?: string) {
  const current = await optional(root, path)
  if (!current || (expected !== undefined ? (await digest(current)) !== expected : current.size !== 0))
    conflict(path)
}
export async function verified(root: Directory, path: string, hash: string) {
  const file = await read(root, path)
  if (!hash || (await digest(file)) !== hash) throw Error('Изменён или повреждён файл «' + path + '»')
  return file
}
const held = new Map<string, WeakRef<Blob>[]>()
// The journal only grants access to validated project paths. Never use arbitrary digest keys as names.
function plan(before: Manifest | undefined, after: Manifest) {
  const old = new Map(before ? paths(before).map((path) => [path.toLowerCase(), path]) : [])
  const next = new Map(paths(after).map((path) => [path.toLowerCase(), path]))
  return Array.from(new Set([...old.keys(), ...next.keys()]), (key) => {
    const was = old.get(key),
      now = next.get(key)
    return {
      path: (now ?? was)!,
      was,
      now,
      oldHash: was && before?.digests[was],
      hash: now && after.digests[now],
    }
  })
}
export async function repair(root: Directory, expected: Manifest) {
  const log = await pending(root)
  if (!log) return
  if (same(expected, log.after)) {
    await remove(root, journalPath)
    return
  }
  if (!same(log.before, expected)) throw Error('Журнал другой ревизии. Сохраните копию.')
  for (const { path, hash, oldHash: prior } of plan(log.before, log.after)) {
    const oldHash = path.startsWith('Music/') && log.absent?.includes(path) ? undefined : prior
    if (hash === oldHash) continue
    const file = await optional(root, path)
    const actual = file && (await digest(file))
    if (actual === oldHash) continue
    if (actual !== hash && file?.size !== 0) conflict(path)
    if (oldHash)
      await write(root, path, await verified(root, archive(oldHash), oldHash), () =>
        guard(root, path, actual),
      )
    else if (file) await remove(root, path)
  }
  await remove(root, journalPath)
}
export async function rollbackNew(root: Directory, after: Manifest, written: Set<string>) {
  const marker = await optional(root, manifestPath)
  if (marker?.size) return
  for (const path of written) {
    const file = await optional(root, path)
    const hash = path === journalPath ? await digest(json({ after })) : after.digests[path]
    if (file && (!file.size || (await digest(file)) === hash)) await remove(root, path)
  }
  if (marker) await remove(root, manifestPath)
  // Non-recursive. An unexpected file, including one added by another process, prevents removal.
  for (const dir of ['Music', 'Assets', '.scenario']) await root.removeEntry(dir).catch(() => {})
}
export async function commit(
  root: Directory,
  files: Map<string, Blob>,
  after: Manifest,
  before: Manifest | undefined,
  preserve: ((old: Map<string, File>) => void) | undefined,
  publish: (data: Blob) => Promise<void>,
  written: Set<string>,
  verify: () => Promise<void>,
) {
  const changes = plan(before, after)
  const absent: string[] = []
  const previousFiles = new Map<string, File>()
  for (const { path, was, oldHash, hash } of changes) {
    const file = await optional(root, path)
    const actual = file && (await digest(file))
    if (actual !== oldHash) {
      if (!file && was?.startsWith('Music/')) {
        absent.push(path)
        continue
      }
      conflict(path)
    }
    if (file && was && oldHash !== hash) previousFiles.set(was, file)
  }
  const savedFiles = new Map<string, File>()
  const savedByHash = new Map<string, File>()
  if (before) {
    const prior = await optional(root, previousPath)
    if (prior?.size && Manifest.parse(JSON.parse(await prior.text())).id !== before.id)
      conflict(previousPath)
    for (const [path, file] of previousFiles) {
      const hash = before.digests[path]
      const backup = archive(hash)
      const cached = await optional(root, backup)
      if (!cached?.size) await write(root, backup, file, () => guard(root, backup))
      const saved = await verified(root, backup, hash)
      if (path !== bodyPath && (path !== before.source || before.format === 'pdf'))
        held.set(hash, [...(held.get(hash) ?? []).filter((ref) => ref.deref()), new WeakRef(saved)])
      savedFiles.set(path, saved)
      savedByHash.set(hash, saved)
    }
    const priorHash = prior && (await digest(prior))
    await write(root, previousPath, json(before), () => guard(root, previousPath, priorHash))
  }
  await root.getDirectoryHandle('Music', { create: true })
  written.add(journalPath)
  const journal = json({ before, after, absent: absent.length ? absent : undefined })
  await write(root, journalPath, journal, () => guard(root, journalPath))
  preserve?.(savedFiles)
  // All changed inputs are copied before any output path can invalidate their File handles.
  for (const [path, data] of files) {
    const saved = savedFiles.get(path)
    if (!saved && before?.digests[path] === after.digests[path] && (await optional(root, path))) continue
    const copy = savedByHash.get(after.digests[path]) ?? data
    const expected = changes.find((c) => c.now === path)?.oldHash
    const existing = await optional(root, path)
    if (existing && (await digest(existing)) !== expected) conflict(path)
    written.add(path)
    await write(root, path, copy, async () => {
      await verify()
      await guard(root, path, existing ? expected : undefined)
    })
    await verified(root, path, after.digests[path])
  }
  for (const { was, now, oldHash } of changes) {
    if (was && !now && oldHash) {
      if (!previousFiles.has(was) && was.startsWith('Music/')) continue
      await verify()
      await verified(root, was, oldHash)
      await remove(root, was)
    }
  }
  await publish(json(after))
  const expected = await digest(json(after))
  try {
    await verified(root, manifestPath, expected)
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'NotReadableError')) throw error
    await verified(root, manifestPath, expected)
  }
  await remove(root, journalPath).catch(() => {})
  if (before) await collect(root, before).catch(() => {})
}
async function collect(root: Directory, before: Manifest) {
  const keep = new Set(Object.values(before.digests).map(archive))
  const folder = await (await root.getDirectoryHandle('.scenario')).getDirectoryHandle('backups')
  for await (const key of folder.keys()) {
    if (!/^[a-f0-9]{32}$/.test(key) || keep.has(archive(key))) continue
    const file = await optional(root, archive(key))
    if (!file) continue
    const hash = await digest(file)
    if (!hash.startsWith(key) || held.get(hash)?.some((ref) => ref.deref())) continue
    held.delete(hash)
    await remove(root, archive(hash))
  }
}
