import { DOMParser as PMParser, DOMSerializer, type Node as PMNode } from '@tiptap/pm/model'
import { getSchema } from '@tiptap/core'
import { extensions } from '../editor/schema'
import { cleanHtml } from '../editor/sanitize'
import { label, Format, type Project } from '../project/model'

const schema = getSchema(extensions)
export function fromHtml(input: string) {
  const el = document.createElement('div')
  el.innerHTML = cleanHtml(input)
  const doc = PMParser.fromSchema(schema).parse(el, { preserveWhitespace: true })
  doc.check()
  return doc
}
export function plain(input: string) {
  return schema.nodes.doc.create(
    null,
    input
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((text) => schema.nodes.paragraph.create(null, text ? schema.text(text) : null)),
  )
}
export function externalHtml(p: Project, labels: boolean) {
  if (p.document.kind !== 'text') throw Error('Нет текстового документа')
  const body = p.document.body
  const target = document.createElement('div')
  target.append(DOMSerializer.fromSchema(body.type.schema).serializeFragment(body.content))
  for (const el of target.querySelectorAll<HTMLElement>('[style]')) el.style.removeProperty('--text-ink')
  for (const el of target.querySelectorAll('[data-cue]')) {
    const track = p.tracks.find((t) => t.id === el.getAttribute('trackId'))
    el.replaceWith(document.createTextNode(labels && track ? ' [' + label(track) + '] ' : ''))
  }
  for (const el of target.querySelectorAll('[data-row]')) {
    if (!el.textContent && !el.querySelector('img')) el.remove()
    else {
      const paragraph = document.createElement('p')
      paragraph.append(...el.childNodes)
      el.replaceWith(paragraph)
    }
  }
  return target.innerHTML
}
export async function textFile(p: Project, labels: boolean) {
  const html = externalHtml(p, labels)
  if (p.format === 'html')
    return new Blob(
      ['<!doctype html><html lang="ru"><meta charset="UTF-8"><body>', html, '</body></html>'],
      { type: 'text/html;charset=utf-8' },
    )
  if (p.format === 'md') {
    const { default: Turndown } = await import('turndown')
    return new Blob([new Turndown({ headingStyle: 'atx' }).turndown(html)], {
      type: 'text/markdown;charset=utf-8',
    })
  }
  const rendered = fromHtml(html)
  const lines: string[] = []
  rendered.descendants((n) => {
    if (!n.isTextblock) return
    lines.push(
      n.textBetween(0, n.content.size, '', (node) => (node.type.name === 'hardBreak' ? '\n' : '')),
    )
    return false
  })
  return new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' })
}
export async function importFile(file: File) {
  const suffix = file.name.split('.').pop()!.toLowerCase()
  const format = Format.safeParse(suffix === 'markdown' ? 'md' : suffix === 'htm' ? 'html' : suffix)
  if (!format.success) throw Error('Поддерживаются DOCX, PDF, TXT, HTML и Markdown')
  const kind = format.data
  const limit = kind === 'pdf' ? 256 : kind === 'docx' ? 48 : 12
  if (!file.size || file.size > limit * 1024 * 1024)
    throw Error('Файл пуст или превышает ' + limit + ' МБ')
  const warnings: string[] = []
  const assets = new Map<string, Blob>()
  const source = file.name.slice(0, -suffix.length) + kind
  const common = { assets, original: file, source, format: kind }
  if (kind === 'pdf') {
    const { openPdf } = await import('./pdf')
    const pdf = await openPdf(file)
    await pdf.destroy()
    return { data: { ...common, document: { kind: 'pdf' as const, pins: [] } }, warnings }
  }
  let body: PMNode
  if (kind === 'docx') {
    const { readWord } = await import('./word')
    try {
      body = await readWord(file, warnings, assets)
    } catch (error) {
      if (error instanceof Error && /[А-Яа-я]/.test(error.message)) throw error
      throw Error('Не удалось прочитать DOCX. Проверьте формат и целостность файла.')
    }
  } else {
    const bytes = await file.arrayBuffer()
    let raw = ''
    try {
      raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      raw = new TextDecoder('windows-1251').decode(bytes)
      warnings.push('Текст прочитан в кодировке Windows-1251. При записи используется UTF-8.')
    }
    if (raw.includes('\0') || raw.startsWith('%PDF-') || raw.startsWith('PK\u0003\u0004'))
      throw Error('Содержимое не соответствует текстовому формату')
    if (kind === 'txt') body = plain(raw)
    else {
      const html = kind === 'md' ? await (await import('marked')).marked.parse(raw) : raw
      if (/<img\b(?![^>]*src=["']data:image)|<(table|iframe|script|style)\b/i.test(html))
        warnings.push('Внешние ресурсы и сложное оформление пропущены')
      body = fromHtml(html)
    }
  }
  return { data: { ...common, document: { kind: 'text' as const, body } }, warnings }
}
