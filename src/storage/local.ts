import Dexie, { type Table } from 'dexie'
import type { FadeSeconds } from '../audio/engine'
import { colors, type Project, Manifest } from '../project/model'
import { parseDocument, serializeDocument } from '../project/codec'
import type { Drafts, Binding } from '../project/ports'

export interface Recent {
  id: string
  name: string
  root: FileSystemDirectoryHandle
  at: number
}
export interface Preferences {
  fadeSeconds?: FadeSeconds
  theme: string
  volume: number
  muted: boolean
  players: boolean
  library: boolean
  zoom: number
}
interface Binary {
  id: string
  owner: string
  data: Blob
}
interface Entry {
  id: string
  at: number
  name: string
  binding?: Binding
  metadata: Manifest
  body: unknown
  audio: [string, string][]
  assets: [string, string][]
  original?: string
}
const db = new Dexie('scenario-local') as Dexie & {
  drafts: Table<Entry, string>
  files: Table<Binary, string>
  recent: Table<Recent, string>
  settings: Table<Preferences, string>
}
db.version(1).stores({ drafts: 'id,at', files: 'id,owner', recent: 'id,at', settings: '' })
export const preferences = db.settings
export async function remember({ root, manifest }: Binding) {
  await db.recent.put({ root, id: manifest.id, name: manifest.name, at: Date.now() })
  await db.recent.orderBy('at').reverse().offset(12).delete()
}
export const recentProjects = () => db.recent.orderBy('at').reverse().toArray()
export const recoverable = async () => {
  const locks = await navigator.locks.query()
  const held = new Set(locks.held?.map((l) => l.name))
  const entries = await db.drafts.orderBy('at').reverse().toArray()
  return entries.filter((d) => !held.has('draft:' + d.id)).map(({ id, name, at }) => ({ id, name, at }))
}
const keys = new WeakMap<Blob, string>()
function key(blob: Blob) {
  if (!keys.has(blob)) keys.set(blob, crypto.randomUUID())
  return keys.get(blob)!
}
// Only substitute a materialized copy of this exact Blob, never another
// version of a track with the same id or filename.
export async function recoverSources(id: string, p: Project): Promise<Project> {
  if (!id) return p
  async function source(blob: Blob, name: string) {
    try {
      await blob.slice(0, 1).arrayBuffer()
      return blob
    } catch (error) {
      const ref = keys.get(blob)
      const copy = ref && (await db.files.get(id + '/' + ref))
      if (!copy || copy.owner !== id || copy.data.size !== blob.size) throw error
      return new File([copy.data], name, { type: copy.data.type })
    }
  }
  const audio = new Map(p.audio),
    assets = new Map(p.assets)
  for (const [track, file] of audio) {
    const safe = await source(file, file.name)
    if (safe instanceof File) audio.set(track, safe)
  }
  for (const [name, file] of assets) assets.set(name, await source(file, name))
  return { ...p, audio, assets, original: p.original && (await source(p.original, p.source)) }
}
export const drafts: Drafts = {
  async put(id, p, binding) {
    const source = new Map<string, Blob>()
    const ref = (blob: Blob) => {
      const path = id + '/' + key(blob)
      source.set(path, blob)
      return path
    }
    const metadata = Manifest.parse({
      version: 1,
      revision: 1,
      ...{
        id: p.id,
        name: p.name,
        format: p.format,
        source: p.source,
        tracks: p.tracks,
        palette: p.palette,
        assets: [...p.assets.keys()],
      },
      digests: {},
    })
    const entry: Entry = {
      id,
      name: p.name,
      at: Date.now(),
      metadata,
      binding,
      body: serializeDocument(p.document),
      audio: Array.from(p.audio, ([id, file]) => [id, ref(file)]),
      assets: Array.from(p.assets, ([name, blob]) => [name, ref(blob)]),
      original: p.original && ref(p.original),
    }
    const existing = new Set(await db.files.where('owner').equals(id).primaryKeys())
    const additions: Binary[] = []
    for (const [path, blob] of source) {
      if (existing.delete(path)) continue
      // A File from the OS can become unreadable when the source is moved.
      // Materialize its bytes once. Later text changes only touch the draft record.
      const chunks: ArrayBuffer[] = []
      for (let at = 0; at < blob.size; at += 4 * 1024 * 1024)
        chunks.push(await blob.slice(at, at + 4 * 1024 * 1024).arrayBuffer())
      const data = new Blob(chunks, { type: blob.type })
      additions.push({ id: path, owner: id, data })
    }
    await db.transaction('rw', db.drafts, db.files, async () => {
      await db.files.bulkPut(additions)
      await db.drafts.put(entry)
      await db.files.bulkDelete([...existing])
    })
  },
  async restore(id) {
    const entry = await db.drafts.get(id)
    if (!entry) throw Error('Черновик уже удалён')
    const { metadata, body, binding } = entry
    const { name, source, format, tracks, palette = colors, id: projectId } = Manifest.parse(metadata)
    const document = parseDocument(body, tracks)
    const files = new Map(
      (await db.files.where('owner').equals(id).toArray()).map((f) => [f.id, f.data]),
    )
    function file(path: string, name: string) {
      const data = files.get(path)
      if (!data) throw Error('В черновике нет файла ' + name)
      const result = new File([data], name, { type: data.type })
      keys.set(result, path.slice(id.length + 1))
      return result
    }
    const audio = new Map(
      entry.audio.map(([id, path]) => [id, file(path, tracks.find((t) => t.id === id)!.file)]),
    )
    const assets = new Map(entry.assets.map(([name, path]) => [name, file(path, name)]))
    const original = entry.original ? file(entry.original, source) : undefined
    const project: Project = {
      id: projectId,
      name,
      source,
      format,
      document,
      tracks,
      palette,
      audio,
      assets,
      original,
    }
    return { project, binding }
  },
  async discard(id) {
    await db.transaction('rw', db.drafts, db.files, async () => {
      await db.files.where('owner').equals(id).delete()
      await db.drafts.delete(id)
    })
  },
}
