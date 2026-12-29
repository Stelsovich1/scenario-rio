import { build } from 'vite'
import { chromium } from '@playwright/test'
import { mkdtemp, mkdir, writeFile, readFile, readdir, cp } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fixtures } from './fixtures.mjs'

await mkdir('.cache', { recursive: true })
const root = await mkdtemp(path.resolve('.cache/lab-'))
console.log('Test directory', root)
const site = path.join(root, 'web')
await build({
  configFile: false,
  root: 'lab',
  base: './',
  logLevel: 'error',
  build: { outDir: site, target: 'es2022' },
})
await fixtures(site)
const resources = (await readdir(site, { recursive: true }))
  .map((n) => n.replaceAll('\\', '/'))
  .filter((n) => n.includes('.'))
const types = {
  html: 'text/html',
  js: 'text/javascript',
  mjs: 'text/javascript',
  wav: 'audio/wav',
  pdf: 'application/pdf',
}
await writeFile(
  path.join(site, 'sw.js'),
  `
self.addEventListener('install',e=>e.waitUntil(caches.open('v1').then(c=>c.addAll(${JSON.stringify(resources)}))))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request))))
`,
)
resources.push('sw.js')
const server = createServer(async (req, res) => {
  const file = req.url.slice(1)
  if (!resources.includes(file)) return res.writeHead(404).end()
  res.setHeader('Content-Type', types[file.split('.').pop()] || 'application/octet-stream')
  res.end(await readFile(path.join(site, file)))
})
async function run(channel) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html'
  const profile = path.join(root, channel)
  const open = () =>
    chromium.launchPersistentContext(profile, {
      channel,
      headless: true,
      args: ['--mute-audio', '--no-first-run', '--no-default-browser-check'],
    })
  let context = await open()
  try {
    const page = await context.newPage()
    page.on('pageerror', console.error)
    await page.goto(url)
    console.log(channel, 'opened')
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.click('#play')
    console.log(channel, 'worker ready')
    await page.waitForFunction(() => window.output || window.failure)
    const result = await page.evaluate(() => window.output || window.failure)
    if (typeof result === 'string') throw Error(result)
    assert.equal(result.picker, true)
    await page.locator('#pdf').screenshot({ path: path.join(root, channel + '-tiles.png') })
    const { roundtrip, ...word } = result.word
    await writeFile(path.join(site, 'roundtrip.docx'), Buffer.from(roundtrip))
    result.word = word
    result.version = await page.evaluate(() => navigator.userAgent)
    await context.close()
    await new Promise((resolve) => server.close(resolve))
    console.log(channel, 'cold restart')
    context = await open()
    await context.setOffline(true)
    const offline = await context.newPage()
    offline.on('pageerror', console.error)
    const response = await offline.goto(url)
    assert.ok(response.fromServiceWorker())
    const persisted = await offline.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('lab')
      return (await (await dir.getFileHandle('probe.txt')).getFile()).text()
    })
    assert.equal(persisted, 'Сценарий')
    await offline.click('#play')
    await offline.waitForFunction(() => window.output || window.failure)
    const verified = await offline.evaluate(
      () =>
        window.failure || {
          pdf: window.output.pdf.length,
          word: window.output.word.html,
          audio: window.output.audio,
        },
    )
    if (typeof verified === 'string') throw Error(verified)
    assert.equal(verified.pdf, 18)
    result.offline = verified
    console.log(channel, JSON.stringify(result))
    await writeFile(path.join(root, channel + '.json'), JSON.stringify(result, null, 2))
  } finally {
    await context.close()
  }
}
try {
  for (const c of process.argv.length > 2 ? process.argv.slice(2) : ['chrome', 'msedge']) await run(c)
} finally {
  server.close()
}

const folder = path.join(root, 'original')
const copy = path.join(root, 'portable')
const files = ['Music/звук.wav', 'Music/звук (2).wav', 'Сценарий.docx']
await mkdir(path.join(folder, 'Music'), { recursive: true })
for (const [i, file] of files.entries()) {
  await cp(path.join(site, ['short.wav', 'long.wav', 'sample.docx'][i]), path.join(folder, file))
}
await writeFile(path.join(folder, 'project.json'), JSON.stringify(files))
await cp(folder, copy, { recursive: true })
const refs = JSON.parse(await readFile(path.join(copy, 'project.json'), 'utf8'))
for (const file of refs)
  assert.deepEqual(await readFile(path.join(copy, file)), await readFile(path.join(folder, file)))
console.log('OS copy and readback OK')
