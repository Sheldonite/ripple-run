const revision = '9d7fca228d2d1365'
const files = {
  "game.css": "sha256-OePXSG0gkrfWhHUUycJlhK3WhYdxaaaC7WCacdyRpqU=",
  "game.js": "sha256-5jg3JFeqocYUD6Job2+MR4WAOSy/5HYLvaF+sZwJ++c=",
  "icon-180.png": "sha256-Gi/AtQQNuwqYK/64Qc68DPqt/i4ONLtqscG1WmrFRtE=",
  "icon-192.png": "sha256-FuI16wKJsrKCI+cxeYnts2OEYFCat20IFZ+uYHVTH7Y=",
  "icon-512.png": "sha256-2oKin85pXlfjHLAG5ARKfb8vrIV8wNlY65odiGCmtuM=",
  "icon-maskable.png": "sha256-bWXgf9lsRBmOdOm1Y6XU1c4nKj2zp/lZdvJZiqKoFUA=",
  "index.html": "sha256-Mg2EPws+rCyNSMSIiuj8DBb3K42s8OhnEDjnlhZPjyk=",
  "manifest.webmanifest": "sha256-vWQ8NJKEjIbWrM8u4UJflwRJoReut6SKuHo6BbOMsO4=",
  "media/fredoka-license.txt": "sha256-m71PXxB4ldWiE1ebc4IfrdBRBSQc9DYOhgUBmfz9YDQ=",
  "media/fredoka.woff2": "sha256-7mG0isq0L8/uThw5iwO7rn4J0b6EcXecRAqX3IURjBY=",
  "media/islands.webp": "sha256-1W/O7f+xwKSx1Weo4PsgRbJInZdcMSbZeXCP+LDqObY=",
  "media/jersey-license.txt": "sha256-c9iR8MZjbIJR41w41/1EEjBN/HTvsPPMS7763/jcDo4=",
  "media/jersey.woff2": "sha256-pgbrm0QKvnOGwOiqLAgftA1KJBdY4rDkn92WN0GsRZA=",
  "media/lagoon-tall.webp": "sha256-sreahN3RKLPBraMgAQHvKrvIyNpeHXlYPxj3YnMpg7Y=",
  "media/lagoon-wide.webp": "sha256-0Xr0XWTUKq/eo/4LZUjYbDpc7xYrVQY9HzV5npBivrs=",
  "media/logo.webp": "sha256-U1EfkaYyYlVq692THRlq9gJLSTKNNCc/c0Q+AF0ratw=",
  "media/nunito-license.txt": "sha256-QJkb+gKsYgquFtxSfzxHdlol5D8nDUwwHuarZjqNkBU=",
  "media/nunito.woff2": "sha256-nKMvXYM0V5OHNhCWlEKG30UScqVXuwm9kGJUpiOrqZ4=",
  "media/otter.webp": "sha256-4a334DRW1eA1GwJSG0dtwxvs/P00zM+ugs7+vRXBxpE=",
  "media/press-license.txt": "sha256-mORR/pEeXuShpFNZU13DDqffKLjZqc0fdBd476sTh+4=",
  "media/press.woff2": "sha256-r+yGmX/a9Urx9ZNY+iweKg8dBBRu2tGOXNFB0DhKdUg=",
  "media/rafts-retro.webp": "sha256-HiV8teZjlVtfYHkpT1MLxlqyuTvyh547Imzj1SI+0mU=",
  "media/rafts.webp": "sha256-aekrfebkHlL5HoCRVgVQi/004zv1JOUSZogvj/x/0hU=",
  "media/sprites.webp": "sha256-fdwMhQ/PvTpmWcMfDBZeaBPSve0wkPEyt6v6mfMUaC0="
}

const scope = self.registration.scope
const prefix = 'ripple-run:' + encodeURIComponent(scope) + ':'
const cacheName = prefix + revision
const resources = new Map(Object.entries(files).map(([file, integrity]) => [
  new URL(file === 'index.html' ? './' : file, scope).href, integrity
]))

async function install() {
  const cache = await caches.open(cacheName)
  // One atomic write. A missing asset or an old CDN response leaves the
  // previous worker and its complete set of assets in place.
  const requests = Array.from(resources, ([url, integrity]) =>
    new Request(url, { cache: 'reload', integrity })
  )
  try {
    await cache.addAll(requests)
  } catch (error) {
    await caches.delete(cacheName)
    throw error
  }
  await self.skipWaiting()
}

async function activate() {
  const old = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== cacheName)
  await Promise.all(old.map(key => caches.delete(key)))
  await self.clients.claim()
}

self.addEventListener('install', event => event.waitUntil(install()))
self.addEventListener('activate', event => event.waitUntil(activate()))
self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  url.search = ''
  url.hash = ''
  const key = url.href === scope + 'index.html' ? scope : url.href
  if (!resources.has(key)) return
  event.respondWith(caches.match(key, { cacheName, ignoreVary: true })
    .then(hit => hit || fetch(request)))
})
