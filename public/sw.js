const prefix = 'groupkit-shell:'
const cacheName = prefix + new URL(self.location).searchParams.get('v') + ':' + self.location.pathname
const root = new URL('./', self.location)
const shell = new URL('index.html', root).href

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const response = await fetch(shell, { cache: 'reload' })
    if (!response.ok) throw new Error('GroupKit shell unavailable')
    const html = await response.clone().text()
    const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
      .map((match) => new URL(match[1], root))
      .filter((url) => url.origin === root.origin)
      .map((url) => url.href)
    const cache = await caches.open(cacheName)
    await cache.addAll([...new Set([...assets, new URL('icon-512.png', root).href])])
    await cache.put(shell, response)
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key.endsWith(':' + self.location.pathname) && key !== cacheName) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || !request.url.startsWith(root.href)) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    if (request.mode === 'navigate') {
      try { return await fetch(request) }
      catch { return await cache.match(shell) ?? Response.error() }
    }
    return await cache.match(request, { ignoreVary: true }) ?? await fetch(request)
  })())
})

