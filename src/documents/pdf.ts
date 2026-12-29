import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
GlobalWorkerOptions.workerSrc = worker
export async function openPdf(file: Blob): Promise<PDFDocumentProxy> {
  if (!(await file.slice(0, 1024).text()).includes('%PDF-')) throw Error('Ожидался документ PDF')
  const base = new URL(import.meta.env.BASE_URL, document.baseURI)
  const task = getDocument({
    data: await file.arrayBuffer(),
    standardFontDataUrl: new URL('pdf/standard_fonts/', base).href,
    cMapUrl: new URL('pdf/cmaps/', base).href,
    cMapPacked: true,
    wasmUrl: new URL('pdf/wasm/', base).href,
    iccUrl: new URL('pdf/iccs/', base).href,
    maxImageSize: 32 * 1024 * 1024,
  })
  try {
    return await task.promise
  } catch {
    await task.destroy()
    throw Error('Не удалось прочитать PDF. Проверьте файл и защиту паролем.')
  }
}
