import { Zip, ZipPassThrough } from 'fflate'
import type { Project } from '../project/model'
import { projectFiles } from './folder'
import { json, manifestPath } from './io'

// Keep audio uncompressed and read one chunk at a time.
export async function downloadCopy(project: Project) {
  const { manifest, files } = await projectFiles(project)
  files.set(manifestPath, json(manifest))
  const parts: Blob[] = []
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    parts.push(new Blob([new Uint8Array(chunk)]))
  })
  for (const [path, blob] of files) {
    const entry = new ZipPassThrough(project.name + '/' + path)
    zip.add(entry)
    const reader = blob.stream().getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      entry.push(value)
    }
    entry.push(new Uint8Array(), true)
  }
  zip.end()
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(parts, { type: 'application/zip' }))
  link.download = project.name + '.zip'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
