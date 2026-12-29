/// <reference lib="webworker" />
import { PrecacheController } from 'workbox-precaching/PrecacheController'
import { releases } from './app/release'
declare const self: ServiceWorkerGlobalScope

const scope = self.registration.scope
const files = self.__WB_MANIFEST
const index = files.find((entry) => typeof entry !== 'string' && entry.url === 'index.html')
if (!index || typeof index === 'string' || !index.revision) throw Error('Missing build identifier')
const prefix = 'scenario-precache-'
const latest = prefix + index.revision + '-' + scope
const precache = new PrecacheController({ cacheName: latest })
precache.addToCacheList(files)
self.addEventListener('install', (event) => {
  event.waitUntil(precache.install(event))
})
self.addEventListener('message', (event) => {
  if (event.data?.type === 'GET_RELEASE') event.source?.postMessage({ type: 'RELEASE', key: latest })
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting())
})
self.addEventListener('activate', (event) => {
  event.waitUntil(precache.activate(event))
  event.waitUntil(
    (async () => {
      const state = await releases(scope)
      const old = await state.read()
      const selected = old && (await caches.has(old.selected)) ? old.selected : latest
      await state.write({ latest, selected })
      await self.clients.claim()
      for (const name of await caches.keys()) {
        if (
          name.startsWith(prefix) &&
          name.endsWith('-' + scope) &&
          name !== selected &&
          name !== latest
        )
          await caches.delete(name)
      }
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET' || !req.url.startsWith(scope)) return
  event.respondWith(
    (async () => {
      const state = await (await releases(scope)).read()
      const key = req.mode === 'navigate' ? new URL('index.html', scope).href : req.url
      const hit = await caches.match(key, { cacheName: state?.selected ?? latest, ignoreSearch: true })
      return hit ?? fetch(req)
    })(),
  )
})
