import { Node, Extension, mergeAttributes } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TextStyle, Color, FontSize, FontFamily } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import TextAlign from '@tiptap/extension-text-align'
import Image from '@tiptap/extension-image'

const Indent = Extension.create({
  name: 'indent',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          indent: {
            default: null,
            parseHTML: (node) => node.style.marginLeft || null,
            renderHTML: (a) => (a.indent ? { style: 'margin-left:' + a.indent } : {}),
          },
          firstLine: {
            default: null,
            parseHTML: (node) => node.style.textIndent || null,
            renderHTML: (a) => (a.firstLine ? { style: 'text-indent:' + a.firstLine } : {}),
          },
        },
      },
    ]
  },
})
const CueRow = Node.create({
  name: 'cueRow',
  group: 'block',
  // This is an editable text block. Isolation blocks Enter and creates a gap cursor at its end.
  content: 'inline*',
  renderHTML: () => ['div', { 'data-row': '' }, 0],
})
export const MusicCue = Node.create({
  name: 'musicCue',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  addAttributes: () => ({
    id: { default: null },
    trackId: { default: null },
    loop: { default: false },
    mix: { default: false },
    size: { default: 16 },
    width: { default: null },
  }),
  renderHTML: ({ HTMLAttributes }) => [
    'span',
    mergeAttributes(HTMLAttributes, { 'data-cue': HTMLAttributes.id }),
  ],
})
export const extensions = [
  StarterKit.configure({ undoRedo: false, trailingNode: false, link: { openOnClick: false } }),
  TextStyle.extend({
    renderHTML({ HTMLAttributes, mark }) {
      const color = mark.attrs.color
      const style = HTMLAttributes.style ?? ''
      return ['span', { ...HTMLAttributes, style: color ? style + ';--text-ink:' + color : style }, 0]
    },
  }),
  Color,
  FontSize,
  FontFamily,
  Highlight.extend({
    renderHTML({ HTMLAttributes }) {
      return [
        'mark',
        { ...HTMLAttributes, style: HTMLAttributes.style?.replace('; color: inherit', '') },
        0,
      ]
    },
  }).configure({ multicolor: true }),
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  Image.configure({ allowBase64: true, inline: true }),
  Indent,
  CueRow,
  MusicCue,
]
