import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const id = process.argv[2]
if (!/^s[0-7]-[a-z0-9-]+$/.test(id ?? '')) throw Error('Specify stage and revision, e.g. s0-a')
const root = join('.cache', 'reviews', id)
const include =
  /^(docs|prototype|src|public|lab|tools|tests|e2e|\.github|index\.html|package(-lock)?\.json|README\.md|.*config\..+|tsconfig.*\.json|\.prettier.*|\.gitignore)$/
const rows = []
async function copy(source) {
  for (const entry of await readdir(source || '.', { withFileTypes: true })) {
    if ((!source && !include.test(entry.name)) || entry.isSymbolicLink()) continue
    const file = join(source, entry.name)
    if (entry.isDirectory()) await copy(file)
    else {
      const buffer = await readFile(file)
      await mkdir(dirname(join(root, file)), { recursive: true })
      await writeFile(join(root, file), buffer, { flag: 'wx' })
      rows.push(createHash('sha256').update(buffer).digest('hex') + '  ' + file.replaceAll('\\', '/'))
    }
  }
}
await copy('')
const manifest = rows.sort().join('\n') + '\n'
await writeFile(join(root, 'SHA256SUMS'), manifest, { flag: 'wx' })
console.log(root, rows.length, createHash('sha256').update(manifest).digest('hex'))
