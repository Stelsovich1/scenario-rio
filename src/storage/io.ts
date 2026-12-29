export const manifestPath = '.scenario/project.json',
  bodyPath = '.scenario/document.json'
export type Directory = FileSystemDirectoryHandle
export function missing(error: unknown) {
  return error instanceof DOMException && error.name === 'NotFoundError'
}
export async function locate(root: Directory, path: string, create = false) {
  const parts = path.split('/')
  if (parts.some((s) => !s || s === '..' || s === '.' || s.includes('\\')))
    throw Error('Некорректный путь внутри проекта')
  const file = parts.pop()!
  let folder = root
  for (const entry of parts) folder = await folder.getDirectoryHandle(entry, { create })
  return folder.getFileHandle(file, { create })
}
export async function read(root: Directory, path: string) {
  const file = await locate(root, path)
  return file.getFile()
}
export async function write(
  root: Directory,
  path: string,
  data: Blob,
  beforeClose?: () => Promise<void>,
) {
  const file = await locate(root, path, true)
  const options = { keepExistingData: false, mode: 'exclusive' }
  const stream = await file.createWritable(options)
  try {
    await stream.write(data)
    await beforeClose?.()
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}
const hashes = new WeakMap<Blob, string>()
export async function digest(blob: Blob) {
  const known = hashes.get(blob)
  if (known) return known
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  const hash = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
  hashes.set(blob, hash)
  return hash
}
export const json = (data: unknown) =>
  new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
