import { createServer } from 'node:http'
import { createReadStream, readdirSync, statSync } from 'node:fs'
import { extname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { networkInterfaces } from 'node:os'
import { attachMeadow } from './meadow.mjs'
import { accounts } from './accounts.mjs'

const host = process.env.HOST || '0.0.0.0'
const port = Number(process.env.PORT || 4173)
const root = fileURLToPath(new URL('../dist/', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary',
  '.json': 'application/json', '.woff2': 'font/woff2', '.wasm': 'application/wasm'
}

// Only paths present in the build may be requested. A URL never becomes a
// filesystem path, even on Windows where slashes and drive names are special.
const files = new Map()
try {
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = join(entry.parentPath, entry.name)
    const path = '/' + relative(root, file).split(sep).join('/')
    const { size, mtimeMs } = statSync(file)
    files.set(path, { file, size, tag: 'W/"' + size + '-' + mtimeMs + '"' })
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
if (!files.has('/index.html')) {
  console.error('The web build is missing. Run npm run build before starting the server.')
  process.exit(1)
}

const auth=accounts()
const server = createServer((req, res) => {
  if(req.url==='/api/account') return auth.handle(req,res)
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
  }
  let path
  try { path = decodeURIComponent(req.url.split('?')[0]) } catch { return res.writeHead(400).end() }
  const entry = files.get(path === '/' ? '/index.html' : path)
  if (!entry) return res.writeHead(404).end()
  const { file, size, tag } = entry
  res.setHeader('ETag', tag)
  res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  if (req.headers['if-none-match'] === tag) return res.writeHead(304).end()
  res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream')
  res.setHeader('Content-Length', size)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method === 'HEAD') return res.end()
  const stream = createReadStream(file)
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  stream.pipe(res)
})

const meadow = attachMeadow(server,auth)
server.on('upgrade', (req, socket) => {
  if (req.url !== '/meadow') socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
})
server.listen(port, host, () => {
  const { address, port } = server.address()
  const all = address === '0.0.0.0' || address === '::'
  const url = ip => 'http://' + (ip.includes(':') ? '[' + ip + ']' : ip) + ':' + port + '/'
  console.log('Rabitcon  ' + url(all ? 'localhost' : address))
  if (all) {
    for (const net of Object.values(networkInterfaces()).flat()) {
      if (!net.internal && net.family === 'IPv4') console.log('Join on LAN  ' + url(net.address))
    }
  }
})

function shutdown() {
  meadow.close()
  server.close()
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
