import type { Editor } from '@tiptap/core'
import { cues, newCue, label, type Cue, type Track } from '../project/model'
import { patch, session, edit } from '../project/session'
import { locatePin, movePins } from '../documents/positions'
import { put, type Target } from './cues'
import s from '../ui/music.module.css'
import { tone } from '../ui/color'

function hit(
  editor: Editor,
  x: number,
  y: number,
  inline: boolean,
  line: HTMLDivElement,
): Target | undefined {
  const root = editor.view.dom
  const rect = root.getBoundingClientRect()
  const view = root.closest('article')!.getBoundingClientRect()
  if (x < view.left || x > view.right || y < view.top || y > view.bottom) return
  const point = editor.view.posAtCoords({ left: x, top: y })
  const pos = point?.pos ?? (y < rect.top ? 0 : editor.state.doc.content.size)
  const resolved = editor.state.doc.resolve(pos)
  if (
    (inline || (resolved.parent.type.name === 'cueRow' && !resolved.parent.textContent)) &&
    resolved.parent.inlineContent
  ) {
    const at = editor.view.coordsAtPos(pos)
    Object.assign(line.style, {
      left: at.left + 'px',
      top: at.top + 'px',
      width: '3px',
      height: at.bottom - at.top + 'px',
    })
    return { pos, inline: true }
  }
  let offset = 0,
    edge = rect.top + 25
  for (const child of root.children) {
    const box = child.getBoundingClientRect()
    if (y < box.top + box.height / 2) {
      edge = box.top - 4
      break
    }
    edge = box.bottom + 4
    const node = editor.state.doc.maybeChild(Array.prototype.indexOf.call(root.children, child))
    if (node) offset += node.nodeSize
  }
  Object.assign(line.style, {
    left: rect.left + 22 + 'px',
    top: Math.max(view.top + 2, Math.min(view.bottom - 4, edge)) + 'px',
    width: Math.max(1, rect.width - 44) + 'px',
    height: '2px',
  })
  return { pos: offset, inline: false }
}
export function beginDrag(
  event: React.PointerEvent<HTMLElement>,
  editor: Editor,
  origin: Track | Cue,
  onClick?: () => void,
) {
  if (event.button !== 0 || event.ctrlKey || event.metaKey) return
  const moving = 'trackId' in origin
  const startX = event.clientX,
    startY = event.clientY
  const host = event.target instanceof HTMLElement ? event.target : event.currentTarget,
    pointer = event.pointerId
  const { selected, read, project } = session()
  const initialBox = event.currentTarget.getBoundingClientRect()
  const grab = { x: startX - initialBox.left, y: startY - initialBox.top }
  if (read && !moving) return
  const items = moving
    ? selected.includes(origin.id)
      ? cues(project.document).filter((c) => selected.includes(c.id))
      : [origin]
    : [newCue(origin.id)]
  const ghost = document.createElement('div'),
    line = document.createElement('div')
  const area = editor.view.dom.closest('article')!
  let x = startX,
    y = startY,
    shift = event.shiftKey,
    dragging = false,
    raf = 0,
    target: Target | undefined
  const cleanup = new AbortController()
  const options = { signal: cleanup.signal }
  const previews = new Map<string, HTMLElement>()
  function placement(px: number, py: number) {
    if (project.document.kind !== 'pdf') return
    const location = locatePin(px, py)
    if (!location) return
    const pages = Array.from(area.querySelectorAll('[data-page]'), (p) => p.getBoundingClientRect())
    const pins = movePins(
      project.document.pins,
      items,
      moving ? origin : items[0],
      location.spot,
      pages,
      grab,
    )
    return { pages, pins }
  }
  function frame() {
    if (!host.isConnected || !area.isConnected || session().project !== project || session().read) {
      cancel()
      return
    }
    const rect = area.getBoundingClientRect()
    if (x > rect.left && x < rect.right && y >= rect.top && y <= rect.bottom) {
      const delta = y < rect.top + 34 ? -10 : y > rect.bottom - 34 ? 10 : 0
      if (delta) area.scrollTop += delta
    }
    const left = Math.max(8, Math.min(x + 12, innerWidth - ghost.offsetWidth - 8))
    const top = Math.max(10, Math.min(y + 12, innerHeight - ghost.offsetHeight - 8))
    ghost.style.transform = 'translate(' + left + 'px,' + top + 'px)'
    const map = placement(x, y)
    for (const [id, tag] of previews) {
      const clock = tag.querySelector('small')
      if (!clock) continue
      const current = document.querySelector('[data-cue="' + id + '"] small')
      if (current && current.textContent !== clock.textContent) clock.textContent = current.textContent
    }
    if (map) {
      ghost.dataset.map = 'true'
      ghost.style.transform = 'none'
      for (const pin of map.pins) {
        const tag = previews.get(pin.id)
        if (!tag) continue
        const page = map.pages[pin.page]
        tag.style.left = page.left + pin.x * (page.width - tag.offsetWidth) + 'px'
        tag.style.top = page.top + pin.y * (page.height - tag.offsetHeight) + 'px'
      }
      const count = ghost.querySelector('strong')
      if (count) {
        count.style.left = Math.min(innerWidth - 54, x + 8) + 'px'
        count.style.top = Math.max(8, y - 32) + 'px'
      }
    } else delete ghost.dataset.map
    target = project.document.kind === 'text' ? hit(editor, x, y, shift, line) : undefined
    line.hidden = !target
    raf = requestAnimationFrame(frame)
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== pointer) return
    x = e.clientX
    y = e.clientY
    shift = e.shiftKey
    if (dragging || Math.hypot(x - startX, y - startY) < 5) return
    if (read) return cancel()
    dragging = true
    ghost.className = s.ghost
    ghost.setAttribute('aria-hidden', 'true')
    ghost.inert = true
    line.className = s.line
    if (moving) patch({ selected: items.map((c) => c.id) })
    for (const item of items) {
      const track = project.tracks.find((t) => t.id === item.trackId)!
      const tag = document.createElement('span')
      for (const [key, value] of Object.entries(tone(track.color)))
        tag.style.setProperty(key, String(value))
      tag.style.fontSize = (item.size * session().zoom) / 100 + 'px'
      if (item.width) tag.style.width = (item.width * session().zoom) / 100 + 'px'
      tag.className = s.tag
      const source = document.querySelector('[data-cue="' + item.id + '"]')
      if (source) {
        for (const child of source.children)
          if (!child.matches('[data-corner],[data-side]')) tag.append(child.cloneNode(true))
        source.classList.add(s.moving)
      } else {
        const name = document.createElement('span')
        name.className = s.ellipsis
        name.textContent = label(track)
        tag.append('▶', name)
      }
      previews.set(item.id, tag)
      ghost.append(tag)
    }
    if (items.length > 1) {
      const total = document.createElement('strong')
      total.textContent = '× ' + items.length
      ghost.prepend(total)
    }
    document.body.append(ghost, line)
    frame()
  }
  function cancel() {
    cleanup.abort()
    cancelAnimationFrame(raf)
    ghost.remove()
    line.remove()
    if (host.hasPointerCapture(pointer)) host.releasePointerCapture(pointer)
    for (const item of items)
      document.querySelector('[data-cue="' + item.id + '"]')?.classList.remove(s.moving)
  }
  function finish(e: PointerEvent) {
    if (e.pointerId !== pointer) return
    cancel()
    if (!dragging) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) < 5 && read === session().read) onClick?.()
      return
    }
    if (project.document !== session().project.document) return
    if (project.document.kind === 'pdf') {
      const map = placement(e.clientX, e.clientY)
      if (map) {
        const { pins } = map
        edit('pin', (p) => ({ ...p, document: { kind: 'pdf', pins } }))
        patch({ selected: moving ? items.map((item) => item.id) : [] })
      }
      return
    }
    target = hit(editor, e.clientX, e.clientY, e.shiftKey, line)
    if (target) put(editor, target, items, moving)
  }
  host.setPointerCapture(pointer)
  host.addEventListener('pointermove', move, options)
  host.addEventListener('pointerup', finish, options)
  host.addEventListener('pointercancel', cancel, options)
  host.addEventListener('lostpointercapture', cancel, options)
  window.addEventListener('blur', cancel, options)
  window.addEventListener(
    'keyup',
    (e) => {
      shift = e.shiftKey
    },
    options,
  )
  window.addEventListener(
    'keydown',
    (e) => {
      shift = e.shiftKey
      if (e.key === 'Escape') cancel()
    },
    options,
  )
}
