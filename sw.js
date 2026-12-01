/* DebugInSSH offline shell.
 *
 * Cache names are stamped at build time, so a new deployment never reuses the
 * previous build's HTML with assets that no longer exist (issue #43). The
 * navigation request is network-first and falls back to the cached shell, and
 * one previous cache generation is kept so a tab that is still open during an
 * update can finish loading its old chunks.
 */
const PREFIX = 'debuginssh-'
const VERSION = `${PREFIX}mx4r5hf7-jmhgwz`
const CORE = ['./', './index.html', './manifest.webmanifest']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then(async (keys) => {
        const ours = keys.filter((key) => key.startsWith(PREFIX)).sort().reverse()
        // Keep this build and the immediately previous one; drop older ones.
        await Promise.all(ours.slice(2).map((key) => caches.delete(key)))
      })
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  // The local companion's health and SSH endpoints must never be cached.
  if (url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(VERSION).then((cache) => cache.put('./index.html', copy)).catch(() => undefined)
            return response
          }
          // A static host answers unknown paths (including old PWA start URLs)
          // with its own 404 page; the app's shell is the useful answer.
          if (response.status === 404) {
            const cached = await caches.match('./index.html')
            if (cached) return cached
          }
          return response
        })
        .catch(async () => {
          const cached = (await caches.match(request)) || (await caches.match('./index.html'))
          return cached || Response.error()
        }),
    )
    return
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(VERSION).then((cache) => cache.put(request, copy)).catch(() => undefined)
          }
          return response
        })
        .catch(() => cached || Response.error())
      // Stale-while-revalidate: an offline or slow asset still loads at once.
      return cached || network
    }),
  )
})
