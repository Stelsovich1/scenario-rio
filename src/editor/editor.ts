import { Editor } from '@tiptap/core'
import { edit, session, useSession } from '../project/session'
import { extensions, MusicCue } from './schema'
import { ReactNodeViewRenderer } from '@tiptap/react'
import { CueNode } from '../ui/CueButton'
import { cleanHtml } from './sanitize'
import { clipboard, dropSelection } from './clipboard'
import type { SelectionBookmark } from '@tiptap/pm/state'
export function createEditor() {
  const doc = session().project.document
  let before: SelectionBookmark | undefined
  const editor = new Editor({
    extensions: extensions.map((ext) =>
      ext === MusicCue
        ? MusicCue.extend({
            addNodeView: () => ReactNodeViewRenderer(CueNode, { as: 'span', stopEvent: () => true }),
          })
        : ext,
    ),
    content: doc.kind === 'text' ? doc.body.toJSON() : undefined,
    editorProps: {
      handleDOMEvents: clipboard,
      handleDrop: dropSelection,
      transformPastedHTML: cleanHtml,
      attributes: {
        'aria-label': 'Текст сценария',
        role: 'textbox',
        'aria-multiline': 'true',
        spellcheck: 'false',
      },
    },
    onUpdate({ editor, transaction }) {
      const body = editor.state.doc
      let affectsCue = false
      if (transaction.before.content.size && transaction.steps.length === 1) {
        transaction.mapping.maps[0]?.forEach((from, to) => {
          if (to > from)
            transaction.before.nodesBetween(from, to, (node) => {
              if (node.type.name === 'musicCue') affectsCue = true
            })
        })
      }
      const kind =
        transaction.getMeta('action') ??
        (affectsCue ? 'delete-cue' : undefined) ??
        (transaction.getMeta('uiEvent') === 'input' ? undefined : transaction.getMeta('uiEvent')) ??
        (transaction.steps.length === 1 && transaction.steps[0].toJSON().stepType === 'replace'
          ? 'typing'
          : 'format')
      edit(
        kind,
        (project) =>
          project.document.kind === 'pdf' || project.document.body === body
            ? project
            : { ...project, document: { kind: 'text', body } },
        before,
        editor.state.selection.getBookmark(),
      )
    },
  })

  editor.on('beforeTransaction', ({ editor, transaction }) => {
    if (transaction.docChanged) before = editor.state.selection.getBookmark()
  })
  const unsubscribe = useSession.subscribe((state, prev) => {
    if (state.read !== prev.read) editor.setEditable(!state.read, false)
    const doc = state.project.document
    if (doc.kind === 'text' && doc !== prev.project.document && doc.body !== editor.state.doc) {
      const body =
        doc.body.type.schema === editor.schema ? doc.body : editor.schema.nodeFromJSON(doc.body.toJSON())
      const tr = editor.state.tr.replaceWith(0, editor.state.doc.content.size, body.content)
      if (state.bookmark) tr.setSelection(state.bookmark.resolve(tr.doc))
      editor.view.dispatch(tr.setMeta('preventUpdate', true))
    }
  })
  editor.on('destroy', unsubscribe)
  return editor
}
