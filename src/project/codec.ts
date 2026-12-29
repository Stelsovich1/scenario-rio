import { getSchema } from '@tiptap/core'
import { extensions } from '../editor/schema'
import { cues, StoredDocument, type ProjectDocument, type Track } from './model'

export function parseDocument(data: unknown, tracks: Track[]): ProjectDocument {
  const raw = StoredDocument.parse(data)
  const doc: ProjectDocument =
    raw.kind === 'pdf' ? raw : { kind: 'text', body: getSchema(extensions).nodeFromJSON(raw.body) }
  if (doc.kind === 'text') doc.body.check()
  const ids = new Set(tracks.map((t) => t.id))
  for (const cue of cues(doc))
    if (!ids.has(cue.trackId)) throw Error('Тег ссылается на неизвестную запись')
  return doc
}
export function serializeDocument(document: ProjectDocument) {
  return document.kind === 'text' ? { kind: document.kind, body: document.body.toJSON() } : document
}
