import { randomBytes, randomInt } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { walkable, spawn, prepareTerrain } from './terrain.mjs'
import { setVoice, signal, sameCall, voiceEvent } from './voice.mjs'
import { sharedRoom } from './cluster.mjs'
import { castVine, bindVine } from './vines.mjs'
import {changeDoor,crossesWall} from './doors.mjs'
import {board,reserve,interruptRide} from './zipline.mjs'
import {abandonBoat,boatCommand,moored} from '../src/boat-motion.js'
import {cabins,nearDoor} from '../src/world.js'

const colors = ['#f9d187', '#b1dece', '#f9bba5', '#adcfef', '#eee2a2', '#d8b8df', '#cee19f', '#efb8c8']
const maxPlayers = 64
const sessionLifetime = 90000
const startPose = { yaw: -1.18, speed: 0, air: 0 }

function makePlayer(online, {id,name,username}) {
  const inUse = new Set([...online.values()].map(peer => peer.player.color))
  const unused = colors.filter(color => !inUse.has(color))
  const palette = unused.length ? unused : colors
  const color = palette[randomInt(palette.length)]
  return { id, name, username, color, ...spawn(online), ...startPose, voice: false }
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
  const text = value.toWellFormed().replace(/\r\n?/g,'\n').replace(/[\p{Cc}\u2028-\u202e\u2066-\u2069]/gu, c=>c==='\n'?c:' ').trim()
  return text.length <= 180 && /[^\s\p{Cf}]/u.test(text) ? text : ''
}

export function attachMeadow(httpServer, { heartbeatMs = 7000, resumeMs = sessionLifetime, databaseUrl, authenticate, room='meadow' } = {}) {
  prepareTerrain()
  const wss = new WebSocketServer({
    noServer: true, perMessageDeflate: false, maxPayload: 24 * 1024, maxFragments: 128, closeTimeout: 2000
  })
  const online = new Map(), sessions = new Map(), changes = new Set()
  const remote = new Map()
  const doors=[]
  let boat=moored()
  const shared = databaseUrl && sharedRoom({databaseUrl,room,receive,failed(){
    remote.clear()
    for(const socket of wss.clients) socket.close(1012,'Rejoining meadow')
  }})

  function receive(event) {
    if(event.type==='boat'){
      if(event.boat.rev<=boat.rev)return
      boat=event.boat
      const peer=online.get(event.id)||remote.get(event.id)
      if(peer && event.action!=='steer' && event.action!=='call'){
        changes.delete(peer)
        if(event.exit)delete peer.player.aboard
        else peer.player.aboard=true
        Object.assign(peer.player,{speed:0,air:0},event.exit)
      }
      return broadcast({...event,now:Date.now()})
    }
    if(event.type==='zipline'){
      const peer=online.get(event.id)||remote.get(event.id)
      if(!peer)return
      changes.delete(peer)
      reserve(peer.player,event.ride)
      return broadcast({...event,now:Date.now()})
    }
    if(event.type==='door'){
      if(doors[event.cabin]?.at>=event.at)return
      doors[event.cabin]=event
      return broadcast(event)
    }
    if(event.type==='vine'){
      const target=online.get(event.id) || remote.get(event.id)
      const actor=online.get(event.vine.by) || remote.get(event.vine.by)
      if(actor)actor.player.vineReady=event.ready
      if(!target)return
      changes.delete(target)
      bindVine(target.player,event.vine)
      return broadcast({...event,now:Date.now()})
    }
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
      const {to,scope,...packet}=event
      const target=online.get(to)
      if(sameCall(target?.player.voice,scope)) send(target.socket,packet)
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
    wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws, authenticate(request)))
  }
  httpServer.on('upgrade', upgrade)

  function broadcast(event, except) {
    for (const peer of online.values()) {
      if(peer===except || (event.members && !event.members.includes(peer.player.id))) continue
      send(peer.socket,event)
    }
  }

  // Private audiences are fixed sets of authenticated players. An invalid or
  // offline recipient must never turn a private send into a public message.
  function audience(members,id) {
    if(members===undefined)return true
    if(!Array.isArray(members)||members.length<2||members.length>8||
       !members.includes(id)||new Set(members).size!==members.length||
       members.some(key=>!online.has(key)&&!remote.has(key)))return null
    return members.slice().sort()
  }
  function roster(players,id) {
    return players.map(p=>Array.isArray(p.voice)&&!p.voice.includes(id)?{...p,voice:false}:p)
  }

  function remove(peer) {
    if (!peer?.socket) return
    const { id } = peer.player
    peer.socket = null
    peer.expires = Date.now() + resumeMs
    interruptRide(peer.player)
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
    const released=abandonBoat(boat,[id])
    if(released)receive(released)
    delete peer.player.aboard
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

  wss.on('connection', (socket,session) => {
    let identity,check,expires
    async function authorize(){
      const account=await session()
      if(socket.readyState!==WebSocket.OPEN)return false
      if(!account || (identity && identity.id!==account.profile.id)) {
        socket.close(4401,'Sign in again')
        return false
      }
      identity=account.profile
      expires=account.expires
      clearTimeout(check)
      check=setTimeout(()=>authorize().catch(()=>socket.close(1012)),Math.max(1,Math.min(expires-Date.now(),30000)))
      check.unref()
      return true
    }
    let peer, joining = false, renew
    const frames = bucket(240, 75), invalid = bucket(6, .5), allowVine=bucket(2,1)
    let casting=false
    const allowDoor=bucket(2,1.6)
    const allowRide=bucket(2,.5)
    const allowBoat=bucket(4,1.5),allowSteer=bucket(4,9)
    let steering=false
    let boarding=false
    const reply = event => send(socket, event)
    const error = message => reply({ type: 'error', message })
    const helloTimeout = setTimeout(() => socket.close(1008, 'Hello required'), 10000)
    socket.alive = true
    socket.on('pong', () => { socket.alive = true })
    function leave() {
      clearTimeout(helloTimeout)
      clearTimeout(renew)
      clearTimeout(check)
      if (peer?.socket === socket) remove(peer)
    }
    socket.on('close', leave)
    socket.on('error', leave)

    async function joinShared(token, rotate) {
      joining = true
      const result = await shared.join(token,rotate,makePlayer,maxPlayers,identity)
      if(result.occupied) {
        if(!online.size) shared.pause()
        return socket.close(4409,"Already playing")
      }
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
      for(const state of result.doors)if(!(doors[state.cabin]?.at>state.at))doors[state.cabin]=state
      if(result.boat.rev>boat.rev)boat=result.boat
      reply({type:'welcome',self:player,players:roster(players,player.id),boat,doors:doors.filter(Boolean),token:result.token,resumed,rotated,now:Date.now()})
      renew=setTimeout(()=>reply({type:'rotate'}),270000)
      renew.unref()
    }

    function hello(token) {
      clearTimeout(helloTimeout)
      const current=online.get(identity.id)
      if(current && current.token!==token) return socket.close(4409,'Already playing')
      const saved = [...sessions.values()].find(p=>p.player.id===identity.id)
      if(saved && saved.token!==token) {
        sessions.delete(saved.token)
        saved.token=randomBytes(24).toString('base64url')
      }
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
      const player = resumed ? saved.player : makePlayer(online, identity)
      delete player.vine
      delete player.ride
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
      reply({ type: 'welcome', self: player, players:roster(players,player.id), boat,doors:doors.filter(Boolean), token: peer.token, resumed, now:Date.now() })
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
        joining=true
        return authorize().then(ok=>{
          if(!ok || socket.readyState!==WebSocket.OPEN) return
          if(shared) return joinShared(msg.token,msg.rotate === true)
          hello(msg.token)
        }).catch(()=>socket.close(1012,'Please reconnect'))
      }
      if (peer.socket !== socket) return
      if(Date.now()>=expires) return socket.close(4401,"Sign in again")
      const { player } = peer
      if((boarding||player.aboard||player.ride?.until>Date.now()) &&
        ['move','reset','door','vine','zipline'].includes(msg.type))return
      switch (msg.type) {
        case 'leave':
          leave()
          return socket.close(1000, 'Left meadow')
        case 'ping': return reply({ type: 'pong' })
        case 'boat': {
          const helm=msg.action==='steer'
          const reject=message=>reply({type:'boat-error',message})
          if(boarding)return
          if(helm){
            if(boat.seats[0]!==player.id)return reject('Only the driver can steer')
            if(steering || !allowSteer())return
          }else if(!allowBoat())return reject('Wait a moment')
          const request={action:msg.action,gas:msg.gas,steer:msg.steer}
          const done=event=>{
            if(helm)steering=false
            else boarding=false
            if(!event)return
            if(event.error)return reject(event.error)
            receive(event)
          }
          const local=boatCommand(boat,player,request,Date.now(),walkable)
          if(!shared || local.error)return done(local)
          if(helm)steering=true
          else boarding=true
          const result=helm?shared.steer(peer,boat,request):shared.boatAction(peer,request)
          result.then(done,()=>socket.close(1012,'Rejoining meadow'))
          return
        }
        case 'zipline': {
          const done=event=>{
            boarding=false
            if(event.error)return reply({type:'zipline-error',message:event.error})
            receive(event)
          }
          if(!allowRide())return done({error:'Wait a moment before boarding'})
          const local=board(player,[...online.values()].map(p=>p.player))
          if(local.error || !shared)return done(local)
          boarding=true
          shared.zipline(peer).then(done,()=>socket.close(1012,'Rejoining meadow'))
          return
        }
        case 'door': {
          const {cabin,open}=msg
          if(!allowDoor())return
          const done=event=>event.error ? reply({type:'door-error',message:event.error}) : receive(event)
          if(!Number.isInteger(cabin)||!cabins[cabin]||typeof open!=='boolean'||!nearDoor(cabin,player.x,player.z))
            return done({error:'Move closer to the door'})
          if(shared){
            shared.door(peer,cabin,open).then(done,()=>socket.close(1012,'Rejoining meadow'))
            return
          }
          return done(changeDoor(player,[...online.values()].map(p=>p.player),cabin,open,doors[cabin]))
        }
        case 'vine': {
          if(casting || !allowVine())return
          const reject=message=>reply({type:'vine-error',message})
          if(msg.target===player.id||(!online.has(msg.target)&&!remote.has(msg.target)))
            return reject('Choose another rabbit nearby.')
          if(player.vineReady>Date.now() || player.vine?.until>Date.now())return reject('Your vines are resting.')
          if(!shared){
            const event=castVine(player,online.get(msg.target)?.player,doors)
            return event.error ? reject(event.error) : receive(event)
          }
          casting=true
          shared.vine(peer,msg.target,doors).then(event=>{
            casting=false
            if(event.error)return reject(event.error)
            receive(event)
          },()=>socket.close(1012,'Rejoining meadow'))
          return
        }
        case 'move': {
          if(player.vine?.until>Date.now())return
          const { x, z, yaw, speed, air } = msg
          if (![x, z, yaw, speed, air].every(Number.isFinite) ||
            speed < 0 || speed > 9.01 || air < 0 || air > 1.1 || !walkable(x, z,doors) ||
            !peer.distance(Math.hypot(x - player.x, z - player.z)) || crossesWall(player,x,z,doors)) {
            return reply({ type: 'position', player })
          }
          Object.assign(player, { x, z, yaw: yaw % (2 * Math.PI), speed, air })
          peer.lastMove = performance.now()
          changes.add(peer)
          return
        }
        case 'reset':
          if (!(player.vine?.until>Date.now()) && peer.allowReset()) {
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
          const scope=audience(msg.members,id)
          if(!scope)return error('Someone is offline. Choose the recipients again.')
          if(scope!==true)event.members=scope
          if(shared) shared.publish(event)
          return broadcast(event)
        }
        case 'voice': {
          if (typeof msg.enabled !== 'boolean') return malformed()
          const enabled=msg.enabled
          const previous=peer.requestedVoice ?? player.voice
          const scope=enabled ? audience(msg.members,player.id) : previous || true
          if(!scope)return error('Private voice needs everyone online to start.')
          if(enabled && previous && !sameCall(previous,scope))return error('Leave your current voice call first.')
          if(shared) {
            if(enabled && !peer.allowVoice()) return error('Wait a moment before rejoining voice.')
            peer.requestedVoice=enabled && scope
            shared.voice(peer,enabled,scope).then(allowed=>{
              if(peer.socket !== socket) return
              if(!allowed) {
                peer.requestedVoice=false
                reply({type:'voice',id:player.id,enabled:false})
                return error('Voice is full. Up to 8 rabbits can talk at once.')
              }
              player.voice = enabled && scope
              broadcast(voiceEvent(player.id,enabled,scope))
            }).catch(()=>socket.close(1012))
            return
          }
          return setVoice(peer, enabled, online, broadcast, reply,scope)
        }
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
