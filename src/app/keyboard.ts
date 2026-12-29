import { z } from 'zod'

export const Command = z.enum([
  'stop',
  'fade',
  'save',
  'copy',
  'new',
  'open',
  'import',
  'undo',
  'redo',
  'previous',
  'next',
  'play',
  'louder',
  'quieter',
  'all',
])
export type Command = z.infer<typeof Command>
export type Focus = 'document' | 'cue' | 'input' | 'interface' | 'menu' | 'library' | 'player'

export function scope(target: EventTarget | null): Focus {
  if (!(target instanceof Element)) return 'interface'
  if (
    target.closest(
      'input:not([type="range"]):not([type="checkbox"]),textarea,select,[role="textbox"]:not(.ProseMirror)',
    )
  )
    return 'input'
  if (target.closest('[data-cue]')) return 'cue'
  if (target.closest('[data-document],[contenteditable="true"]')) return 'document'
  if (target.closest('[role="menu"]')) return 'menu'
  if (target.closest('aside')) return 'library'
  if (target.closest('[data-players]')) return 'player'
  return 'interface'
}
type Key = Pick<
  KeyboardEvent,
  'key' | 'code' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'isComposing' | 'repeat'
>
export function shortcut(event: Key, focus: Focus, read: boolean): Command | undefined {
  const { key, code, altKey, shiftKey } = event
  if (key === 'Escape') return 'stop'
  if (key === 'F8') return 'fade'
  if (event.isComposing) return
  if (event.ctrlKey || event.metaKey) {
    if (altKey) return
    if (code === 'KeyS') return shiftKey ? 'copy' : 'save'
    if (focus === 'input') return
    if (code === 'KeyA' && focus === 'document') return 'all'
    if (!read) {
      if (code === 'KeyN' && !shiftKey) return 'new'
      if (code === 'KeyO' && !shiftKey) return 'open'
      if (code === 'KeyI' && shiftKey) return 'import'
      if (code === 'KeyZ') return shiftKey ? 'redo' : 'undo'
      if (code === 'KeyY') return 'redo'
    }
    return
  }
  if (altKey) {
    if (key === 'ArrowLeft') return 'previous'
    if (key === 'ArrowRight') return 'next'
    return
  }
  if (focus === 'cue') {
    if (key === 'Enter' || key === ' ') return 'play'
    if (['ArrowLeft', 'ArrowUp'].includes(key)) return 'previous'
    if (['ArrowRight', 'ArrowDown'].includes(key)) return 'next'
  }
  if (!['input', 'document', 'cue'].includes(focus)) {
    if (key === '+') return 'louder'
    if (key === '-') return 'quieter'
  }
}
