const revision = '0077ba0b0b88900a'
const files = {
  "game.css": "sha256-/9Ut4henagEsk/Z6oVcmTrVcpZFIFX7D3X3UoQW9i5k=",
  "game.js": "sha256-LePGeaj486kxjovVBmfz0WT6hu8WucQYwfbvgrqHWVY=",
  "icon-192.png": "sha256-uqmLsb2o+8srgoC0sVb7eRS7XxQ1xDAIRw3uVAvGLVI=",
  "icon-512.png": "sha256-kmrg+DLnez5Mgb4NRirwIVYWCQpFVB6Re58+i/TO4Hc=",
  "index.html": "sha256-OTiiHbfPV9HsEqXBt9CNs4xEaHtLj1UFKA4Yv8Q0Sl0=",
  "manifest.webmanifest": "sha256-LqDYLwA/BbFUKSR8hpG3wgOZamdQYnSxukqAofzjeEs=",
  "media/fredoka-license.txt": "sha256-m71PXxB4ldWiE1ebc4IfrdBRBSQc9DYOhgUBmfz9YDQ=",
  "media/fredoka.woff2": "sha256-7mG0isq0L8/uThw5iwO7rn4J0b6EcXecRAqX3IURjBY=",
  "media/islands.webp": "sha256-1W/O7f+xwKSx1Weo4PsgRbJInZdcMSbZeXCP+LDqObY=",
  "media/lagoon-tall.webp": "sha256-sreahN3RKLPBraMgAQHvKrvIyNpeHXlYPxj3YnMpg7Y=",
  "media/lagoon-wide.webp": "sha256-0Xr0XWTUKq/eo/4LZUjYbDpc7xYrVQY9HzV5npBivrs=",
  "media/logo.webp": "sha256-U1EfkaYyYlVq692THRlq9gJLSTKNNCc/c0Q+AF0ratw=",
  "media/nunito-license.txt": "sha256-QJkb+gKsYgquFtxSfzxHdlol5D8nDUwwHuarZjqNkBU=",
  "media/nunito.woff2": "sha256-nKMvXYM0V5OHNhCWlEKG30UScqVXuwm9kGJUpiOrqZ4=",
  "media/otter.webp": "sha256-4a334DRW1eA1GwJSG0dtwxvs/P00zM+ugs7+vRXBxpE=",
  "media/rafts.webp": "sha256-0HvsCxluWTHwA5ltsfCF3s9qEgDPxuEs/YGfrQXBwG4="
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
