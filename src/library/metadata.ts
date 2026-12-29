import type { Track } from '../project/model'
type Metadata = Track['metadata']
const queue = new Map<string, (value: Metadata) => void>()
let worker: Worker | undefined
function terminate() {
  worker?.terminate()
  worker = undefined
  for (const resolve of queue.values()) resolve({})
  queue.clear()
}
export function metadata(file: File) {
  return new Promise<Metadata>((resolve) => {
    try {
      if (!worker) {
        worker = new Worker(new URL('./metadata.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }) => {
          queue.get(data.id)?.(data.metadata)
          queue.delete(data.id)
        }
        worker.onerror = terminate
      }
      const id = crypto.randomUUID()
      const timeout = setTimeout(terminate, 10000)
      queue.set(id, (value) => {
        clearTimeout(timeout)
        resolve(value)
      })
      worker.postMessage({ id, file })
    } catch {
      terminate()
      resolve({})
    }
  })
}
