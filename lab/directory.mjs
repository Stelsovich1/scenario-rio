import { chromium } from '@playwright/test'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, cp } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fixtures } from './fixtures.mjs'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'

await mkdir('.cache', { recursive: true })
const base = await mkdtemp(path.resolve('.cache/picker-'))
const src = path.join(base, 'input')
await fixtures(src)
const names = ['sample.docx', 'A/звук.wav', 'B/звук.wav']
await cp(path.join(src, 'short.wav'), path.join(src, names[1]))
await cp(path.join(src, 'long.wav'), path.join(src, names[2]))
const expected = await Promise.all(
  names.map(async (file) =>
    createHash('sha256')
      .update(await readFile(path.join(src, file)))
      .digest('hex'),
  ),
)
let originalsAvailable = true
const server = createServer(async (req, res) => {
  const file = decodeURIComponent(req.url.slice(1))
  if (names.includes(file)) {
    if (!originalsAvailable) return res.writeHead(404).end()
    return res.end(await readFile(path.join(src, file)))
  }
  res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Folder test</title>')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
console.log('Test directory', base)
async function phase(channel, dir, write) {
  originalsAvailable = write
  const native = process.platform === 'win32' && channel !== 'chromium'
  const browser = await chromium.launch({
    channel,
    headless: !native,
    args: ['--force-renderer-accessibility', '--mute-audio'],
  })
  try {
    const page = await browser.newPage()
    await page.goto('http://127.0.0.1:' + server.address().port)
    const session = await page.context().newCDPSession(page)
    await session.send('Page.enable')
    const choices = native ? [] : [null, dir]
    if (native) {
      const remote = await browser.newBrowserCDPSession()
      const { processInfo } = await remote.send('SystemInfo.getProcessInfo')
      const pid = processInfo.find((p) => p.type === 'browser').id
      const helper = spawn(
        'pwsh',
        ['-NoProfile', '-File', 'lab/picker.ps1', '-BrowserProcess', String(pid), '-Folder', dir],
        { windowsHide: true, stdio: 'inherit' },
      )
      helper.on('exit', (code) => {
        if (code) void browser.close()
      })
    } else await session.send('Page.setInterceptFileChooserDialog', { enabled: true, mode: 'handle' })
    session.on('Page.fileChooserOpened', async ({ requestId }) => {
      const choice = choices.shift()
      await session.send(
        'Page.handleFileChooser',
        choice ? { requestId, action: 'accept', paths: [choice] } : { requestId, action: 'cancel' },
      )
    })
    const cancel = await page.evaluate(() =>
      window.showDirectoryPicker().then(
        () => false,
        (e) => e.name,
      ),
    )
    assert.equal(cancel, 'AbortError')
    const result = await page.evaluate(
      async ({ names, write }) => {
        const directory = await window.showDirectoryPicker({ mode: write ? 'readwrite' : 'read' })
        const files = ['Сценарий.docx']
        for (const input of names.slice(1)) {
          const original = input.split('/').pop()
          let file = original,
            n = 2
          while (files.includes(file)) file = original.replace('.wav', ' (' + n++ + ').wav')
          files.push(file)
        }
        const music = await directory.getDirectoryHandle('Music', { create: write })
        const hashes = []
        for (const [i, name] of files.entries()) {
          const handle = await (i ? music : directory).getFileHandle(name, { create: write })
          if (write) {
            const stream = await handle.createWritable()
            await stream.write(await (await fetch('/' + names[i])).blob())
            await stream.close()
          }
          const file = await handle.getFile()
          const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
          hashes.push(Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join(''))
        }
        return hashes
      },
      { names, write },
    )
    assert.equal(choices.length, 0)
    assert.deepEqual(result, expected)
    for (const [i, file] of ['Сценарий.docx', 'Music/звук.wav', 'Music/звук (2).wav'].entries())
      assert.equal(
        createHash('sha256')
          .update(await readFile(path.join(dir, file)))
          .digest('hex'),
        expected[i],
      )
    console.log(channel, browser.version(), write ? 'write' : 'restart/read', 'cancel=' + cancel, result)
  } finally {
    await browser.close()
  }
}
try {
  const channels = process.argv.length > 2 ? process.argv.slice(2) : ['chromium']
  for (const channel of channels) {
    assert.ok(['chrome', 'msedge', 'chromium'].includes(channel))
    const out = path.join(base, channel, 'Проект'),
      copy = path.join(base, channel, 'Копия')
    await mkdir(out, { recursive: true })
    await phase(channel, out, true)
    await cp(out, copy, { recursive: true })
    await phase(channel, copy, false)
  }
} finally {
  server.close()
}
