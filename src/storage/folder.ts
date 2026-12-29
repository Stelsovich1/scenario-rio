import { colors, Manifest, type Project } from '../project/model'
import { parseDocument, serializeDocument } from '../project/codec'
import type { ProjectFolder, Opened } from '../project/ports'
import { documentFile } from '../documents/export'
import { type Directory, bodyPath, manifestPath, read, json, digest, locate } from './io'
import {
  pending,
  previousPath,
  archive,
  verified,
  commit,
  same,
  repair,
  paths,
  rollbackNew,
} from './revisions'

export async function readManifest(root: Directory) {
  const contents = await (await read(root, manifestPath)).text()
  let raw
  try {
    raw = JSON.parse(contents)
  } catch {
    throw Error('Файл project.json повреждён. Проверьте папку или откройте резервную копию.')
  }
  if (!raw || typeof raw !== 'object') throw Error('Некорректный файл project.json')
  if (raw.version !== 1) throw Error('Версия проекта не поддерживается. Обновите приложение.')
  const parsed = Manifest.parse(raw)
  if (paths(parsed).some((path) => !parsed.digests[path])) throw Error('Неполный список файлов проекта')
  return parsed
}
async function open(
  root: Directory,
  manifest: Manifest,
  recovered = false,
  reuse?: Project,
): Promise<Opened> {
  const { id, name, source, format, tracks } = manifest
  const warnings: string[] = recovered
    ? ['Восстановлена последняя полная ревизия. Проверьте проект и сохраните копию.']
    : []
  const checked = async (path: string) => {
    const hash = manifest.digests[path]
    try {
      return await verified(root, path, hash)
    } catch (error) {
      if (!recovered || !hash) throw error
      return verified(root, archive(hash), hash)
    }
  }
  const document = parseDocument(JSON.parse(await (await checked(bodyPath)).text()), tracks)
  if ((document.kind === 'pdf') !== (format === 'pdf')) throw Error('Формат сценария не совпадает')
  const audio = new Map<string, File>()
  let cursor = 0
  async function readAudio() {
    while (cursor < tracks.length) {
      const track = tracks[cursor++]
      const path = 'Music/' + track.file
      try {
        // A same-folder commit has already verified every unchanged track.
        // Reuse its exact File while valid to avoid rebuilding a playing transport.
        const known = reuse?.id === id ? reuse.audio.get(track.id) : undefined
        if (known && known.name === track.file && (await digest(known)) === manifest.digests[path]) {
          try {
            await known.slice(0, 1).arrayBuffer()
            audio.set(track.id, known)
            continue
          } catch {
            /* Resolve the new handle below if it was replaced. */
          }
        }
        audio.set(track.id, await checked(path))
      } catch {
        warnings.push('Проверьте запись «' + track.file + '»')
      }
    }
  }
  await Promise.all([readAudio(), readAudio()])
  const assets = new Map<string, Blob>()
  for (const name of manifest.assets) assets.set(name, await checked('Assets/' + name))
  const originalPath = '.scenario/original.' + format
  let original: Blob | undefined
  if (format === 'pdf') original = await checked(source)
  else {
    if (manifest.digests[originalPath]) original = await checked(originalPath)
    try {
      await checked(source)
    } catch {
      warnings.push('Внешняя версия документа изменилась. Сохраните копию.')
    }
  }
  return {
    project: {
      id,
      name,
      source,
      format,
      document,
      tracks,
      palette: manifest.palette ?? colors,
      audio,
      assets,
      original,
    },
    manifest,
    warnings,
  }
}
export async function load(root: Directory, reuse?: Project): Promise<Opened> {
  const log = await pending(root).catch(() => null)
  try {
    const current = await readManifest(root)
    const result = await open(root, current, !!log && same(current, log.before), reuse)
    if (log?.before && same(current, log.after) && result.warnings.length)
      return open(root, log.before, true)
    if (log && same(current, log.after) && !result.warnings.length)
      result.warnings.push(
        'Сохранение было прервано. Последняя ревизия проверена и открыта. Сохраните проект повторно.',
      )
    if (log === null || (log && !same(current, log.before) && !same(current, log.after)))
      result.warnings.unshift('Журнал записи повреждён или относится к другой ревизии. Сохраните копию.')
    return result
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Версия проекта')) throw error
    if (log?.before) return open(root, log.before, true)
    try {
      return await open(
        root,
        Manifest.parse(JSON.parse(await (await read(root, previousPath)).text())),
        true,
      )
    } catch {
      throw error
    }
  }
}
// Remember an uncertain close for this binding only. A later retry can continue
// from our exact manifest, but never from another writer's revision.
const attempted = new WeakMap<Manifest, Manifest>()
export async function projectFiles(p: Project, revision = 1) {
  const stored = serializeDocument(p.document)
  parseDocument(stored, p.tracks)
  const manifest = Manifest.parse({
    version: 1,
    id: p.id,
    name: p.name,
    source: p.source,
    format: p.format,
    revision: revision,
    tracks: p.tracks,
    palette: p.palette,
    assets: [...p.assets.keys()],
    digests: {},
  })
  const files = new Map<string, Blob>()
  for (const track of p.tracks) {
    const file = p.audio.get(track.id)
    if (!file) throw Error('Замените недоступную запись «' + track.file + '» перед сохранением')
    files.set('Music/' + track.file, file)
  }
  for (const [name, blob] of p.assets) files.set('Assets/' + name, blob)
  if (p.original && p.format !== 'pdf') files.set('.scenario/original.' + p.format, p.original)
  files.set(bodyPath, json(stored))
  files.set(p.source, await documentFile(p))
  for (const [name, file] of files) manifest.digests[name] = await digest(file)
  return { files, manifest }
}
async function saveRevision(
  root: Directory,
  p: Project,
  previous?: Manifest,
  preserve?: (files: Map<string, File>) => void,
) {
  const bound = previous
  if (previous) {
    const current = await readManifest(root)
    if (current.id !== p.id || (!same(current, previous) && !same(current, attempted.get(previous))))
      throw Error('Проект изменён в другом окне. Сохраните копию.')
    previous = current
  } else {
    for await (const _entry of root.values()) throw Error('Папка занята. Выберите другое имя проекта.')
  }
  const { files, manifest } = await projectFiles(p, (previous?.revision ?? 0) + 1)
  let lease: FileSystemWritableFileStream | undefined
  const written = new Set<string>()
  try {
    // Keep a single writer for the entire commit, including across browser profiles.
    const handle = await locate(root, manifestPath, true)
    const options = { keepExistingData: false, mode: 'exclusive' }
    lease = await handle.createWritable(options)
    const verify = async () => {
      if (previous ? !same(await readManifest(root), previous) : (await handle.getFile()).size !== 0)
        throw Error('Проект изменён в другом окне. Сохраните копию.')
    }
    await verify()
    if (previous) await repair(root, previous)
    await commit(
      root,
      files,
      manifest,
      previous,
      preserve,
      async (data) => {
        await verify()
        await lease!.write(data)
        // Content may have changed while later files or the manifest were staged.
        // Include unchanged audio: an external editor can replace it while
        // another file is being written. Only changed paths require a write.
        const snapshots = new Map<string, File>()
        for (const path of paths(manifest))
          snapshots.set(path, await verified(root, path, manifest.digests[path]))
        // An OS File snapshot becomes unreadable when another program changes
        // the path. Probe those snapshots together on both sides of the swap.
        const stillValid = () =>
          Promise.all(
            Array.from(snapshots, async ([path, file]) => {
              try {
                await file.slice(0, 1).arrayBuffer()
              } catch {
                throw Error('Изменён или недоступен файл «' + path + '». Сохраните копию.')
              }
            }),
          )
        await verify()
        await stillValid()
        if (bound) attempted.set(bound, manifest)
        await lease!.close()
        lease = undefined
        await stillValid()
      },
      written,
      verify,
    )
  } catch (error) {
    await lease?.abort().catch(() => {})
    if (!previous && !(error instanceof DOMException && error.name === 'NoModificationAllowedError'))
      await rollbackNew(root, manifest, written).catch(() => {})
    throw error
  }
  if (bound) attempted.delete(bound)
  return manifest
}
export const save: ProjectFolder['save'] = async (root, p, previous, preserve) =>
  navigator.locks.request('scenario:disk', () => saveRevision(root, p, previous, preserve))
export const folderStore: ProjectFolder = { load, save }
