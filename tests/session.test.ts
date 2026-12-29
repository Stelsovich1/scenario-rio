import { describe, it, expect } from 'vitest'
import { shortcut, type Focus } from '../src/app/keyboard'
import { session, edit, travel, master, dirty, openProject, patch } from '../src/project/session'
import { StoredDocument } from '../src/project/model'
import { uniqueFile, Cue, newCue, Manifest } from '../src/project/model'
const command = (key: string, focus: Focus, more: Partial<KeyboardEvent> = {}) =>
  shortcut(
    {
      key,
      code: key,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
      isComposing: false,
      repeat: false,
      ...more,
    },
    focus,
    false,
  )
describe('commands', () => {
  for (const scope of ['document', 'input', 'cue', 'interface', 'player', 'library', 'menu'] as const) {
    it('routes emergency keys before ' + scope, () => {
      expect(command('Escape', scope, { isComposing: true })).toEqual('stop')
      expect(command('F8', scope, { repeat: true })).toEqual('fade')
      const volume = ['interface', 'player', 'library', 'menu'].includes(scope)
      expect(command('+', scope)).toBe(volume ? 'louder' : undefined)
      expect(command('-', scope)).toBe(volume ? 'quieter' : undefined)
      expect(command('+', scope, { isComposing: true })).toBeUndefined()
      expect(command('KeyZ', scope, { ctrlKey: true })).toBe(scope === 'input' ? undefined : 'undo')
      expect(command('Enter', scope)).toBe(scope === 'cue' ? 'play' : undefined)
    })
  }
  it('leaves browser zoom, input actions and composing alone', () => {
    expect(command('+', 'interface', { ctrlKey: true })).toBeUndefined()
    expect(command('Enter', 'cue', { isComposing: true })).toBeUndefined()
    expect(command('ArrowLeft', 'document')).toBeUndefined()
    expect(command('ArrowLeft', 'cue')).toBe('previous')
    expect(command('ArrowRight', 'document', { altKey: true })).toBe('next')
    expect(command('KeyO', 'document', { ctrlKey: true })).toBe('open')
    expect(command('KeyN', 'document', { ctrlKey: true })).toBe('new')
    expect(command('KeyI', 'document', { ctrlKey: true, shiftKey: true })).toBe('import')
    expect(command('KeyI', 'document', { ctrlKey: true })).toBeUndefined()
  })
  it('shares one history, leaves master alone and invalidates redo', () => {
    const rename = (name: string) => edit('name', (p) => ({ ...p, name }))
    rename('1')
    rename('2')
    master(400)
    travel('undo')
    expect(session().project.name).toBe('1')
    expect(session().volume).toBe(100)
    travel('redo')
    expect(session().project.name).toBe('2')
    travel('undo')
    rename('3')
    travel('redo')
    expect(session().project.name).toBe('3')
    patch({ read: true })
    try {
      travel('undo')
      expect(session().project.name).toBe('3')
    } finally {
      patch({ read: false })
    }
  })
})
it('validates names and stable cue identity', () => {
  expect(uniqueFile('a.MP3', ['A.mp3', 'a (2).mp3'])).toBe('a (3).MP3')
  for (const invalid of ['..', 'NUL.wav', 'abc/xyz', '..\\xyz', 'file.'])
    expect(() => uniqueFile(invalid, [])).toThrow()
  const a = newCue('id'),
    b = newCue('id')
  expect(a.id).not.toBe(b.id)
  expect(Cue.parse(a)).toMatchObject({ size: 16, loop: false, mix: false })
  expect(Manifest.safeParse({ version: 2 }).success).toBeFalsy()
})

it('retains unsaved state after undo capacity is exhausted', () => {
  openProject(session().project)
  expect(dirty(session())).toBe(false)
  for (let i = 0; i < 92; i++) edit('step', (p) => ({ ...p, name: String(i) }))
  while (session().past.length) travel('undo')
  expect(session().project.name).toBe('1')
  expect(dirty(session())).toBe(true)
})
it('rejects invalid nested nodes, missing and repeated IDs', () => {
  const pin = { ...newCue('track'), page: 0, x: 0, y: 0 }
  expect(StoredDocument.safeParse({ kind: 'pdf', pins: [pin, pin] }).success).toBe(false)
  for (const child of [
    {},
    { type: 'other' },
    { type: 'musicCue', attrs: {} },
    { type: 'image', attrs: { src: 'https://example.invalid' } },
  ]) {
    expect(
      StoredDocument.safeParse({
        kind: 'text',
        body: { type: 'doc', content: [{ type: 'paragraph', content: [child] }] },
      }).success,
    ).toBe(false)
  }
})
