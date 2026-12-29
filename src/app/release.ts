// The browser can activate a waiting worker on its own after the last window
// closes. Keep the selected UI independent of the worker lifecycle.
export type Release = { selected: string; latest: string }
export async function releases(scope: string) {
  const metadata = await caches.open('scenario-releases-' + scope)
  const key = new URL('release', scope).href
  return {
    async read(): Promise<Release | undefined> {
      const response = await metadata.match(key)
      return response?.json()
    },
    async write(state: Release) {
      await metadata.put(key, Response.json(state))
    },
  }
}
