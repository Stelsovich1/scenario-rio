import { Fragment, Slice, type Node } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { session } from '../project/session'
import { cues, label } from '../project/model'

// Native HTML is for other applications. Keep a private slice in this window
// so an external clipboard cannot manufacture a reference to a local file.
const format = 'application/x-scenario-music-tags'
let local: { token: string; initial: object; slice: Slice } | undefined
function copy(view: EditorView, event: ClipboardEvent) {
  const data = event.clipboardData,
    sel = view.state.selection
  if (!data || sel.empty) return false
  const slice = sel.content()
  let found = false
  slice.content.descendants((n) => {
    if (n.type.name === 'musicCue') found = true
  })
  if (!found) return false
  const { project, initial, read } = session()
  const { dom } = view.serializeForClipboard(slice)
  for (const item of dom.querySelectorAll('[data-cue]')) {
    const track = project.tracks.find((t) => t.id === item.getAttribute('trackId'))
    item.replaceWith(document.createTextNode(track ? ' [' + label(track) + '] ' : ''))
  }
  const token = crypto.randomUUID()
  local = { token, initial, slice }
  event.preventDefault()
  data.clearData()
  data.setData(
    'text/plain',
    slice.content.textBetween(0, slice.content.size, '\n', (n) => {
      const track = project.tracks.find((t) => t.id === n.attrs.trackId)
      return track ? ' [' + label(track) + '] ' : ''
    }),
  )
  data.setData('text/html', dom.innerHTML)
  data.setData(format, token)
  if (event.type === 'cut' && !read)
    view.dispatch(view.state.tr.deleteSelection().setMeta('action', 'cut'))
  return true
}
function paste(view: EditorView, event: ClipboardEvent) {
  const { project, initial, read } = session()
  if (
    !local ||
    read ||
    local.initial !== initial ||
    event.clipboardData?.getData(format) !== local.token
  )
    return false
  const ids = new Set(cues(project.document).map((t) => t.id))
  const tracks = new Set(project.tracks.map((t) => t.id))
  let valid = true
  function map(fragment: Fragment): Fragment {
    const children: Node[] = []
    fragment.forEach((node) => {
      if (node.type.name === 'musicCue') {
        if (!tracks.has(node.attrs.trackId)) valid = false
        const id = ids.has(node.attrs.id) ? crypto.randomUUID() : node.attrs.id
        ids.add(id)
        children.push(node.type.create({ ...node.attrs, id }, null, node.marks))
      } else children.push(node.isLeaf ? node : node.copy(map(node.content)))
    })
    return Fragment.fromArray(children)
  }
  const { slice } = local
  const content = map(slice.content)
  if (!valid) return false
  event.preventDefault()
  view.dispatch(
    view.state.tr
      .replaceSelection(new Slice(content, slice.openStart, slice.openEnd))
      .setMeta('action', 'paste')
      .scrollIntoView(),
  )
  return true
}
export const clipboard = { copy, cut: copy, paste }

export function dropSelection(
  view: EditorView,
  event: DragEvent,
  slice: Slice,
  moved: boolean | import('@tiptap/pm/state').NodeSelection,
) {
  if (moved || !view.editable) return false
  let found = false
  function clone(content: Fragment): Fragment {
    const children: Node[] = []
    content.forEach((node) => {
      if (node.type.name === 'musicCue') {
        found = true
        children.push(node.type.create({ ...node.attrs, id: crypto.randomUUID() }, null, node.marks))
      } else children.push(node.isLeaf ? node : node.copy(clone(node.content)))
    })
    return Fragment.fromArray(children)
  }
  const content = clone(slice.content)
  if (!found) return false
  const target = view.posAtCoords({ left: event.clientX, top: event.clientY })
  if (target)
    view.dispatch(
      view.state.tr
        .replaceRange(target.pos, target.pos, new Slice(content, slice.openStart, slice.openEnd))
        .setMeta('action', 'copy-drop'),
    )
  return true
}
