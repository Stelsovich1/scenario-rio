import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import type { Editor } from '@tiptap/core'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import { openPdf } from '../documents/pdf'
import type { Pin } from '../project/model'
import { useSession, notify, sourceId } from '../project/session'
import { CueButton } from './CueButton'
import s from './music.module.css'

const TILE = 768
function Tile({
  page,
  top,
  left,
  height,
  width,
  zoom,
}: {
  page: PDFPageProxy
  top: number
  left: number
  height: number
  width: number
  zoom: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    let task: RenderTask | undefined
    const release = () => {
      task?.cancel()
      task = undefined
      canvas.width = canvas.height = 0
    }
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) {
          release()
          return
        }
        if (task) return
        const ratio = Math.min(3, (devicePixelRatio * zoom) / 100)
        canvas.width = Math.ceil(width * ratio)
        canvas.height = Math.ceil(height * ratio)
        task = page.render({
          canvas,
          viewport: page.getViewport({ scale: (4 / 3) * ratio }),
          transform: [1, 0, 0, 1, -left * ratio, -top * ratio],
        })
        task.promise.catch((error) => {
          if (error.name !== 'RenderingCancelledException')
            notify('Не удалось отрисовать страницу ' + page.pageNumber)
        })
      },
      { root: canvas.closest('article'), rootMargin: '600px' },
    )
    watch.observe(canvas)
    return () => {
      watch.disconnect()
      release()
    }
  }, [page, zoom, width, height, top, left])
  return <canvas ref={ref} style={{ position: 'absolute', top, left, width, height }} />
}
function Page({
  editor,
  page,
  pins,
  zoom,
}: {
  editor: Editor
  page: PDFPageProxy
  pins: Pin[]
  zoom: number
}) {
  const { width, height } = page.getViewport({ scale: 4 / 3 })
  const tiles = []
  for (let top = 0; top < height; top += TILE)
    for (let left = 0; left < width; left += TILE)
      tiles.push(
        <Tile
          key={top + '-' + left}
          page={page}
          top={top}
          left={left}
          width={Math.min(TILE, width - left)}
          height={Math.min(TILE, height - top)}
          zoom={zoom}
        />,
      )
  return (
    <section
      aria-label={'Страница ' + page.pageNumber}
      data-page={page.pageNumber - 1}
      className={s.page}
      style={{ width, height }}
    >
      {tiles}
      {pins.map((pin) => (
        <div
          key={pin.id}
          className={s.pin}
          style={{
            left: pin.x * 100 + '%',
            top: pin.y * 100 + '%',
            transform: 'translate(' + -pin.x * 100 + '%,' + -pin.y * 100 + '%)',
          }}
        >
          <CueButton editor={editor} cue={pin} />
        </div>
      ))}
    </section>
  )
}
export default function PdfView({ editor, file, pins }: { editor: Editor; file: Blob; pins: Pin[] }) {
  const [pages, setPages] = useState<PDFPageProxy[]>([])
  const [error, setError] = useState('')
  const zoom = useSession((t) => t.zoom)
  const previous = useRef(zoom)
  const book = useRef<HTMLDivElement>(null)
  const identity = sourceId(file)
  useLayoutEffect(() => {
    const area = book.current?.closest('article')
    if (area && previous.current !== zoom) {
      const ratio = zoom / previous.current
      area.scrollTop = (area.scrollTop + area.clientHeight / 2) * ratio - area.clientHeight / 2
      area.scrollLeft = (area.scrollLeft + area.clientWidth / 2) * ratio - area.clientWidth / 2
    }
    previous.current = zoom
  }, [zoom])
  useEffect(() => {
    let pdf: PDFDocumentProxy | undefined,
      closed = false
    setPages([])
    setError('')
    async function start() {
      pdf = await openPdf(file)
      if (closed) {
        await pdf.destroy()
        return
      }
      const list: PDFPageProxy[] = []
      for (let i = 1; i <= pdf.numPages && !closed; i++) {
        const page = await pdf.getPage(i)
        list.push(page)
        if (!closed && (i === 1 || i % 32 === 0 || i === pdf.numPages)) setPages(list.slice())
      }
    }
    start().catch((error) => {
      if (!closed) setError(error.message)
    })
    return () => {
      closed = true
      void pdf?.destroy()
    }
  }, [identity])
  return (
    <div ref={book} className={s.pdf} style={{ overflowAnchor: 'none' }}>
      {error ||
        (!pages.length
          ? 'Открываем PDF…'
          : pages.map((p) => (
              <Page
                key={p.pageNumber}
                page={p}
                pins={pins.filter((pin) => pin.page === p.pageNumber - 1)}
                editor={editor}
                zoom={zoom}
              />
            )))}
    </div>
  )
}
