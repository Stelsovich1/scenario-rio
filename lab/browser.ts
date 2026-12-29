import { Editor, Node as Extension } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { closeHistory } from '@tiptap/pm/history'
import { Document, Paragraph, TextRun, Packer, HighlightColor } from 'docx'
import { unzipSync, strFromU8 } from 'fflate'
import mammoth from 'mammoth/mammoth.browser.js'
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = worker
const get = async (name: string) => (await fetch('./' + name)).arrayBuffer()
function check(value: unknown, label: string): asserts value {
  if (!value) throw Error(label)
}
async function word() {
  const bytes = await get('sample.docx')
  const html = (await mammoth.convertToHtml({ arrayBuffer: bytes.slice(0) })).value
  const xml = strFromU8(unzipSync(new Uint8Array(bytes))['word/document.xml'])
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const attr = (e: Element, tag: string, name = 'val') =>
    e.getElementsByTagName('w:' + tag)[0]?.getAttribute('w:' + name) ?? undefined
  const enabled = (e: Element, tag: string) =>
    e.getElementsByTagName('w:' + tag).length > 0 && !['false', '0', 'off'].includes(attr(e, tag) ?? '')
  const highlights = Object.values(HighlightColor)
  const paras = Array.from(doc.getElementsByTagName('w:p')).map(
    (p) =>
      new Paragraph({
        indent: attr(p, 'ind', 'left')
          ? { left: Number(attr(p, 'ind', 'left')), firstLine: Number(attr(p, 'ind', 'firstLine')) }
          : undefined,
        children: Array.from(p.getElementsByTagName('w:r')).map(
          (r) =>
            new TextRun({
              text: r.getElementsByTagName('w:t')[0]?.textContent || '',
              font: attr(r, 'rFonts', 'ascii'),
              size: Number(attr(r, 'sz')) || undefined,
              color: attr(r, 'color'),
              highlight: highlights.find((color) => color === attr(r, 'highlight')),
              bold: enabled(r, 'b'),
              italics: enabled(r, 'i'),
            }),
        ),
      }),
  )
  const blob = await Packer.toBlob(new Document({ sections: [{ children: paras }] }))
  check(html.includes('Начало') && html.includes('Следующая строка'), 'DOCX text')
  const roundtrip = new Uint8Array(await blob.arrayBuffer())
  const copy = new DOMParser().parseFromString(
    strFromU8(unzipSync(roundtrip)['word/document.xml']),
    'application/xml',
  )
  const values = (doc: XMLDocument) =>
    Array.from(doc.getElementsByTagName('w:r')).map((run) => attr(run, 'highlight'))
  check(JSON.stringify(values(doc)) === JSON.stringify(values(copy)), 'DOCX highlight')
  return { html, roundtrip: Array.from(new Uint8Array(await blob.arrayBuffer())) }
}
function editor() {
  const cue = Extension.create({
    name: 'cue',
    group: 'inline',
    inline: true,
    atom: true,
    addAttributes: () => ({ id: { default: '' } }),
    renderHTML: ({ node }) => ['button', { 'data-id': node.attrs.id }, node.attrs.id],
  })
  const block = Extension.create({
    name: 'cueRow',
    group: 'block',
    content: 'cue+',
    renderHTML: () => ['div', 0],
  })
  const host = document.querySelector<HTMLElement>('#editor')!
  host.replaceChildren()
  host.style.zoom = '1'
  const ed = new Editor({
    element: host,
    extensions: [StarterKit.configure({ trailingNode: false }), cue, block],
    content: '<p>Раз два</p><p>Три</p>',
  })
  const tag = (id: string) => ({ type: 'cue', attrs: { id } })
  ed.commands.insertContentAt(5, tag('A'))
  ed.commands.insertContentAt(ed.state.doc.firstChild!.nodeSize, {
    type: 'cueRow',
    content: [tag('B'), tag('C')],
  })
  const before = ed.getJSON()
  const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  const intro = {
    type: 'paragraph',
    content: [{ type: 'text', text: 'Раз ' }, tag('A'), { type: 'text', text: 'два' }],
  }
  const tags = { type: 'cueRow', content: [tag('B'), tag('C')] }
  const end = paragraph('Три')
  const same = (content: unknown[]) => ed.state.doc.eq(ed.schema.nodeFromJSON({ type: 'doc', content }))
  check(same([intro, tags, end]), 'placement')
  const pos = ed.state.doc.firstChild!.nodeSize
  const row = ed.state.doc.child(1)
  const tr = closeHistory(ed.state.tr).delete(pos, pos + row.nodeSize)
  ed.view.dispatch(tr.insert(tr.doc.content.size, row).setMeta('addToHistory', true))
  check(same([intro, end, tags]), 'move ' + ed.state.doc.toString())
  ed.commands.undo()
  const undone = JSON.stringify(ed.getJSON()) === JSON.stringify(before)
  ed.commands.redo()
  ed.commands.selectAll()
  check(
    ed.state.selection.from === 0 &&
      ed.state.selection.to === ed.state.doc.content.size &&
      host.querySelectorAll('button').length === 3,
    'selection',
  )
  const initialWidth = host.querySelector('button')!.getBoundingClientRect().width
  host.style.zoom = '1.5'
  const width = host.querySelector('button')!.getBoundingClientRect().width
  check(width > initialWidth * 1.4 && undone && same([intro, end, tags]), 'undo/redo')
  ed.destroy()
  return { width, initialWidth, undone }
}
async function pdf() {
  window.document.querySelector('#pdf')!.replaceChildren()
  const task = getDocument({ data: await get('long.pdf'), useSystemFonts: true })
  const document = await task.promise
  const positions = []
  for (const i of [1, 2]) {
    const page = await document.getPage(i)
    for (const scale of [0.75, 1, 1.5]) {
      const viewport = page.getViewport({ scale })
      for (const y of [80, 7200, 14320]) {
        const canvas = window.document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = 100
        const context = canvas.getContext('2d', { willReadFrequently: true })!
        const top = Math.round(y * scale) - 50
        await page.render({ canvas, viewport, transform: [1, 0, 0, 1, 0, -top] }).promise
        const [red, green, blue] = context.getImageData(
          Math.round((40 / 390) * viewport.width),
          Math.round((y / 14400) * viewport.height) - top,
          1,
          1,
        ).data
        check(
          Math.abs(red - (i === 1 ? 204 : 51)) < 5 &&
            green < 80 &&
            Math.abs(blue - (y === 80 ? 51 : y === 7200 ? 128 : 204)) < 5,
          'pdf tile ' + [i, scale, y, red, green, blue],
        )
        if (scale === 1) {
          const img = window.document.createElement('img')
          img.src = canvas.toDataURL()
          img.alt = 'PDF ' + i + ' / ' + y
          window.document.querySelector('#pdf')!.append(img)
        }
        positions.push([i, scale, y])
        canvas.width = canvas.height = 0
        check(canvas.width === 0 && canvas.height === 0, 'tile not released')
      }
    }
    check(page.cleanup(), 'page not released')
  }
  await task.destroy()
  check(task.destroyed, 'pdf task not released')
  return positions
}
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
async function audio() {
  const ctx = new AudioContext({ latencyHint: 'interactive' })
  await ctx.resume()
  const output = ctx.createAnalyser()
  output.fftSize = 256
  output.connect(ctx.destination)
  const points = new Float32Array(output.fftSize)
  function peak() {
    output.getFloatTimeDomainData(points)
    return Math.max(...points)
  }
  const waitSilence = async () => {
    const stop = performance.now()
    await delay(20)
    while (peak() >= 0.0001 && performance.now() - stop < 500) await delay(5)
    check(peak() < 0.0001, 'source did not stop')
  }
  const waitSignal = async (t: number) => {
    while (peak() < 0.003) {
      if (performance.now() - t > 3000) throw Error('silent output')
      await delay(1)
    }
    return performance.now() - t
  }
  const start = performance.now()
  const sample = await ctx.decodeAudioData(await get('short.wav'))
  const play = () => {
    const source = ctx.createBufferSource()
    source.buffer = sample
    source.connect(output)
    source.start()
    return source
  }
  const cold = play(),
    coldMs = await waitSignal(start)
  cold.stop()
  await waitSilence()
  const warm = performance.now(),
    sound = play(),
    warmMs = await waitSignal(warm)
  sound.stop()
  await waitSilence()
  const file = new Audio()
  const media = ctx.createMediaElementSource(file)
  media.connect(output)
  const begin = performance.now()
  file.src = URL.createObjectURL(new Blob([await get('long.wav')], { type: 'audio/wav' }))
  const [streamMs] = await Promise.all([waitSignal(begin), file.play()])
  file.pause()
  file.currentTime = 0
  await waitSilence()
  const restart = performance.now()
  const [replayMs] = await Promise.all([waitSignal(restart), file.play()])
  file.pause()
  file.currentTime = 0
  await waitSilence()
  const monitorURL = URL.createObjectURL(
    new Blob(
      [
        `
    class Peak extends AudioWorkletProcessor{
      constructor(){
        super()
        this.max=0
        this.port.onmessage=()=>this.port.postMessage(this.max)
      }
      process(inputs){
        for(const channel of inputs[0])for(const sample of channel)this.max=Math.max(this.max,Math.abs(sample))
        return true
      }
    }
    registerProcessor('peak',Peak)
  `,
      ],
      { type: 'text/javascript' },
    ),
  )
  await ctx.audioWorklet.addModule(monitorURL)
  URL.revokeObjectURL(monitorURL)
  const monitor = new AudioWorkletNode(ctx, 'peak')
  output.connect(monitor)
  monitor.connect(ctx.destination)
  file.load()
  let epoch = 0,
    late = 0
  async function request(ms: number) {
    const mine = ++epoch
    const pending = await ctx.decodeAudioData(await get('short.wav'))
    await delay(ms)
    if (mine === epoch) {
      const source = ctx.createBufferSource()
      source.buffer = pending
      source.connect(output)
      source.start()
      late++
    }
  }
  const first = request(80)
  const second = request(40)
  const streamPending = file.play().then(
    () => true,
    (error: DOMException) => {
      if (error.name !== 'AbortError') throw error
      return false
    },
  )
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') {
        ++epoch
        file.pause()
      }
    },
    { once: true },
  )
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  const [started] = await Promise.all([streamPending, first, second])
  await delay(50)
  const afterStop = await new Promise<number>((resolve) => {
    monitor.port.onmessage = (event) => resolve(event.data)
    monitor.port.postMessage('read')
  })
  check(
    !started && file.paused && late === 0 && afterStop < 0.0001,
    JSON.stringify({ started, paused: file.paused, late, afterStop }),
  )
  URL.revokeObjectURL(file.src)
  const baseLatency = ctx.baseLatency
  const outputLatency = ctx.outputLatency
  await ctx.close()
  return { coldMs, warmMs, streamMs, replayMs, baseLatency, outputLatency, afterStop, started }
}
async function folder() {
  const root = await navigator.storage.getDirectory()
  const dir = await root.getDirectoryHandle('lab', { create: true })
  const handle = await dir.getFileHandle('probe.txt', { create: true })
  const writable = await handle.createWritable()
  await writable.write('Сценарий')
  await writable.close()
  return (await handle.getFile()).text()
}
async function run() {
  const output = {
    audio: await audio(),
    editor: editor(),
    pdf: await pdf(),
    word: await word(),
    folder: await folder(),
    picker: 'showDirectoryPicker' in window,
  }
  Object.assign(window, { output })
}
const launch = document.querySelector('button')!
launch.onclick = async () => {
  launch.disabled = true
  Object.assign(window, { failure: undefined, output: undefined })
  try {
    await run()
  } catch (e) {
    Object.assign(window, { failure: String(e instanceof Error ? e.stack : e) })
  } finally {
    launch.disabled = false
  }
}
if ('serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js')
