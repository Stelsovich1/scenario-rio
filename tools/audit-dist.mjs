import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
const list = (await readdir('dist', { recursive: true, withFileTypes: true })).filter((f) => f.isFile())
const files = list.map((f) => (f.parentPath + '/' + f.name).replaceAll('\\', '/').replace(/^dist\//, ''))
const expected = JSON.parse(await readFile('dist/offline.json', 'utf8'))
const sw = await readFile('dist/sw.js', 'utf8')
for (const name of [...expected, 'offline.json']) {
  assert.ok(files.includes(name), name + ' missing')
  assert.ok(sw.includes(name), name + ' was not precached')
}
for (const name of files) {
  assert.match(
    name,
    /^(assets\/[\w.-]+\.(?:js|css|mjs|woff2)|pdf\/(?:standard_fonts|wasm|cmaps|iccs)\/[\w.-]+|scroll(?:-192|-512)?\.(?:png|svg)|index\.html|manifest\.webmanifest|offline\.json|sw\.js|workbox-[\w.-]+\.js)$/,
  )
  if (/\.(html|m?js|json|webmanifest)$/.test(name)) {
    const body = await readFile('dist/' + name, 'utf8')
    assert.doesNotMatch(body, /Чистовик|Фон 2037|k12-storage|\.scenario\/backups\/[a-f0-9]{64}/i)
  }
}
console.log(
  files.length,
  'release files,',
  new Set(expected).size,
  'offline resources plus index of assets, no private samples',
)
