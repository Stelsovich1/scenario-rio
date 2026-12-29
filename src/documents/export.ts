import type { Node as PMNode } from '@tiptap/pm/model'
import { label, type Project } from '../project/model'
import { palette } from './palette'

function textColor(value?: string) {
  if (!value) return
  if (/^#[a-f0-9]{6}$/i.test(value)) return value.slice(1)
  const rgb = value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/)
  if (rgb)
    return rgb
      .slice(1)
      .map((c) => Number(c).toString(16).padStart(2, '0'))
      .join('')
}
function pt(raw: string) {
  return parseFloat(raw) * (raw.endsWith('pt') ? 1 : 0.75)
}
export async function documentFile(p: Project, labels = false) {
  if (p.document.kind === 'pdf' && p.original) return p.original
  if (p.document.kind !== 'text') throw Error('Невозможно преобразовать документ')
  if (p.format !== 'docx') return (await import('./formats')).textFile(p, labels)
  const {
    Document,
    Paragraph,
    TextRun,
    Packer,
    HeadingLevel,
    AlignmentType,
    ShadingType,
    HighlightColor,
    ImageRun,
    LevelFormat,
  } = await import('docx')
  const children: InstanceType<typeof Paragraph>[] = []
  const numbers = new Set<string>()
  function paragraph(node: PMNode, depth = 0, list = '', ref = '') {
    if (
      node.type.name === 'cueRow' &&
      !labels &&
      node.content.content.every((n) => n.type.name === 'musicCue')
    )
      return
    if (!node.inlineContent) {
      if (node.type.name === 'orderedList') {
        list = 'ordered'
        ref = 'list' + numbers.size
        numbers.add(ref)
      }
      if (node.type.name === 'bulletList') list = 'bullet'
      node.forEach((n) => paragraph(n, depth + Number(node.type.name === 'listItem'), list, ref))
      return
    }
    const parts: (InstanceType<typeof TextRun> | InstanceType<typeof ImageRun>)[] = []
    node.forEach((n) => {
      if (n.type.name === 'musicCue') {
        const track = p.tracks.find((t) => t.id === n.attrs.trackId)
        if (labels && track)
          parts.push(
            new TextRun({ text: ' [' + label(track) + '] ', color: textColor(track.color), bold: true }),
          )
      } else if (n.type.name === 'hardBreak') parts.push(new TextRun({ break: 1 }))
      else if (n.type.name === 'image') {
        const match = String(n.attrs.src).match(/^data:image\/(png|jpeg|gif);base64,(.+)$/)
        if (!match) return
        const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0))
        const w = Math.min(550, Number(n.attrs.width) || 300)
        const h = n.attrs.height ? (w * Number(n.attrs.height)) / (Number(n.attrs.width) || w) : w * 0.75
        parts.push(
          new ImageRun({
            type: match[1] === 'png' ? 'png' : match[1] === 'gif' ? 'gif' : 'jpg',
            data: bytes,
            transformation: { width: w, height: h },
          }),
        )
      } else if (n.isText) {
        const marks = n.marks.map((m) => m.type.name)
        const attrs = n.marks.find((m) => m.type.name === 'textStyle')?.attrs
        const fill = textColor(n.marks.find((m) => m.type.name === 'highlight')?.attrs.color)
        const highlight =
          fill && Object.values(HighlightColor).find((name) => palette[name] === fill.toLowerCase())
        parts.push(
          new TextRun({
            text: n.text,
            font: attrs?.fontFamily?.replace(/["']/g, ''),
            size: attrs?.fontSize ? Math.round(pt(attrs.fontSize) * 2) : undefined,
            color: textColor(attrs?.color),
            bold: marks.includes('bold') || undefined,
            italics: marks.includes('italic') || undefined,
            underline: marks.includes('underline') ? {} : undefined,
            strike: marks.includes('strike') || undefined,
            highlight: highlight || undefined,
            shading: fill && !highlight ? { type: ShadingType.CLEAR, fill } : undefined,
          }),
        )
      }
    })
    const a = node.attrs
    const levels = [
      HeadingLevel.HEADING_1,
      HeadingLevel.HEADING_2,
      HeadingLevel.HEADING_3,
      HeadingLevel.HEADING_4,
      HeadingLevel.HEADING_5,
      HeadingLevel.HEADING_6,
    ]
    children.push(
      new Paragraph({
        children: parts,
        heading: node.type.name === 'heading' ? levels[a.level - 1] : undefined,
        bullet: depth && list === 'bullet' ? { level: Math.min(8, depth - 1) } : undefined,
        numbering:
          depth && list === 'ordered' ? { reference: ref, level: Math.min(8, depth - 1) } : undefined,
        alignment:
          a.textAlign === 'center'
            ? AlignmentType.CENTER
            : a.textAlign === 'right'
              ? AlignmentType.RIGHT
              : a.textAlign === 'justify'
                ? AlignmentType.JUSTIFIED
                : undefined,
        indent: {
          left: a.indent ? Math.round(pt(a.indent) * 20) : undefined,
          firstLine: a.firstLine && pt(a.firstLine) > 0 ? Math.round(pt(a.firstLine) * 20) : undefined,
          hanging: a.firstLine && pt(a.firstLine) < 0 ? -Math.round(pt(a.firstLine) * 20) : undefined,
        },
      }),
    )
  }
  paragraph(p.document.body)
  const config = Array.from(numbers, (reference) => ({
    reference,
    levels: Array.from({ length: 9 }, (_, level) => ({
      level,
      format: LevelFormat.DECIMAL,
      text: '%' + (level + 1) + '.',
      alignment: AlignmentType.LEFT,
    })),
  }))
  return Packer.toBlob(new Document({ numbering: { config }, sections: [{ children }] }))
}
