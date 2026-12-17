import { randomBytes, randomInt } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { walkable, spawn, prepareTerrain } from './terrain.mjs'
import { setVoice, signal } from './voice.mjs'
import { sharedRoom } from './cluster.mjs'

const names = ('Sorrel Moss Pip Fern Alder Clover Robin Daisy Finch Hazel Sprig Briar Acorn ' +
  'Birch Ash Poppy Brook Pebble Sage Lark Willow Fawn Maple Juniper Rye Ivy Thistle Sunny ' +
  'Elm Honey Wren Lupin Spruce Basil Dawn Tawny Bramble Flint Rowan Laurel Violet Saffron ' +
  'Cedar Breeze Dusk Holly Jasper Lake Meadow Moon Mist Otter Olive Plum Pine Rose Rue Rusty ' +
  'Snow Star Thyme Sky Chestnut Bluebell').split(' ')
const colors = ['#f9d187', '#b1dece', '#f9bba5', '#adcfef', '#eee2a2', '#d8b8df', '#cee19f', '#efb8c8']
const maxPlayers = names.length
const sessionLifetime = 90000
const startPose = { yaw: -1.18, speed: 0, air: 0 }

function makePlayer(online, sessions) {
  const taken = new Set([...sessions.values()].map(peer => peer.player.name))
  const inUse = new Set([...online.values()].map(peer => peer.player.color))
  const unused = colors.filter(color => !inUse.has(color))
  const palette = unused.length ? unused : colors
  const color = palette[randomInt(palette.length)]
  const start = randomInt(names.length)
  let index = start, name
  do {
    const suffix = Math.floor((index - start) / names.length)
    name = names[index++ % names.length] + (suffix ? ' ' + (suffix + 1) : '')
  } while (taken.has(name))
  return { id: randomBytes(9).toString('base64url'), name, color, ...spawn(online), ...startPose, voice: false }
}

function pose({ player: { id, x, z, yaw, speed, air } }) {
  // Millimetre precision keeps movement batches small without quantizing the
  // coordinates used for server-side terrain checks and reconnects.
  const round = value => Math.round(value * 1000) / 1000
  return { id, x: round(x), z: round(z), yaw: round(yaw), speed: round(speed), air: round(air) }
}

function bucket(capacity, perSecond) {
  let last = performance.now(), balance = capacity
  return (amount = 1) => {
    const now = performance.now()
    balance = Math.min(capacity, balance + (now - last) * perSecond / 1000)
    last = now
    if (amount > balance) return false
    balance -= amount
    return true
  }
}

function send(socket, data) {
  if (socket.readyState !== WebSocket.OPEN) return
  if (socket.bufferedAmount > 256 * 1024) return socket.terminate()
  socket.send(JSON.stringify(data))
}

function sameOrigin({ headers }) {
  if (headers.origin === undefined) return true // Native WebSocket clients
  try {
    const origin = new URL(headers.origin)
    return ['http:', 'https:'].includes(origin.protocol) && origin.host === headers.host?.toLowerCase()
  } catch {
    return false
  }
}

function cleanText(value) {
  if (typeof value !== 'string') return ''
  const text = value.toWellFormed().replace(/[\p{Cc}\u2028-\u202e\u2066-\u2069]/gu, ' ').trim()
  return text.length <= 180 && /[^\s\p{Cf}]/u.test(text) ? text : ''
}

export function attachMeadow(httpServer, { heartbeatMs = 7000, resumeMs = sessionLifetime, databaseUrl, room='meadow' } = {}) {
  prepareTerrain()
  const wss = new WebSocketServer({
    noServer: true, perMessageDeflate: false, maxPayload: 24 * 1024, maxFragments: 128, closeTimeout: 2000
  })
  const online = new Map(), sessions = new Map(), changes = new Set()
  const remote = new Map()
  const shared = databaseUrl && sharedRoom({databaseUrl,room,receive,failed(){
    remote.clear()
    for(const socket of wss.clients) socket.close(1012,'Rejoining meadow')
  }})

  function receive(event) {
    if(event.type === 'claim') {
      const {player,rotated,replacing} = event
      const old = online.get(player.id)
      if(old) {
        changes.delete(old)
        online.delete(player.id)
        const previous = old.socket
        old.socket = null
        // Allow the replacement welcome to reach the browser before closing.
        setTimeout(()=>previous.close(4001,'Reconnected'),rotated ? 2000 : 0).unref()
      }
      remote.set(player.id,{player})
      if(rotated) return
      if(replacing) broadcast({type:'leave',id:player.id})
      return broadcast({type:'join',player})
    }
    if(event.type === 'signal') {
      const {to,...packet}=event
      const target=online.get(to)
      if(target?.player.voice) send(target.socket,packet)
      return
    }
    if(event.type === 'leave') remote.delete(event.id)
    if(event.type === 'moves') for(const pose of event.players) {
      const p=remote.get(pose.id)
      if(p) Object.assign(p.player,pose)
    }
    broadcast(event)
  }
  function upgrade(request, socket, head) {
    const path = request.url.split('?')[0]
    if (path !== '/meadow' && path !== '/api/meadow') return
    if (!sameOrigin(request)) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    if (wss.clients.size >= maxPlayers + 16) return socket.end('HTTP/1.1 503 Busy\r\nConnection: close\r\n\r\n')
    wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws))
  }
  httpServer.on('upgrade', upgrade)

  function broadcast(event, except) {
    for (const peer of online.values()) if (peer !== except) send(peer.socket, event)
  }

  function remove(peer) {
    if (!peer?.socket) return
    const { id } = peer.player
    peer.socket = null
    peer.expires = Date.now() + resumeMs
    Object.assign(peer.player, { speed: 0, air: 0, voice: false })
    changes.delete(peer)
    online.delete(id)
    broadcast({ type: 'leave', id })
    if(shared) {
      shared.leave(peer)
      if(!online.size) {
        shared.pause()
        remote.clear()
      }
      return
    }
    // Keep a bounded set of resumable identities in disconnection order.
    sessions.delete(peer.token)
    sessions.set(peer.token, peer)
    if (sessions.size > 512) {
      for (const [token, saved] of sessions) {
        if (!saved.socket) {
          sessions.delete(token)
          break
        }
      }
    }
  }

  wss.on('connection', socket => {
    let peer, joining = false, renew
    const frames = bucket(240, 75), invalid = bucket(6, .5)
    const reply = event => send(socket, event)
    const error = message => reply({ type: 'error', message })
    const helloTimeout = setTimeout(() => socket.close(1008, 'Hello required'), 10000)
    socket.alive = true
    socket.on('pong', () => { socket.alive = true })
    function leave() {
      clearTimeout(helloTimeout)
      clearTimeout(renew)
      if (peer?.socket === socket) remove(peer)
    }
    socket.on('close', leave)
    socket.on('error', leave)

    async function joinShared(token, rotate) {
      joining = true
      const result = await shared.join(token,rotate,makePlayer,maxPlayers)
      clearTimeout(helloTimeout)
      if(result.full || result.rejected) {
        if(!online.size) shared.pause()
        if(result.full) error('The meadow is full. Try again shortly.')
        return socket.close(result.full ? 1013 : 4002, result.full ? 'Meadow full' : 'Session expired')
      }
      const {player,owner,claim,resumed,rotated,players}=result
      receive(claim)
      remote.clear()
      for(const p of players) if(!online.has(p.id)) remote.set(p.id,{player:p})
      peer = {
        player,owner,socket,distance:bucket(4,9.5),lastMove:performance.now(),
        allowChat:bucket(5,1),allowVoice:bucket(6,1),allowSignal:bucket(180,45),allowReset:bucket(3,1)
      }
      online.set(player.id,peer)
      if(socket.readyState !== WebSocket.OPEN) return leave()
      reply({type:'welcome',self:player,players,token:result.token,resumed,rotated})
      renew=setTimeout(()=>reply({type:'rotate'}),270000)
      renew.unref()
    }

    function hello(token) {
      clearTimeout(helloTimeout)
      const saved = sessions.get(token)
      const resumed = Boolean(saved && (saved.socket || saved.expires > Date.now()))
      if (saved?.socket) {
        // A reconnect can arrive before a dead connection has timed out.
        saved.socket.close(4001, 'Reconnected')
        remove(saved)
      }
      if (online.size >= maxPlayers) {
        error('The meadow is full. Try again shortly.')
        return socket.close(1013, 'Meadow full')
      }
      const player = resumed ? saved.player : makePlayer(online, sessions)
      if (resumed) Object.assign(player, spawn(online, player))
      const players = [...online.values()].map(p => p.player)
      peer = resumed ? saved : {
        player, token: randomBytes(24).toString('base64url'),
        allowChat: bucket(5, 1), allowVoice: bucket(6, 1), allowSignal: bucket(180, 45), allowReset: bucket(3, 1)
      }
      peer.socket = socket
      peer.distance = bucket(4, 9.5)
      peer.lastMove = performance.now()
      sessions.set(peer.token, peer)
      online.set(player.id, peer)
      reply({ type: 'welcome', self: player, players, token: peer.token, resumed })
      broadcast({ type: 'join', player }, peer)
    }

    function malformed() {
      if (!invalid()) return socket.close(1008, 'Invalid messages')
      error('Invalid message.')
    }

    socket.on('message', (raw, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return
      if (!frames()) return socket.close(1008, 'Too many messages')
      if (binary) return socket.close(1003, 'Text messages only')
      let msg
      try { msg = JSON.parse(raw.toString()) } catch { return malformed() }
      if (!msg || typeof msg.type !== 'string') return malformed()
      if (!peer) {
        if(joining || msg.type !== 'hello') return malformed()
        if(shared) return joinShared(msg.token,msg.rotate === true).catch(()=>socket.close(1012,'Please reconnect'))
        return hello(msg.token)
      }
      if (peer.socket !== socket) return
      const { player } = peer
      switch (msg.type) {
        case 'leave':
          leave()
          return socket.close(1000, 'Left meadow')
        case 'ping': return reply({ type: 'pong' })
        case 'move': {
          const { x, z, yaw, speed, air } = msg
          if (![x, z, yaw, speed, air].every(Number.isFinite) ||
            speed < 0 || speed > 9.01 || air < 0 || air > 1.1 || !walkable(x, z) ||
            !peer.distance(Math.hypot(x - player.x, z - player.z))) {
            return reply({ type: 'position', player })
          }
          Object.assign(player, { x, z, yaw: yaw % (2 * Math.PI), speed, air })
          peer.lastMove = performance.now()
          changes.add(peer)
          return
        }
        case 'reset':
          if (peer.allowReset()) {
            const peers=shared ? new Map([...remote,...online]) : online
            Object.assign(player, spawn(peers, { x: 0, z: 0 }, player), startPose)
            changes.add(peer)
          }
          return reply({ type: 'position', player })
        case 'chat': {
          if (!peer.allowChat()) return error('Please wait a moment before chatting again.')
          const text = cleanText(msg.text)
          if (!text) return error('Use 1 to 180 characters for your message.')
          const { id, name, color } = player
          const event = { type: 'chat', id, name, color, text, at: Date.now() }
          if(shared) shared.publish(event)
          return broadcast(event)
        }
        case 'voice':
          if (typeof msg.enabled !== 'boolean') return malformed()
          if(shared) {
            const enabled = msg.enabled
            if(enabled && !peer.allowVoice()) return error('Wait a moment before rejoining voice.')
            shared.voice(peer,enabled).then(allowed=>{
              if(peer.socket !== socket) return
              if(!allowed) {
                reply({type:'voice',id:player.id,enabled:false})
                return error('Voice is full. Up to 8 rabbits can talk at once.')
              }
              player.voice = enabled
              broadcast({type:'voice',id:player.id,enabled})
            }).catch(()=>socket.close(1012))
            return
          }
          return setVoice(peer, msg.enabled, online, broadcast, reply)
        case 'signal': return signal(peer, msg, online, send, shared?.publish)
        default: return malformed()
      }
    })
  })

  // Batch all changed poses into one update per observer. Stop stale animations
  // when a tab is suspended while running or jumping.
  const movement = setInterval(() => {
    const now = performance.now()
    for (const peer of online.values()) {
      const p = peer.player
      if ((p.speed || p.air) && now - peer.lastMove > 1000) {
        p.speed = p.air = 0
        changes.add(peer)
      }
    }
    if (!changes.size) return
    const poses = [...changes].map(pose)
    if(shared) shared.move([...changes].map((peer,i)=>({owner:peer.owner,pose:poses[i]})))
    for (const peer of online.values()) {
      const players = changes.has(peer) ? poses.filter(p => p.id !== peer.player.id) : poses
      if (players.length) send(peer.socket, { type: 'moves', players })
    }
    changes.clear()
  }, 50)

  const heartbeat = setInterval(() => {
    if(shared && online.size) shared.heartbeat([...online.values()])
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate()
      else if (ws.readyState === WebSocket.OPEN) {
        ws.alive = false
        ws.ping()
      }
    }
    for (const [token, peer] of sessions) {
      if (!peer.socket && peer.expires <= Date.now()) sessions.delete(token)
    }
  }, heartbeatMs)

  let closed = false
  function close() {
    if(closed) return
    closed = true
    clearInterval(movement)
    clearInterval(heartbeat)
    httpServer.off('upgrade', upgrade)
    httpServer.off('close', close)
    if(shared) for(const peer of online.values()) remove(peer)
    for (const ws of wss.clients) ws.terminate()
    wss.close()
    return shared?.close()
  }
  httpServer.once('close', close)
  return { close }
}
