import { mediaReady } from '../audio/engine'
import { metadata } from './metadata'
import type { Editor } from '@tiptap/core'
import { cutCues } from '../editor/cues'
import { cues } from '../project/model'
import { colors, Track, uniqueFile } from '../project/model'
import { edit, notify, patch, session } from '../project/session'

export function changeTrack(
  id: string,
  changes: Partial<Pick<Track, 'file' | 'label' | 'color'>>,
  paletteSlot?: number,
) {
  try {
    edit('track', (p) => {
      const current = p.tracks.find((t) => t.id === id)
      if (!current) return p
      if (changes.file)
        changes.file = uniqueFile(
          changes.file,
          p.tracks.filter((t) => t.id !== id).map((t) => t.file),
        )
      const track = Track.parse({ ...current, ...changes })
      const palette =
        paletteSlot !== undefined && p.palette[paletteSlot] !== track.color
          ? p.palette.map((value, i) => (i === paletteSlot ? track.color : value))
          : p.palette
      if (
        palette === p.palette &&
        current.file === track.file &&
        current.label === track.label &&
        current.color === track.color
      )
        return p
      return { ...p, palette, tracks: p.tracks.map((t) => (t === current ? track : t)) }
    })
  } catch {
    notify('Проверьте имя файла, длину подписи или цвет')
  }
}
export function resetPalette() {
  edit('palette', (p) => ({ ...p, palette: colors }))
}
export async function probe(file: File) {
  if (!file.size) throw Error('Пустой файл')
  const audio = new Audio(),
    url = URL.createObjectURL(file)
  try {
    audio.preload = 'auto'
    audio.src = url
    await mediaReady(audio, new AbortController().signal)
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) throw Error('Неподдерживаемая запись')
    return audio.duration
  } finally {
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(url)
  }
}
let inspecting = 0
const nextInspection: (() => void)[] = []
async function inspect(file: File) {
  if (inspecting >= 2) await new Promise<void>((resolve) => nextInspection.push(resolve))
  else inspecting++
  try {
    const duration = await probe(file)
    return [duration, await metadata(file)] as const
  } finally {
    const next = nextInspection.shift()
    if (next) next()
    else inspecting--
  }
}
export async function addMusic(files: File[]) {
  if (session().read || !files.length) return
  const initial = session().initial
  const batch = 'add:' + crypto.randomUUID()
  const failures: string[] = []
  let next = 0
  async function worker() {
    while (next < files.length) {
      const file = files[next++]
      try {
        const [duration, details] = await inspect(file)
        if (session().read || initial !== session().initial) return
        edit(batch, (p) => {
          const track = Track.parse({
            id: crypto.randomUUID(),
            file: uniqueFile(
              file.name,
              p.tracks.map((t) => t.file),
            ),
            original: file.name,
            label: '',
            color: p.palette[p.tracks.length % p.palette.length],
            duration,
            addedAt: new Date().toISOString(),
            metadata: details,
          })
          return { ...p, tracks: [...p.tracks, track], audio: new Map(p.audio).set(track.id, file) }
        })
      } catch (error) {
        failures.push(
          file.name +
            ' — ' +
            (error instanceof Error && error.name !== 'ZodError'
              ? error.message
              : 'проверьте имя и формат файла'),
        )
      }
    }
  }
  patch((s) => ({ importing: s.importing + 1 }))
  try {
    await Promise.all([worker(), worker()])
  } finally {
    if (session().initial === initial) patch((s) => ({ importing: s.importing - 1 }))
  }
  if (failures.length && session().initial === initial) patch({ failures })
}
export function bindFiles() {
  let depth = 0
  const external = (event: DragEvent) => event.dataTransfer?.types.includes('Files')
  const reset = () => {
    depth = 0
    patch({ dropping: false })
  }
  window.addEventListener(
    'dragenter',
    (event) => {
      if (!external(event)) return
      event.preventDefault()
      if (++depth === 1 && !session().read) patch({ dropping: true })
    },
    true,
  )
  window.addEventListener(
    'dragover',
    (event) => {
      if (!external(event)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer!.dropEffect = session().read ? 'none' : 'copy'
    },
    true,
  )
  window.addEventListener(
    'dragleave',
    (event) => {
      if (external(event) && --depth <= 0) reset()
    },
    true,
  )
  window.addEventListener(
    'drop',
    (event) => {
      if (!external(event)) return
      event.preventDefault()
      event.stopPropagation()
      reset()
      void addMusic(Array.from(event.dataTransfer!.files))
    },
    true,
  )
}

export async function replaceTrack(id: string, file: File) {
  if (session().read) return
  const { project: starting, initial } = session()
  patch((s) => ({ importing: s.importing + 1 }))
  try {
    const [duration, details] = await inspect(file)
    edit('replaceTrack', (p) => {
      if (
        initial !== session().initial ||
        !p.tracks.some((t) => t.id === id) ||
        p.audio.get(id) !== starting.audio.get(id)
      )
        return p
      const name = uniqueFile(
        file.name,
        p.tracks.filter((t) => t.id !== id).map((t) => t.file),
      )
      const tracks = p.tracks.map((t) =>
        t.id === id
          ? Track.parse({ ...t, file: name, original: file.name, duration, metadata: details })
          : t,
      )
      return { ...p, tracks, audio: new Map(p.audio).set(id, file) }
    })
  } catch {
    notify('Не удалось заменить запись. Проверьте файл «' + file.name + '».')
  } finally {
    if (session().initial === initial) patch((s) => ({ importing: s.importing - 1 }))
  }
}
export function deleteTracks(ids: Set<string>, editor: Editor) {
  if (session().read || !ids.size) return false
  const related = cues(session().project.document).filter((c) => ids.has(c.trackId))
  edit('deleteTracks', (p) => {
    const audio = new Map(p.audio)
    ids.forEach((id) => audio.delete(id))
    const tracks = p.tracks.filter((t) => !ids.has(t.id))
    let document = p.document
    if (document.kind === 'pdf')
      document = { kind: 'pdf', pins: document.pins.filter((pin) => !ids.has(pin.trackId)) }
    else if (related.length)
      document = { kind: 'text', body: cutCues(editor.state.tr, new Set(related.map((c) => c.id))).doc }
    return { ...p, audio, tracks, document }
  })
  patch({ selected: [] })
  return true
}
