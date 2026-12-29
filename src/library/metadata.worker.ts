import { parseBlob, selectCover } from 'music-metadata'
import type { Track } from '../project/model'

self.onmessage = async ({ data }: { data: { id: string; file: File } }) => {
  const { id, file } = data
  let metadata: Track['metadata'] = {}
  try {
    const { common, format } = await parseBlob(file.slice(), { duration: false, skipCovers: false })
    const cover = selectCover(common.picture)
    metadata = {
      title: common.title,
      artist: common.artist,
      album: common.album,
      format: format.codec || format.container,
      bitrate: format.bitrate,
      channels: format.numberOfChannels,
      sampleRate: format.sampleRate,
    }
    if (
      cover &&
      cover.data.byteLength <= 2 * 1024 * 1024 &&
      /^image\/(jpeg|png|webp)$/i.test(cover.format)
    ) {
      const reader = new FileReader()
      metadata.cover = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(new Blob([new Uint8Array(cover.data)], { type: cover.format }))
      })
    }
  } catch {
    // Browser decoding is authoritative. A readable stream can have invalid tag frames.
  }
  for (const [key, value] of Object.entries(metadata)) {
    if (typeof value !== 'string' && !Number.isFinite(value))
      delete metadata[key as keyof typeof metadata]
  }
  self.postMessage({ id, metadata })
}
