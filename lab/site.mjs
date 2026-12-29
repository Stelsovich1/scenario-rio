import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
export async function serve(directory = 'dist', prefix = '/scenario-music-tags/') {
  const paths = new Set(
    (await readdir(directory, { recursive: true })).map((n) => n.replaceAll('\\', '/')),
  )
  const types = {
    js: 'text/javascript',
    mjs: 'text/javascript',
    html: 'text/html;charset=utf-8',
    css: 'text/css',
    png: 'image/png',
    svg: 'image/svg+xml',
    woff2: 'font/woff2',
    json: 'application/json',
    webmanifest: 'application/manifest+json',
    wasm: 'application/wasm',
  }
  let revision = 0
  const requests = []
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost').pathname
    const relative = decodeURIComponent(url.slice(prefix.length)) || 'index.html'
    if (!url.startsWith(prefix) || !paths.has(relative)) return res.writeHead(404).end()
    requests.push(relative)
    const data = await readFile(path.join(directory, relative))
    res.writeHead(200, {
      'Content-Type': types[relative.split('.').pop()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    })
    if (revision && relative === 'sw.js') {
      const version = String(revision).padStart(32, '0')
      res.end(
        data
          .toString()
          .replace(
            /"revision":"[a-f\d]+","url":"index\.html"/,
            '"revision":"' + version + '","url":"index.html"',
          ),
      )
      return
    }
    if (revision && relative === 'index.html') {
      res.end(data.toString().replace('<title>', '<title>Версия ' + revision + ' '))
      return
    }
    res.end(data)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + server.address().port + prefix
  return {
    url,
    requests,
    update: () => revision++,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve)
        server.closeAllConnections()
      }),
  }
}
