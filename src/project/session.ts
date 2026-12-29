import { create } from 'zustand'
import { FADE_SECONDS, type FadeSeconds } from '../audio/engine'
import { newProject, type Project } from './model'
import { getSchema } from '@tiptap/core'
import { extensions } from '../editor/schema'
import type { SelectionBookmark } from '@tiptap/pm/state'

// Immutable ProseMirror nodes share unchanged branches. File and Blob instances
// are references. An edit never duplicates decoded audio or a whole binary.
interface Edit {
  before: Project
  after: Project
  kind: string
  at: number
  start?: SelectionBookmark
  end?: SelectionBookmark
}
interface Session {
  project: Project
  initial: Project
  dropping: boolean
  importing: number
  busy: boolean
  failures: string[]
  focusId?: string
  bookmark?: SelectionBookmark
  past: Edit[]
  future: Edit[]
  saved?: Project
  read: boolean
  selected: string[]
  zoom: number
  library: boolean
  players: boolean
  volume: number
  fadeSeconds: FadeSeconds
  muted: boolean
  notice: string
  offline: boolean
}
const blank = newProject(getSchema(extensions).topNodeType.createAndFill()!)
// A save replaces OS-backed File objects even when the PDF bytes are identical.
// Keep a logical source identity without retaining the old File.
const sourceIds = new WeakMap<Blob, object>()
export function sourceId(file: Blob) {
  if (!sourceIds.has(file)) sourceIds.set(file, {})
  return sourceIds.get(file)!
}
export const useSession = create<Session>(() => ({
  project: blank,
  initial: blank,
  dropping: false,
  importing: 0,
  busy: false,
  failures: [],
  offline: false,
  past: [],
  future: [],
  read: false,
  selected: [],
  zoom: 100,
  library: true,
  players: true,
  volume: 75,
  fadeSeconds: FADE_SECONDS,
  muted: false,
  notice: '',
}))
export const session = useSession.getState
export const patch = useSession.setState
export function dirty(state: Session) {
  return (state.saved ?? state.initial) !== state.project
}
export function openProject(project: Project, saved?: Project, restored = false) {
  patch({
    project,
    initial: restored ? { ...project } : project,
    importing: 0,
    failures: [],
    saved,
    bookmark: undefined,
    focusId: undefined,
    past: [],
    future: [],
    selected: [],
    read: false,
    notice: '',
  })
}
export function edit(
  kind: string,
  change: (project: Project) => Project,
  start?: SelectionBookmark,
  end?: SelectionBookmark,
) {
  const { project, past, read } = session()
  if (read) return
  const after = change(project)
  if (after === project) return
  const last = past.at(-1)
  const at = performance.now()
  const join =
    (kind === 'typing' || kind.startsWith('add:')) &&
    last?.kind === kind &&
    (kind.startsWith('add:') || at - last.at < 650) &&
    (!last.end ||
      !start ||
      (project.document.kind === 'text' &&
        last.end.resolve(project.document.body).eq(start.resolve(project.document.body)))) &&
    project === last.after &&
    project !== session().saved
  const next = {
    kind,
    before: join ? last.before : project,
    after,
    at,
    start: join ? last.start : start,
    end,
  }
  patch({
    project: after,
    bookmark: undefined,
    past: [...(join ? past.slice(0, -1) : past.slice(-89)), next],
    future: [],
  })
}
export function travel(direction: 'undo' | 'redo') {
  const { past, future, read } = session()
  if (read) return
  const undo = direction === 'undo'
  const action = (undo ? past : future).at(-1)
  if (!action) return
  const moved = { ...action, at: -Infinity }
  patch({
    project: undo ? action.before : action.after,
    bookmark: undo ? action.start : action.end,
    past: undo ? past.slice(0, -1) : [...past, moved],
    future: undo ? [...future, moved] : future.slice(0, -1),
    selected: [],
  })
}
let messageTimer: number | undefined
export function notify(notice: string) {
  window.clearTimeout(messageTimer)
  patch({ notice })
  messageTimer = window.setTimeout(() => patch({ notice: '' }), 4500)
}
export function master(level: number, muted = session().muted) {
  patch({ volume: Math.min(100, Math.max(0, level)), muted })
}

// A save may finish after more edits. Keep references shared between history
// entries, but point unchanged files at their independent copies on disk.
export function preserveHistory(archived: Map<string, File>) {
  const state = session(),
    disk = state.saved
  if (!disk || !archived.size) return
  const replacements = new Map<Blob, File>()
  function link(old: Blob | undefined, path: string) {
    const file = archived.get(path)
    if (old && file) {
      replacements.set(old, file)
      sourceIds.set(file, sourceId(old))
    }
  }
  for (const t of disk.tracks) link(disk.audio.get(t.id), 'Music/' + t.file)
  for (const [name, blob] of disk.assets) link(blob, 'Assets/' + name)
  link(disk.original, disk.format === 'pdf' ? disk.source : '.scenario/original.' + disk.format)
  if (!replacements.size) return
  const changed = new Map<Project, Project>()
  function replace(p: Project) {
    if (changed.has(p)) return changed.get(p)!
    const original = p.original && (replacements.get(p.original) ?? p.original)
    const audio = new Map(p.audio),
      assets = new Map(p.assets)
    let diff = original !== p.original
    for (const [id, file] of audio)
      if (replacements.has(file)) {
        audio.set(id, replacements.get(file)!)
        diff = true
      }
    for (const [id, file] of assets)
      if (replacements.has(file)) {
        assets.set(id, replacements.get(file)!)
        diff = true
      }
    const mapped = diff ? { ...p, original, audio, assets } : p
    changed.set(p, mapped)
    return mapped
  }
  const mapEdit = (e: Edit) => ({ ...e, before: replace(e.before), after: replace(e.after) })
  patch({
    project: replace(state.project),
    saved: replace(disk),
    past: state.past.map(mapEdit),
    future: state.future.map(mapEdit),
  })
  return changed
}
export function bindSaved(snapshot: Project, stored: Project) {
  if (snapshot.original && stored.original) sourceIds.set(stored.original, sourceId(snapshot.original))
  const state = session()
  const projectMap = new Map<Project, Project>([[snapshot, stored]])
  const replace = (p: Project) => {
    const found = projectMap.get(p)
    if (found) return found
    const audio = new Map(p.audio)
    for (const [id, file] of audio) {
      if (snapshot.audio.get(id) === file && stored.audio.has(id)) audio.set(id, stored.audio.get(id)!)
    }
    const next = {
      ...p,
      audio,
      original: p.original === snapshot.original ? stored.original : p.original,
      assets: p.assets === snapshot.assets ? stored.assets : p.assets,
      id: stored.id,
      name: p.name === snapshot.name ? stored.name : p.name,
      source: snapshot.source === p.source ? stored.source : p.source,
    }
    projectMap.set(p, next)
    return next
  }
  const mapEdit = (e: Edit) => ({ ...e, before: replace(e.before), after: replace(e.after) })
  patch({
    saved: stored,
    project: replace(state.project),
    past: state.past.map(mapEdit),
    future: state.future.map(mapEdit),
  })
}
