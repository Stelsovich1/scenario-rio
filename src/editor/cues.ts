import type { Editor } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import { Cue, newCue, cues } from '../project/model'
import { session, patch, edit } from '../project/session'
import { audio, toggleCue } from '../audio/transport'

export function selectCue(id: string, toggle = false) {
  const list = session().selected
  patch({ selected: toggle ? (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]) : [id] })
}
export function focusCue(id: string) {
  const target = document.querySelector<HTMLElement>('[data-cue="' + CSS.escape(id) + '"]')
  target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  target?.focus({ preventScroll: true })
  if (target) patch({ focusId: id })
  return target
}
export function revealCue(id: string) {
  const tag = focusCue(id)
  if (!tag) return
  for (const animation of tag.getAnimations()) {
    if (animation.id === 'reveal-cue') animation.cancel()
  }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const colors = reduced
    ? ['var(--accent)', 'var(--accent)']
    : ['transparent', 'var(--accent)', 'transparent']
  tag.animate(
    colors.map((outlineColor) => ({
      outlineStyle: 'solid',
      outlineWidth: '3px',
      outlineOffset: '4px',
      outlineColor,
    })),
    {
      id: 'reveal-cue',
      duration: reduced ? 1000 : 520,
      iterations: reduced ? 1 : 3,
      easing: 'ease-in-out',
    },
  )
}
export function navigate(step: number) {
  const list = cues(session().project.document)
  if (!list.length) return
  const i = list.findIndex((t) => t.id === session().focusId)
  const target = list[i < 0 ? (step > 0 ? 0 : list.length - 1) : (i + step + list.length) % list.length]
  focusCue(target.id)
  audio.prioritize([target.trackId])
}
export function playFocus() {
  const cue = cues(session().project.document).find((c) => c.id === session().focusId)
  if (cue) toggleCue(cue)
}
export function cutCues(tr: Transaction, ids: Set<string>) {
  const ranges: { from: number; to: number }[] = []
  tr.doc.descendants((node, pos) => {
    if (node.type.name === 'cueRow' && node.content.content.every((child) => ids.has(child.attrs.id))) {
      ranges.push({ from: pos, to: pos + node.nodeSize })
      return false
    }
    if (node.type.name === 'musicCue' && ids.has(node.attrs.id)) ranges.push({ from: pos, to: pos + 1 })
  })
  for (const { from, to } of ranges.reverse()) tr.delete(from, to)
  return tr
}
export type Target = { pos: number; inline: boolean }
export function put(editor: Editor, target: Target, items: Cue[], moving = false) {
  if (session().read || !items.length) return
  const tr = editor.state.tr
  if (moving) cutCues(tr, new Set(items.map((t) => t.id)))
  const nodes = items.map((attrs) => editor.schema.nodes.musicCue.create(attrs))
  const pos = tr.mapping.map(target.pos)
  const inside = tr.doc.resolve(pos).parent.inlineContent
  const content = inside ? nodes : editor.schema.nodes.cueRow.create(null, nodes)
  tr.insert(pos, content)
  editor.view.dispatch(tr.setMeta('action', moving ? 'move' : 'insert'))
  patch({ selected: moving ? items.map((t) => t.id) : [] })
}
export function insertTrack(editor: Editor, trackId: string) {
  if (session().project.document.kind !== 'text') return
  put(editor, { pos: editor.state.selection.from, inline: true }, [newCue(trackId)])
}
export function removeCues(editor: Editor, ids: string[]) {
  if (session().read) return
  if (session().project.document.kind === 'pdf') {
    edit('delete', (p) =>
      p.document.kind === 'pdf'
        ? {
            ...p,
            document: { kind: 'pdf', pins: p.document.pins.filter((pin) => !ids.includes(pin.id)) },
          }
        : p,
    )
    patch({ selected: [] })
    return
  }
  editor.view.dispatch(cutCues(editor.state.tr, new Set(ids)).setMeta('action', 'delete'))
  patch({ selected: [] })
}

export type Properties = Partial<Pick<Cue, 'loop' | 'mix' | 'size' | 'width'>>
export function modifyCues(
  editor: Editor,
  ids: string[],
  values: Properties | ((cue: Cue) => Properties),
) {
  const { read, project } = session()
  if (read || !ids.length) return
  const selection = new Set(ids)
  const apply = (cue: Cue) => (typeof values === 'function' ? values(cue) : values)
  if (project.document.kind === 'pdf') {
    const pins = project.document.pins.map((p) => (selection.has(p.id) ? { ...p, ...apply(p) } : p))
    edit('cue', (p) => ({ ...p, document: { kind: 'pdf', pins } }))
    return
  }
  const tr = editor.state.tr
  tr.doc.descendants((node, pos) => {
    if (node.type.name === 'musicCue' && selection.has(node.attrs.id)) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...apply(node.attrs as Cue) })
    }
  })
  if (tr.docChanged) editor.view.dispatch(tr.setMeta('action', 'cue'))
}
export function resizeCue(
  e: React.PointerEvent,
  editor: Editor,
  cue: Cue,
  corner: number | 'left' | 'right',
) {
  if (e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  const { selected, zoom } = session()
  const ids = selected.includes(cue.id) ? selected : [cue.id]
  const el = e.currentTarget,
    pointer = e.pointerId
  el.setPointerCapture(pointer)
  let size = cue.size
  const tags = ids
    .map((id) => document.querySelector<HTMLElement>('[data-cue="' + id + '"]')!)
    .filter(Boolean)
  const orig = tags.map((tag) => tag.style.fontSize)
  const widths = tags.map((tag) => ({ style: tag.style.width, pixels: tag.offsetWidth }))
  const changes = new Map<string, number>()
  const abort = new AbortController()
  const opts = { signal: abort.signal }
  function finish() {
    abort.abort()
    if (el.hasPointerCapture(pointer)) el.releasePointerCapture(pointer)
    tags.forEach((tag, i) => {
      tag.style.fontSize = orig[i]
      tag.style.width = widths[i].style
    })
  }
  window.addEventListener(
    'pointermove',
    (p) => {
      if (p.pointerId !== pointer) return
      if (typeof corner === 'string') {
        const dx = Math.round(((p.clientX - e.clientX) * (corner === 'right' ? 100 : -100)) / zoom)
        changes.clear()
        tags.forEach((tag, i) => {
          const minimum = Math.max(72, Math.ceil(parseFloat(orig[i]) * 7.5))
          const width = Math.min(1600, Math.max(minimum, widths[i].pixels + dx))
          if (dx && width !== widths[i].pixels) changes.set(tag.dataset.cue!, width)
          tag.style.width = dx ? width + 'px' : widths[i].style
        })
        return
      }
      const delta =
        (p.clientX - e.clientX) * (corner % 2 ? 1 : -1) +
        (p.clientY - e.clientY) * (corner >= 2 ? 1 : -1)
      size = Math.min(34, Math.max(12, cue.size + Math.round((delta * 25) / zoom)))
      tags.forEach(
        (tag, i) =>
          (tag.style.fontSize =
            Math.max(12, Math.min(34, parseFloat(orig[i]) + size - cue.size)) + 'px'),
      )
    },
    opts,
  )
  window.addEventListener(
    'pointerup',
    (p) => {
      if (p.pointerId !== pointer) return
      finish()
      if (changes.size) modifyCues(editor, [...changes.keys()], (c) => ({ width: changes.get(c.id)! }))
      if (size !== cue.size)
        modifyCues(editor, ids, (c) => ({ size: Math.max(12, Math.min(34, c.size + size - cue.size)) }))
    },
    opts,
  )
  el.addEventListener('lostpointercapture', finish, opts)
  window.addEventListener('pointercancel', finish, opts)
  window.addEventListener('blur', finish, opts)
  window.addEventListener(
    'keydown',
    (ev) => {
      if (ev.key === 'Escape') finish()
    },
    opts,
  )
}
