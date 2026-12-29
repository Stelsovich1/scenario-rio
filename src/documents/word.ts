import { strFromU8, unzipSync } from 'fflate'
import { fromHtml } from './formats'

import { palette } from './palette'
const child = (el: Element | undefined, name: string) =>
  el && Array.from(el.children).find((c) => c.localName === name)
const get = (el: Element | undefined, key = 'val') => el?.getAttribute('w:' + key) ?? undefined
const val = (el: Element | undefined, key: string) => get(child(el, key))
const nodes = (doc: Document | Element, name: string) =>
  Array.from(doc.getElementsByTagNameNS('*', name))
const on = (el: Element) => !['off', '0', 'false', 'none'].includes(get(el) ?? '')
const hex = (color?: string) => (color && /^[a-f0-9]{6}$/i.test(color) ? '#' + color : undefined)
function dataURL(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}
export async function readWord(file: File, warnings: string[], assets: Map<string, Blob>) {
  const bytes = await file.arrayBuffer()
  let size = 0,
    count = 0
  const files = unzipSync(new Uint8Array(bytes), {
    filter: (entry) => {
      size += entry.originalSize
      if (++count > 5000 || size > 128 * 1024 * 1024 || entry.originalSize > 48 * 1024 * 1024)
        throw Error('Слишком большой распакованный DOCX')
      return /^word\/(document.xml|styles.xml|numbering.xml|_rels\/document.xml.rels|media\/[^/]+)$/.test(
        entry.name,
      )
    },
  })
  function xml(name: string) {
    const body = files['word/' + name]
    const doc = new DOMParser().parseFromString(body ? strFromU8(body) : '<empty/>', 'application/xml')
    if (doc.querySelector('parsererror')) throw Error('Не удалось прочитать XML документа')
    return doc
  }
  const main = xml('document.xml'),
    styleDoc = xml('styles.xml'),
    numbering = xml('numbering.xml')
  const body = nodes(main, 'body')[0]
  if (!body) throw Error('В DOCX не найден текст документа')
  const styles = new Map(nodes(styleDoc, 'style').map((s) => [get(s, 'styleId'), s]))
  const defaults = nodes(styleDoc, 'rPrDefault')[0]
  function chain(id?: string) {
    const out: Element[] = []
    const seen = new Set<string>()
    while (id && !seen.has(id)) {
      seen.add(id)
      const style = styles.get(id)
      if (!style) break
      out.unshift(style)
      id = val(style, 'basedOn')
    }
    return out
  }
  const rels = new Map(
    nodes(xml('_rels/document.xml.rels'), 'Relationship')
      .filter((el) => el.getAttribute('TargetMode') !== 'External')
      .map((el) => [el.getAttribute('Id'), el.getAttribute('Target')]),
  )
  const output = document.createElement('div')
  const warn = (message: string) => {
    if (!warnings.includes(message)) warnings.push(message)
  }
  if (
    nodes(main, 'tbl').length ||
    nodes(main, 'object').length ||
    nodes(main, 'txbxContent').length ||
    nodes(main, 'pict').length
  )
    warn('Сложные объекты и таблицы преобразованы в простой текст. Оригинал сохранён.')
  const listStack: { id: string; list: HTMLElement }[] = []
  if (
    [
      'vertAlign',
      'smallCaps',
      'caps',
      'vanish',
      'em',
      'outline',
      'shadow',
      'dstrike',
      'position',
      'w',
      'bdr',
      'instrText',
      'sym',
      'footnoteReference',
      'endnoteReference',
      'altChunk',
    ].some((k) => nodes(main, k).length || nodes(styleDoc, k).length)
  )
    warn(
      'Некоторые начертания, индексы или специальные элементы могут отличаться. Исходный DOCX доступен в проекте.',
    )
  const paragraphs = nodes(body, 'p')
  for (const paragraph of paragraphs) {
    const props = child(paragraph, 'pPr')
    const id = val(props, 'pStyle') || 'Normal'
    const base = chain(id)
    const settings = [...base.map((s) => child(s, 'pPr')), props].filter((el): el is Element => !!el)
    const last = (name: string) =>
      settings
        .map((s) => child(s, name))
        .filter(Boolean)
        .at(-1)
    const heading = (id + ' ' + (val(base.at(-1), 'name') ?? '')).match(
      /(?:heading|заголовок)\s*([1-6])/i,
    )
    const level = Number(get(last('outlineLvl'))) + 1
    const title = heading?.[1] ?? (level >= 1 && level <= 6 ? level : undefined)
    const p = document.createElement(title ? 'h' + title : 'p')
    const ind = last('ind')
    const left = get(ind, 'left') ?? get(ind, 'start')
    if (left) p.style.marginLeft = Number(left) / 20 + 'pt'
    const first = get(ind, 'firstLine')
    if (first) p.style.textIndent = Number(first) / 20 + 'pt'
    else if (get(ind, 'hanging')) p.style.textIndent = -Number(get(ind, 'hanging')) / 20 + 'pt'
    const align = get(last('jc'))
    if (align) p.style.textAlign = align === 'both' ? 'justify' : align
    const num = last('numPr'),
      listId = val(num, 'numId')
    if (listId && listId !== '0') {
      const depth = Math.min(8, Number(val(num, 'ilvl')) || 0, listStack.length)
      const abs = val(
        nodes(numbering, 'num').find((n) => get(n, 'numId') === listId),
        'abstractNumId',
      )
      const record = nodes(numbering, 'abstractNum').find((n) => get(n, 'abstractNumId') === abs)
      const fmt =
        record &&
        val(
          nodes(record, 'lvl').find((n) => Number(get(n, 'ilvl')) === depth),
          'numFmt',
        )
      if (listStack.length > depth + 1) listStack.length = depth + 1
      if (listStack[depth]?.id !== listId) {
        const list = document.createElement(fmt === 'bullet' ? 'ul' : 'ol')
        const parent = depth ? listStack[depth - 1].list.lastElementChild : output
        ;(parent ?? output).append(list)
        listStack[depth] = { id: listId, list }
      }
      const li = document.createElement('li')
      li.append(p)
      listStack[depth].list.append(li)
    } else {
      listStack.length = 0
      output.append(p)
    }
    for (const run of nodes(paragraph, 'r')) {
      if (
        run.closest('del') ||
        (run.parentElement?.closest('p') && run.parentElement.closest('p') !== paragraph)
      )
        continue
      const r = child(run, 'rPr')
      const span = document.createElement('span')
      const css = span.style
      let under = false,
        strike = false
      for (const properties of [
        child(defaults, 'rPr'),
        ...base.map((s) => child(s, 'rPr')),
        ...chain(val(r, 'rStyle')).map((s) => child(s, 'rPr')),
        r,
      ]) {
        if (!properties) continue
        const font = child(properties, 'rFonts')
        const family = get(font, 'ascii') || get(font, 'hAnsi') || get(font, 'cs')
        if (family) css.fontFamily = family
        const size = Number(val(properties, 'sz'))
        if (size > 0 && size <= 600) css.fontSize = size / 2 + 'pt'
        const bold = child(properties, 'b'),
          italic = child(properties, 'i'),
          u = child(properties, 'u'),
          cross = child(properties, 'strike')
        if (bold) css.fontWeight = on(bold) ? 'bold' : 'normal'
        if (italic) css.fontStyle = on(italic) ? 'italic' : 'normal'
        if (u) under = on(u)
        if (cross) strike = on(cross)
        const color = hex(val(properties, 'color'))
        if (color) css.color = color
        const bg = val(properties, 'highlight')
        const fill = hex(get(child(properties, 'shd'), 'fill'))
        if (fill) css.backgroundColor = fill
        if (bg) css.backgroundColor = hex(palette[bg]) ?? ''
      }
      css.textDecoration = [under ? 'underline' : '', strike ? 'line-through' : ''].join(' ').trim()
      for (const part of run.children) {
        if (part.localName === 't') span.append(part.textContent ?? '')
        if (part.localName === 'tab') span.append('\t')
        if (part.localName === 'br' || part.localName === 'cr') span.append(document.createElement('br'))
        if (part.localName === 'drawing') {
          const image = nodes(part, 'blip')[0]
          const path = rels.get(image?.getAttribute('r:embed'))
          const data = path && files['word/' + path]
          if (!path || !data || !/^media\/[\w.-]+\.(png|jpe?g|gif)$/i.test(path)) {
            warn('Некоторые изображения не поддерживаются')
            continue
          }
          const mime = 'image/' + path.split('.').pop()!.toLowerCase().replace(/^jpg$/, 'jpeg')
          const blob = new Blob([new Uint8Array(data)], { type: mime })
          assets.set(path.slice(6), blob)
          const img = document.createElement('img')
          const extent = nodes(part, 'extent')[0]
          const width = Number(extent?.getAttribute('cx')) / 9525,
            height = Number(extent?.getAttribute('cy')) / 9525
          if (width > 0 && height > 0) {
            img.width = Math.round(width)
            img.height = Math.round(height)
          }
          img.src = await dataURL(blob)
          span.append(img)
        }
      }
      if (span.hasChildNodes()) p.append(span)
    }
  }
  if (
    !paragraphs.length ||
    (!output.textContent?.trim() && !output.querySelector('img') && nodes(body, 'altChunk').length)
  ) {
    const { default: mammoth } = await import('mammoth/mammoth.browser.js')
    const html = await mammoth.convertToHtml({ arrayBuffer: bytes })
    warn('Использован запасной импорт. Часть оформления может отличаться.')
    return fromHtml(html.value)
  }
  return fromHtml(output.innerHTML)
}
