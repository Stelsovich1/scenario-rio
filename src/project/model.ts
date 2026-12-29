import { z } from 'zod'
import type { Node as DocNode } from '@tiptap/pm/model'

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
export const fileName = z
  .string()
  .min(1)
  .max(240)
  .refine(
    (name) =>
      !/[<>:"/\\|?*\u0000-\u001F]/.test(name) &&
      !/[ .]$/.test(name) &&
      !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name),
    'Недопустимое имя файла',
  )
export const Format = z.enum(['docx', 'md', 'txt', 'html', 'pdf'])
export type Format = z.infer<typeof Format>
export const Cue = z.object({
  id,
  trackId: id,
  size: z.number().int().min(12).max(34),
  width: z.number().int().min(72).max(1600).nullish(),
  loop: z.boolean(),
  mix: z.boolean(),
})
export type Cue = z.infer<typeof Cue>
export const Pin = Cue.extend({
  page: z.number().int().nonnegative(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
})
export type Pin = z.infer<typeof Pin>
const hexColor = z.string().regex(/^#[a-f0-9]{6}$/i)
export const colors = [
  '#2368d5',
  '#8c49cd',
  '#138565',
  '#ce661a',
  '#c33e70',
  '#477481',
  '#6065ba',
  '#bd4946',
  '#a48210',
  '#667083',
] as const
export const Track = z.object({
  id,
  file: fileName,
  original: fileName,
  label: z.string().max(512),
  color: hexColor,
  duration: z.number().nonnegative(),
  addedAt: z.string().datetime(),
  metadata: z.object({
    artist: z.string().optional(),
    title: z.string().optional(),
    album: z.string().optional(),
    format: z.string().optional(),
    bitrate: z.number().optional(),
    channels: z.number().optional(),
    sampleRate: z.number().optional(),
    cover: z.string().optional(),
  }),
})
export type Track = z.infer<typeof Track>
export const Manifest = z
  .object({
    version: z.literal(1),
    id,
    revision: z.number().int().positive(),
    name: fileName,
    source: fileName,
    format: Format,
    tracks: z.array(Track),
    palette: z.array(hexColor).length(colors.length).optional(),
    assets: z.array(fileName),
    digests: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/)),
  })
  .superRefine((m, ctx) => {
    for (const list of [
      m.tracks.map((t) => t.id),
      m.tracks.map((t) => t.file.toLowerCase()),
      m.assets.map((s) => s.toLowerCase()),
    ]) {
      if (list.length !== new Set(list).size)
        ctx.addIssue({ code: 'custom', message: 'Повтор идентификатора или имени файла' })
    }
    if (!m.source.toLowerCase().endsWith('.' + m.format))
      ctx.addIssue({ code: 'custom', message: 'Формат исходника не совпадает' })
  })
export type Manifest = z.infer<typeof Manifest>
const ModelNode: z.ZodType<unknown> = z.lazy(() =>
  z
    .object({
      type: z.enum([
        'paragraph',
        'heading',
        'text',
        'image',
        'musicCue',
        'cueRow',
        'blockquote',
        'bulletList',
        'orderedList',
        'listItem',
        'codeBlock',
        'hardBreak',
        'horizontalRule',
      ]),
      content: z.array(ModelNode).optional(),
      attrs: z.record(z.string(), z.unknown()).optional(),
      text: z.string().optional(),
      marks: z.array(z.unknown()).optional(),
    })
    .superRefine((node, ctx) => {
      if (
        (node.type === 'text') !== (node.text !== undefined) ||
        (['text', 'musicCue', 'hardBreak', 'horizontalRule', 'image'].includes(node.type) &&
          node.content !== undefined)
      )
        ctx.addIssue({ code: 'custom', message: 'Недопустимое содержимое узла' })
      if (node.type === 'musicCue' && !Cue.safeParse(node.attrs).success)
        ctx.addIssue({ code: 'custom', message: 'Повреждён музыкальный тег' })
      if (
        node.type === 'image' &&
        !/^data:image\/(png|jpeg|webp|gif);base64,/i.test(String(node.attrs?.src))
      )
        ctx.addIssue({ code: 'custom', message: 'Нелокальное изображение' })
    }),
)
export const StoredDocument = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('text'),
      body: z.object({ type: z.literal('doc'), content: z.array(ModelNode).min(1) }),
    }),
    z.object({ kind: z.literal('pdf'), pins: z.array(Pin) }),
  ])
  .superRefine((doc, ctx) => {
    const ids: string[] = []
    function visit(v: unknown) {
      const item = v as { type: string; attrs?: Cue; content?: unknown[] }
      if (item.type === 'musicCue' && item.attrs) ids.push(item.attrs.id)
      item.content?.forEach(visit)
    }
    if (doc.kind === 'pdf') ids.push(...doc.pins.map((p) => p.id))
    else visit(doc.body)
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: 'custom', message: 'Повтор идентификатора тега' })
  })
export type ProjectDocument = { kind: 'text'; body: DocNode } | { kind: 'pdf'; pins: Pin[] }
export interface Project {
  id: string
  name: string
  source: string
  format: Format
  document: ProjectDocument
  tracks: Track[]
  palette: readonly string[]
  audio: ReadonlyMap<string, File>
  assets: ReadonlyMap<string, Blob>
  original?: Blob
}
export function label(track: Track) {
  return track.label || track.file
}
export function newCue(trackId: string): Cue {
  return { id: crypto.randomUUID(), trackId, size: 16, loop: false, mix: false }
}
export function newProject(body: DocNode): Project {
  return {
    id: crypto.randomUUID(),
    name: 'Без названия',
    source: 'Сценарий.docx',
    format: 'docx',
    document: { kind: 'text', body },
    tracks: [],
    palette: colors,
    audio: new Map(),
    assets: new Map(),
  }
}
export function cues(doc: ProjectDocument): Cue[] {
  if (doc.kind === 'pdf') return [...doc.pins].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x)
  const result: Cue[] = []
  doc.body.descendants((node) => {
    if (node.type.name === 'musicCue') result.push(Cue.parse(node.attrs))
  })
  return result
}
export function uniqueFile(input: string, existing: Iterable<string>) {
  const name = fileName.parse(input)
  const keys = new Set(Array.from(existing, (s) => s.toLowerCase()))
  const split = name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length
  let candidate = name
  for (let i = 2; keys.has(candidate.toLowerCase()); i++) {
    const suffix = ' (' + i + ')' + name.slice(split)
    candidate = fileName.parse(name.slice(0, Math.min(split, 240 - suffix.length)) + suffix)
  }
  return candidate
}
