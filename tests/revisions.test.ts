import { it, expect, vi, afterEach } from 'vitest'
import { colors, newProject, type Project } from '../src/project/model'
import { session } from '../src/project/session'
import { save, load } from '../src/storage/folder'
import { rollbackNew } from '../src/storage/revisions'
import { manifestPath, bodyPath, digest } from '../src/storage/io'
import { getSchema } from '@tiptap/core'
import { extensions } from '../src/editor/schema'

function disk() {
  const files = new Map<string, File>(),
    directories = new Set<string>()
  const writes: string[] = []
  const modes: string[] = []
  let duringWrite: ((key: string) => void) | undefined
  let failAt = Infinity
  function folder(prefix = ''): FileSystemDirectoryHandle {
    function fail() {
      throw new DOMException('missing', 'NotFoundError')
    }
    return {
      async *values() {
        yield* directories
      },
      async removeEntry(name: string) {
        files.delete(prefix + name)
      },
      async getDirectoryHandle(name: string, { create = false } = {}) {
        const key = prefix + name + '/'
        if (!create && !directories.has(key)) fail()
        directories.add(key)
        return folder(key)
      },
      async getFileHandle(name: string, { create = false } = {}) {
        const key = prefix + name
        if (!files.has(key)) {
          if (!create) fail()
          files.set(key, new File([], name))
        }
        return {
          getFile: async () => files.get(key)!,
          async createWritable(options: { mode?: string } = {}) {
            if (key === manifestPath) modes.push(options.mode ?? 'siloed')
            let next: Blob
            return {
              async write(data: Blob) {
                next = data
                duringWrite?.(key)
              },
              async close() {
                writes.push(key)
                if (writes.length === failAt) throw new DOMException('full', 'QuotaExceededError')
                files.set(key, new File([next], name))
              },
              async abort() {},
            }
          },
        }
      },
    } as unknown as FileSystemDirectoryHandle
  }
  vi.stubGlobal('navigator', { locks: { request: (_: string, fn: () => Promise<void>) => fn() } })
  return {
    root: folder(),
    files,
    writes,
    modes,
    intercept: (fn: (key: string) => void) => {
      duringWrite = fn
    },
    breakAt: (step: number) => {
      failAt = step
    },
  }
}
afterEach(() => vi.unstubAllGlobals())
const schema = getSchema(extensions)
function example(text: string, base?: Project) {
  const body = schema.nodes.doc.create(null, [schema.nodes.paragraph.create(null, schema.text(text))])
  const p = base ?? newProject(body)
  const track = {
    id: 'one',
    file: 'test.wav',
    original: 'test.wav',
    label: text,
    color: '#247834',
    duration: 1,
    addedAt: '2026-01-01T00:00:00Z',
    metadata: {},
  }
  return {
    ...p,
    document: { kind: 'text' as const, body },
    tracks: [track],
    audio: new Map([['one', new File([text], 'test.wav')]]),
  }
}
it('opens old projects with default colors and saves palette changes without rewriting music', async () => {
  const d = disk()
  const legacy = await save(d.root, example('original'))
  delete legacy.palette
  d.files.set(manifestPath, new File([JSON.stringify(legacy)], 'project.json'))
  const { project, manifest } = await load(d.root)
  expect(project.palette).toEqual(colors)
  const palette = [...colors.slice(0, -1), '#aabbcc']
  d.writes.length = 0
  await save(d.root, { ...project, palette }, manifest)
  expect(d.writes).not.toContain('Music/test.wav')
  expect((await load(d.root)).project.palette).toEqual(palette)
})
it('fault injection at every close preserves a readable revision and permits retry', async () => {
  const initial = example('old')
  const changed = example('new', initial)
  const probe = disk()
  const first = await save(probe.root, initial)
  const foreign = new File(['foreign'], 'test.wav')
  const rollback = disk()
  await rollback.root.getDirectoryHandle('Music', { create: true })
  rollback.files.set('Music/test.wav', foreign)
  await rollbackNew(rollback.root, first, new Set(['Music/test.wav']))
  expect(rollback.files.get('Music/test.wav')).toBe(foreign)
  probe.writes.length = 0
  await save(probe.root, changed, first)
  expect(probe.writes.at(-1)).toBe(manifestPath)
  expect(probe.writes.indexOf('Music/test.wav')).toBeLessThan(probe.writes.indexOf(bodyPath))
  expect(probe.writes).toContain('.scenario/pending.json')
  for (let i = 1; i <= probe.writes.length; i++) {
    const d = disk()
    const revision = await save(d.root, initial)
    d.writes.length = 0
    d.breakAt(i)
    await expect(save(d.root, changed, revision)).rejects.toMatchObject({ name: 'QuotaExceededError' })
    const recovered = await load(d.root)
    expect(recovered.manifest.revision).toBe(1)
    expect(recovered.project.tracks[0].label).toBe('old')
    expect(
      recovered.project.document.kind === 'text' && recovered.project.document.body.textContent,
    ).toBe('old')
    expect(await recovered.project.audio.get('one')!.text()).toBe('old')
    await save(d.root, changed, recovered.manifest)
    const done = await load(d.root)
    expect(done.warnings).toEqual([])
    expect(done.manifest.revision).toBe(2)
    expect(await done.project.audio.get('one')!.text()).toBe('new')
    expect(await digest(d.files.get(done.project.source)!)).toBe(
      done.manifest.digests[done.project.source],
    )
  }
})
it('does not rewrite unchanged audio or accept stale writers or external changes', async () => {
  const d = disk(),
    p = example('one')
  const first = await save(d.root, p)
  d.writes.length = 0
  const second = await save(d.root, p, first)
  expect(d.modes).toEqual(['exclusive', 'exclusive'])
  expect(d.writes).not.toContain('Music/test.wav')
  await expect(save(d.root, p, first)).rejects.toThrow('другом окне')
  d.files.set(p.source, new File(['external'], p.source))
  await expect(save(d.root, p, second)).rejects.toThrow('Внешнее изменение')
  expect(await d.files.get(p.source)?.text()).toBe('external')
  await expect(save(d.root, p)).rejects.toThrow('занята')
  const concurrent = disk()
  const base = await save(concurrent.root, p)
  const changedMusic = new File(['external'], 'test.wav')
  concurrent.intercept((key) => {
    if (key === manifestPath) concurrent.files.set('Music/test.wav', changedMusic)
  })
  await expect(save(concurrent.root, { ...p, name: 'updated' }, base)).rejects.toThrow(
    'Изменён или повреждён',
  )
  expect(concurrent.files.get('Music/test.wav')).toBe(changedMusic)
  expect(JSON.parse(await concurrent.files.get(manifestPath)!.text()).revision).toBe(1)
  expect(concurrent.files.has('.scenario/pending.json')).toBe(true)
  for (const phase of ['before', 'during', 'manifest', 'late']) {
    const tmp = disk()
    const prior = await save(tmp.root, p)
    const target = phase === 'manifest' ? manifestPath : 'Music/test.wav'
    const foreign = new File(
      [phase === 'manifest' ? JSON.stringify({ ...prior, revision: 99 }) : 'foreign'],
      'external',
    )
    const inject = () => tmp.files.set(target, foreign)
    let writes = 0
    tmp.intercept((key) => {
      if (phase === 'late') {
        if (key === manifestPath) inject()
        return
      }
      if (key !== 'Music/test.wav') return
      writes++
      if (phase !== 'before') inject()
    })
    await expect(
      save(tmp.root, example('new', p), prior, phase === 'before' ? inject : undefined),
    ).rejects.toThrow(/Внешнее изменение|другом окне|Изменён или повреждён/)
    expect(tmp.files.get(target)).toBe(foreign)
    if (phase === 'late') expect(JSON.parse(await tmp.files.get(manifestPath)!.text()).revision).toBe(1)
    if (phase === 'before') expect(writes).toBe(0)
    if (phase === 'manifest') expect(await tmp.files.get('Music/test.wav')?.text()).toBe('one')
  }
})
it('reports a complete new revision when the journal survives manifest close', async () => {
  const d = disk()
  const p = example('first')
  const before = await save(d.root, p)
  const after = await save(d.root, example('second', p), before)
  d.files.set('.scenario/pending.json', new File([JSON.stringify({ before, after })], 'pending.json'))
  const opened = await load(d.root)
  expect(opened.manifest.revision).toBe(2)
  expect(opened.warnings.join(' ')).toContain('Сохранение было прервано')
  await save(d.root, opened.project, opened.manifest)
  expect((await load(d.root)).warnings).toEqual([])
})
it('unknown manifest version never silently falls back to an old backup', async () => {
  const d = disk(),
    p = session().project
  const first = await save(d.root, p)
  await save(d.root, p, first)
  d.files.set(manifestPath, new File(['{"version":42}'], 'project.json'))
  await expect(load(d.root)).rejects.toThrow('Версия проекта')
})

it('retries a replacement when the old audio file was already missing before the interruption', async () => {
  const d = disk(),
    initial = example('one')
  const first = await save(d.root, initial)
  d.files.delete('Music/test.wav')
  const replacement = example('replacement', initial)
  replacement.tracks[0].file = 'replacement.wav'
  let interrupt = true
  d.intercept((key) => {
    if (interrupt && key === manifestPath) {
      interrupt = false
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await expect(save(d.root, replacement, first)).rejects.toMatchObject({ name: 'QuotaExceededError' })
  expect(d.files.has('.scenario/pending.json')).toBe(true)
  const next = await save(d.root, replacement, first)
  expect(next.revision).toBe(2)
  expect(await d.files.get('Music/replacement.wav')?.text()).toBe('replacement')
  expect(d.files.has('Music/test.wav')).toBe(false)
  expect((await load(d.root)).warnings).toEqual([])
})
