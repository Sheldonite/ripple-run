import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { attachRooms } from './rooms.mjs'

const mime = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.html': 'text/html',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
}

export function makeServer(directory = 'dist') {
  const server = createServer(async (req, res) => {
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
    try {
      const path = new URL(req.url, 'http://localhost').pathname
      if (path === '/healthz') return res.writeHead(200, { 'cache-control': 'no-store' }).end('ok')
      if (!/^\/((media|splash)\/)?[a-zA-Z0-9._-]*$/.test(path)) return res.writeHead(404).end()
      const file = path === '/' ? '/index.html' : path
      const content = await readFile(directory + file)
      res.writeHead(200, {
        'content-type': mime[extname(file)] || 'text/plain',
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      })
      res.end(content)
    } catch {
      res.writeHead(404).end()
    }
  })
  server.closeRooms = attachRooms(server)
  return server
}
