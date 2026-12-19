import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import {checkDoor} from './helpers/doors.mjs'
import { setTimeout as wait } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { attachMeadow } from '../server/meadow.mjs'
import {launch,platformPoint,heading,duration} from '../src/zipline-path.js'
import {dock,berth,onDock} from '../src/dock.js'

// Opt in explicitly. Ordinary tests never connect to the deployment database.
const databaseUrl = process.env.MEADOW_TEST_DATABASE_URL
const options = { skip: !databaseUrl && 'Set MEADOW_TEST_DATABASE_URL to test PostgreSQL' }

async function cluster(t) {
  const room = 'test' + randomBytes(10).toString('hex')
  const users=new Map()
  const authenticate=req=>async()=>({profile:{id:req.headers.cookie,name:req.headers.cookie,username:req.headers.cookie},expires:Date.now()+120000})
  const sockets = [], nodes = [], frames = [], secrets = new Set([databaseUrl])
  t.after(async () => {
    for (const socket of sockets) socket.terminate()
    await Promise.all(nodes.map(async ({ meadow, server }) => {
      await meadow.close()
      await new Promise(resolve => server.close(resolve))
    }))
    // A token belongs only in its owner's welcome. Check all frames, including
    // asynchronous broadcasts received before another client's welcome.
    for (const text of frames) {
      assert.ok(!/"(?:token|password|databaseUrl|secret)"\s*:|postgres(?:ql)?:\/\//i.test(text),
        'Private field appeared on the wire')
      for (const secret of secrets) assert.ok(!text.includes(secret), 'Credential exposed to a client')
    }
  })

  async function endpoint(path) {
    const server = createServer()
    const meadow = await attachMeadow(server, { databaseUrl, room,authenticate })
    nodes.push({ meadow, server })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const host = '127.0.0.1:' + server.address().port
    return async function visit(hello = {}) {
      const user=users.get(hello.token)||randomUUID()
      const socket = new WebSocket('ws://' + host + path, { origin: 'http://' + host, headers:{cookie:user} })
      sockets.push(socket)
      const messages = []
      socket.on('message', raw => {
        const packet = JSON.parse(raw)
        messages.push(packet)
        const publicFields = { ...packet }
        if (packet.type === 'welcome') delete publicFields.token
        frames.push(JSON.stringify(publicFields))
      })
      async function next(type, matches = () => true) {
        const deadline = Date.now() + 15000
        while (Date.now() < deadline) {
          const i = messages.findIndex(m => m.type === type && matches(m))
          if (i >= 0) return messages.splice(i, 1)[0]
          if (socket.readyState === WebSocket.CLOSED) break
          await wait(20)
        }
        assert.fail('Missing ' + type + ' on ' + path + ', socket state ' + socket.readyState)
      }
      await once(socket, 'open')
      const send = packet => socket.send(JSON.stringify(packet))
      send({ type: 'hello', ...hello })
      const welcome = await next('welcome')
      users.set(welcome.token,user)
      assert.ok(typeof welcome.token === 'string' && welcome.token.length > 0)
      secrets.add(welcome.token)
      if (!hello.token) assert.equal(secrets.size, sockets.length + 1, 'Each visitor needs a private token')
      return { socket, send, next, messages, welcome, self: welcome.self }
    }
  }

  return [await endpoint('/meadow'), await endpoint('/api/meadow')]
}

test('PostgreSQL shares spawns, movement, chat, departures and reconnects across servers', options, async t => {
  const [west, east] = await cluster(t)
  const a = await west(), b = await east(), observer = await west()
  assert.equal(a.welcome.players.length, 0)
  assert.deepEqual(b.welcome.players.map(p => p.id), [a.self.id])
  assert.equal((await a.next('join')).player.id, b.self.id)
  assert.equal((await b.next('join')).player.id, observer.self.id)
  const players = [a.self, b.self, observer.self]
  assert.equal(new Set(players.map(p => p.name)).size, players.length)
  for (const p of players) {
    for (const q of players) if (p !== q) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 12)
  }

  const x = Math.round((a.self.x + .6) * 1000) / 1000
  const z = Math.round((a.self.z - .5) * 1000) / 1000
  a.send({ type: 'move', x, z, speed: 4, air: .4, yaw: 1 })
  await b.next('moves', m => m.players.some(p => p.id === a.self.id && p.x === x && p.z === z && p.yaw === 1))
  b.send({ type: 'chat', text: 'Across the lake', id: a.self.id })
  for (const client of [a, b, observer]) {
    const message = await client.next('chat')
    assert.equal(message.text, 'Across the lake')
    assert.equal(message.id, b.self.id)
  }

  a.send({ type: 'voice', enabled: true })
  await b.next('voice', m => m.id === a.self.id && m.enabled)
  a.socket.terminate()
  for (const client of [b, observer]) await client.next('leave', m => m.id === a.self.id)
  const back = await east({ token: a.welcome.token })
  assert.equal(back.welcome.resumed, true)
  assert.equal(back.self.id, a.self.id)
  assert.equal(back.self.name, a.self.name)
  assert.equal(back.self.voice, false)
  assert.deepEqual([back.self.x, back.self.z], [x, z])
  assert.equal(back.welcome.players.length, 2)
  await observer.next('join', m => m.player.id === a.self.id)
  back.send({ type: 'leave' })
  await observer.next('leave', m => m.id === a.self.id)
})

test('a single rider is shared across workers, survives rotation and frees the line on departure',options,async t=>{
  const [west,east]=await cluster(t)
  const a=await west(),b=await east()
  const move=(p,point)=>p.send({type:'move',...point,yaw:heading,speed:0,air:0})
  a.send({type:'zipline',id:b.self.id,x:launch.x,z:launch.z})
  assert.match((await a.next('zipline-error')).message,/deck/)
  for(const p of [a,b]){
    p.send({type:'reset'})
    p.start=(await p.next('position')).player
  }
  const entry=platformPoint(launch,0,4.8)
  // Walk from the ridge at permitted speed, with the server's collision checks.
  for(let i=1;i<=44;i++){
    for(const p of [a,b])move(p,{x:p.start.x+(entry.x-p.start.x)*i/44,z:entry.z*i/44})
    await wait(260)
  }
  for(const p of [a,b])move(p,platformPoint(launch,p===a?-.48:.48,2))
  await wait(350)
  for(const p of [a,b])p.send({type:'zipline',until:0})
  const event=await a.next('zipline')
  assert.deepEqual((await b.next('zipline')).ride,event.ride)
  assert.equal(event.ride.until-event.ride.start,duration)
  const rider=event.id===a.self.id?a:b, other=rider===a?b:a
  assert.match((await other.next('zipline-error')).message,/use/)
  rider.send({type:'reset'})
  move(rider,entry)
  const late=await west()
  assert.deepEqual(late.welcome.players.find(p=>p.id===event.id).ride,event.ride)
  const rotated=await (rider===a?east:west)({token:rider.welcome.token,rotate:true})
  assert.deepEqual(rotated.self.ride,event.ride)
  assert.equal(rider.messages.some(m=>m.type==='position'),false)
  rotated.socket.close()
  await other.next('leave',m=>m.id===event.id)
  other.send({type:'zipline'})
  assert.equal((await late.next('zipline')).id,other.self.id)
  const back=await west({token:rider.welcome.token})
  assert.equal(back.self.ride,undefined)
})

test('one helm across workers, crew movement, socket renewal and driver departure',options,async t=>{
  const [west,east]=await cluster(t)
  const a=await west(),b=await east()
  const act=(p,action,axes={})=>p.send({type:'boat',action,...axes})
  act(a,'drive',{id:b.self.id,...berth})
  assert.match((await a.next('boat-error')).message,/closer/)
  for(const p of [a,b]){
    p.send({type:'reset'})
    p.start=(await p.next('position')).player
  }
  for(let i=1;i<=36;i++){
    for(const p of [a,b]){
      const x=dock.x+(p===a ? .36 : -.36)
      p.send({type:'move',x:p.start.x+(x-p.start.x)*i/36,z:berth.z*i/36,yaw:0,speed:0,air:0})
    }
    await wait(278)
  }
  act(a,'drive')
  act(b,'drive')
  const event=await a.next('boat')
  assert.deepEqual((await b.next('boat')).boat,event.boat)
  const driver=event.id===a.self.id?a:b, rider=driver===a?b:a
  assert.match((await rider.next('boat-error')).message,/occupied/)
  act(rider,'board')
  const {boat}=await driver.next('boat',m=>m.action==='board')
  assert.deepEqual(boat.seats,[driver.self.id,rider.self.id,null,null])
  act(rider,'steer',{gas:1,steer:0})
  assert.match((await rider.next('boat-error')).message,/driver/)
  rider.send({type:'reset'})
  act(driver,'steer',{gas:1,steer:0,x:5000})
  const first=await rider.next('boat',m=>m.action==='steer')
  assert.equal(first.boat.x,berth.x)
  await wait(350)
  act(driver,'steer',{gas:1,steer:-.45})
  const second=await rider.next('boat',m=>m.action==='steer')
  assert.ok(second.boat.z<first.boat.z && second.boat.speed>0)
  const late=await west()
  assert.deepEqual(late.welcome.boat,second.boat)
  const renewed=await (driver===a?east:west)({token:driver.welcome.token,rotate:true})
  assert.equal(renewed.welcome.boat.seats[0],driver.self.id)
  assert.ok(!rider.messages.some(m=>m.type==='position'))
  renewed.socket.terminate()
  const release=await rider.next('boat',m=>m.action==='release')
  assert.equal(release.boat.seats[0],null)
  assert.equal(release.boat.gas,0)
  act(rider,'drive')
  const takeover=await late.next('boat',m=>m.action==='drive')
  assert.deepEqual(takeover.boat.seats,[rider.self.id,null,null,null])
  act(rider,'leave')
  const left=await rider.next('boat',m=>m.action==='leave')
  assert.ok(onDock(left.exit.x,left.exit.z))
  assert.ok(left.boat.seats.every(id=>!id))
  rider.send({type:'reset'})
  assert.equal((await rider.next('position')).player.z,0)
})

test('PostgreSQL shares cabin doors and late join snapshots across servers',options,async t=>{
  const [west,east]=await cluster(t)
  await checkDoor(await west(),await east(),east)
})

test('PostgreSQL resolves simultaneous vine casts and preserves the lock through a socket rotation',options,async t=>{
  const [west,east]=await cluster(t)
  const a=await west(), b=await east(), c=await east()
  for(const client of [a,b,c]){
    client.send({type:'reset'})
    await client.next('position')
  }
  await a.next('moves',e=>e.players.some(p=>p.id===c.self.id && p.z===0))
  for(const client of [a,c])client.send({type:'vine',target:b.self.id})
  const {vine}=await b.next('vine')
  const loser=vine.by===a.self.id?c:a
  assert.match((await loser.next('vine-error')).message,/protected/)
  for(const client of [a,c])assert.deepEqual((await client.next('vine')).vine,vine)
  const rotated=await west({token:b.welcome.token,rotate:true})
  assert.deepEqual(rotated.self.vine,vine)
  rotated.send({type:'move',x:2,z:0,yaw:0,speed:1,air:.5})
  rotated.send({type:'reset'})
  assert.equal((await rotated.next('position')).player.x,vine.x)
  rotated.socket.close()
  await c.next('leave',m=>m.id===b.self.id)
  const back=await east({token:b.welcome.token})
  assert.equal(back.self.vine,undefined)
})

test('PostgreSQL isolates private chat and audio across workers', options, async t => {
  const [west,east]=await cluster(t)
  const a=await west(), b=await east(), observer=await east()
  await a.next('join',m=>m.player.id===observer.self.id)
  const members=[a.self.id,b.self.id].sort()
  a.send({type:'chat',members,text:'Just us'})
  assert.deepEqual((await b.next('chat')).members,members)
  for(const client of [a,b]){
    client.send({type:'voice',enabled:true,members})
    for(const peer of [a,b]){
      const event=await peer.next('voice',m=>m.id===client.self.id)
      assert.deepEqual(event.members,members)
    }
  }
  observer.send({type:'voice',enabled:true})
  await observer.next('voice',m=>m.id===observer.self.id)
  const data={description:{type:'offer',sdp:'v=0\r\n'}}
  for(const to of [observer.self.id,b.self.id])a.send({type:'signal',to,data})
  assert.equal((await b.next('signal')).from,a.self.id)
  a.send({type:'chat',text:'Everyone'})
  assert.equal((await observer.next('chat')).text,'Everyone')
  assert.ok(!observer.messages.some(m=>m.members||m.type==='signal'))
})

test('PostgreSQL routes private voice signals and rotates a live socket without a false departure', options, async t => {
  const [west, east] = await cluster(t)
  const a = await west(), b = await east(), observer = await west()
  const clients = [a, b, observer]
  for (const client of clients) {
    client.send({ type: 'voice', enabled: true })
    for (const peer of clients) await peer.next('voice', m => m.id === client.self.id && m.enabled)
  }
  const offer = { description: { type: 'offer', sdp: 'v=0\r\n' } }
  a.send({ type: 'signal', to: b.self.id, from: observer.self.id, data: offer })
  const signal = await b.next('signal')
  assert.equal(signal.from, a.self.id)
  assert.deepEqual(signal.data, offer)

  const rotated = await east({ token: a.welcome.token, rotate: true })
  assert.equal(rotated.welcome.resumed, true)
  assert.equal(rotated.welcome.rotated, true)
  assert.equal(rotated.self.id, a.self.id)
  assert.equal(rotated.self.voice, true)
  assert.deepEqual(rotated.welcome.players.map(p => p.id).sort(), [b.self.id, observer.self.id].sort())
  a.socket.terminate()
  const answer = { description: { type: 'answer', sdp: 'v=0\r\n' } }
  observer.send({ type: 'signal', to: a.self.id, data: answer })
  const reply = await rotated.next('signal')
  assert.equal(reply.from, observer.self.id)
  assert.deepEqual(reply.data, answer)
  // Wait for cross-server traffic after the handover before checking queues.
  rotated.send({ type: 'chat', text: 'Still here' })
  for (const client of [observer, b]) {
    await client.next('chat', m => m.id === a.self.id && m.text === 'Still here')
    assert.equal(client.messages.some(m => m.type === 'leave' && m.id === a.self.id), false)
    assert.equal(client.messages.some(m => m.type === 'signal'), false, 'Signal reached an unintended listener')
  }
})
