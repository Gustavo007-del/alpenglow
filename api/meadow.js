import { createServer } from 'node:http'
import { attachMeadow } from '../server/meadow.mjs'

// Vercel owns the listener and passes the HTTP upgrade to this Node server.
const server = createServer((req, res) => {
  res.writeHead(426, { Upgrade: 'websocket', 'Cache-Control': 'no-store' })
  res.end('A WebSocket connection is required.')
})
const databaseUrl = process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING
if (!databaseUrl) throw new Error('The meadow needs a direct PostgreSQL connection.')
attachMeadow(server, {databaseUrl, room:process.env.VERCEL_ENV === 'production' ? 'production' : 'preview'})

export default server
