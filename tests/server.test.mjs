import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { attachMeadow } from '../server/meadow.mjs'
import { walkable } from '../server/terrain.mjs'

async function room(t, options) {
  const server = createServer()
  const meadow = attachMeadow(server, options)
  const sockets = new Set()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    for (const socket of sockets) socket.terminate()
    meadow.close()
    await new Promise(resolve => server.close(resolve))
  })
  const host = '127.0.0.1:' + server.address().port
  return async function visit({ token, handshake = true, ...options } = {}) {
    const socket = new WebSocket('ws://' + host + '/meadow', { origin: 'http://' + host, ...options })
    sockets.add(socket)
    const messages = []
    socket.on('message', raw => messages.push(JSON.parse(raw)))
    const closed = once(socket, 'close').catch(() => [])
    await once(socket, 'open')
    const send = event => socket.send(JSON.stringify(event))
    async function next(type, matches = () => true) {
      const deadline = Date.now() + 5000
      while (Date.now() < deadline) {
        const i = messages.findIndex(m => m.type === type && matches(m))
        if (i >= 0) return messages.splice(i, 1)[0]
        await wait(5)
      }
      assert.fail('Timed out waiting for ' + type + ', socket state ' + socket.readyState)
    }
    const client = { socket, send, closed, next, messages }
    if (handshake) {
      send({ type: 'hello', token })
      client.welcome = await next('welcome')
      client.self = client.welcome.self
    }
    return client
  }
}

const move = { type: 'move', x: .6, z: -.5, speed: 4, air: .7, yaw: 1.5 }

test('new rabbits see one another and share movement, landing, chat and reset', async t => {
  const visit = await room(t)
  const alice = await visit(), bob = await visit()
  assert.deepEqual([alice.self.x, alice.self.z], [0, 0])
  assert.deepEqual(alice.welcome.players, [])
  assert.equal(alice.welcome.resumed, false)
  assert.notEqual(alice.self.color, bob.self.color)
  assert.ok(Math.abs(bob.self.x) < 2.3 && bob.self.z < -2.5 && bob.self.z > -5.7)
  assert.deepEqual(bob.welcome.players, [alice.self])
  assert.deepEqual(await alice.next('join'), { type: 'join', player: bob.self })
  assert.equal('token' in bob.self, false)
  alice.send({ ...move, id: bob.self.id, name: 'Impostor' })
  const { type, ...pose } = move
  assert.deepEqual((await bob.next('moves')).players, [{ id: alice.self.id, ...pose }])
  assert.equal(alice.messages.some(m => m.type === 'moves'), false)
  const stop = (await bob.next('moves')).players[0]
  assert.equal(stop.air, 0)
  assert.equal(stop.speed, 0)
  alice.send({ type: 'chat', text: '  Hello\nthere 🌱 ', id: bob.self.id, name: 'Impostor' })
  const chat = await bob.next('chat')
  assert.deepEqual(await alice.next('chat'), chat)
  assert.equal(chat.text, 'Hello there 🌱')
  assert.equal(chat.name, alice.self.name)
  assert.equal(chat.id, alice.self.id)
  alice.send({ type: 'reset' })
  assert.deepEqual((await alice.next('position')).player, alice.self)
  assert.equal((await bob.next('moves')).players[0].x, 0)
})

test('occupied resets and returns choose a nearby spot without stacking rabbits', async t => {
  const visit = await room(t)
  const alice = await visit(), bob = await visit()
  bob.send({ type: 'reset' })
  const reset = (await bob.next('position')).player
  assert.ok(Math.abs(reset.x) >= 1.25 && Math.abs(reset.x) <= 1.5)
  assert.equal(reset.z, 0)
  assert.ok(walkable(reset.x, reset.z))
  assert.equal((await alice.next('moves')).players[0].x, reset.x)
  alice.send({ type: 'leave' })
  await bob.next('leave')
  bob.send({ type: 'reset' })
  assert.equal((await bob.next('position')).player.x, 0)
  const back = await visit({ token: alice.welcome.token })
  assert.equal(back.self.id, alice.self.id)
  assert.notEqual(back.self.x, 0)
  assert.equal(back.self.z, 0)
  assert.ok(walkable(back.self.x, back.self.z))
})

test('leave and broken sockets disappear immediately, tokens resume safely and expire', async t => {
  const visit = await room(t, { resumeMs: 800 })
  const alice = await visit(), bob = await visit()
  const token = alice.welcome.token
  alice.send(move)
  alice.send({ type: 'voice', enabled: true })
  await bob.next('voice')
  alice.send({ type: 'leave' })
  assert.equal((await bob.next('leave')).id, alice.self.id)
  assert.equal((await alice.closed)[0], 1000)
  const resumed = await visit({ token })
  assert.equal(resumed.welcome.resumed, true)
  assert.deepEqual(resumed.self, { ...alice.self, x: move.x, z: move.z, yaw: move.yaw })
  const replacement = await visit({ token })
  assert.equal((await resumed.closed)[0], 4001)
  assert.equal((await bob.next('leave')).id, alice.self.id)
  assert.deepEqual(replacement.self, resumed.self)
  assert.deepEqual(replacement.welcome.players, [bob.self])
  replacement.send({ type: 'ping' })
  await replacement.next('pong')
  replacement.socket.terminate()
  assert.equal((await bob.next('leave')).id, alice.self.id)
  await wait(850)
  const fresh = await visit({ token })
  assert.equal(fresh.welcome.resumed, false)
  assert.notEqual(fresh.self.id, alice.self.id)
  assert.deepEqual(fresh.welcome.players, [bob.self])
})

test('heartbeat removes an unresponsive connection while healthy clients stay online', async t => {
  const visit = await room(t, { heartbeatMs: 500 })
  const observer = await visit(), stale = await visit({ autoPong: false })
  assert.equal((await observer.next('leave')).id, stale.self.id)
  observer.send({ type: 'ping' })
  await observer.next('pong')
})

test('invalid frames, chat spam, cross-origin connections and impossible poses are rejected', async t => {
  const visit = await room(t)
  await assert.rejects(visit({ origin: 'https://different.example' }), /403/)
  const observer = await visit(), bad = await visit()
  bad.socket.send('{')
  await bad.next('error')
  for (const fields of [{ x: null }, { air: 99 }, { z: -500 }, { speed: -1 }, { yaw: 'x' }, { x: 20 }]) {
    bad.send({ ...move, ...fields })
    assert.deepEqual((await bad.next('position')).player, bad.self)
  }
  for (const text of [' ', 'a'.repeat(181), '\u200b', 'a', 'b', 'c']) bad.send({ type: 'chat', text })
  for (let i = 0; i < 4; i++) await bad.next('error')
  for (const text of ['a', 'b']) assert.equal((await observer.next('chat')).text, text)
  bad.socket.send('x'.repeat(25000))
  assert.equal((await bad.closed)[0], 1009)
  await observer.next('leave')
  assert.equal(observer.messages.some(m => ['moves', 'chat'].includes(m.type)), false)
  const binary = await visit()
  binary.socket.send(Buffer.from('hello'))
  assert.equal((await binary.closed)[0], 1003)
  const spam = await visit()
  for (let i = 0; i < 10; i++) spam.send({})
  assert.equal((await spam.closed)[0], 1008)
  assert.equal(walkable(-9, -17), false)
  assert.equal(walkable(-8.1, 1.1), false)
  assert.equal(walkable(27, -150), false)
  assert.equal(walkable(282, 0), false)
})

test('voice is opt-in, relays only valid signals to one listener and frees seats on exit', async t => {
  const visit = await room(t)
  const people = await Promise.all(Array.from({ length: 9 }, () => visit()))
  const [alice, bob, other] = people
  const offer = { description: { type: 'offer', sdp: 'v=0\r\n' } }
  const ice = { candidate: { candidate: 'candidate:example', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: null } }
  const signal = data => alice.send({ type: 'signal', from: other.self.id, to: bob.self.id, data })
  for (const person of people) {
    assert.equal(person.self.voice, false)
    person.send({ type: 'voice', enabled: true })
    const result = await person.next('voice', m => m.id === person.self.id)
    assert.equal(result.enabled, person !== people[8])
    if (person === alice) {
      signal(offer)
      alice.send({ type: 'ping' })
      await alice.next('pong')
    }
  }
  assert.match((await people[8].next('error')).message, /full/)
  signal({ description: { type: 'answer', sdp: 'x'.repeat(17000) } })
  signal({ candidate: { candidate: 'x'.repeat(2049) } })
  signal({ candidate: { candidate: 'x', sdpMLineIndex: -1 } })
  signal({ ...offer, hidden: 'private' })
  signal(ice)
  for (const data of [offer, ice]) {
    assert.deepEqual(await bob.next('signal'), { type: 'signal', from: alice.self.id, data })
  }
  bob.send({ type: 'voice', enabled: false })
  await alice.next('voice', m => m.id === bob.self.id && !m.enabled)
  signal(offer)
  alice.send({ type: 'chat', text: 'hello' })
  for (const person of people) {
    await person.next('chat')
    assert.equal(person.messages.some(m => m.type === 'signal'), false)
  }
  people[8].send({ type: 'voice', enabled: true })
  assert.equal((await people[8].next('voice', m => m.id === people[8].self.id)).enabled, true)
})

test('a full meadow has unique safe spawns, stable names and a bounded player count', async t => {
  const visit = await room(t)
  const clients = await Promise.all(Array.from({ length: 64 }, () => visit()))
  const players = clients.map(c => c.self)
  assert.equal(new Set(players.map(p => p.name)).size, 64)
  assert.equal(new Set(players.map(p => p.id)).size, 64)
  for (const p of players) {
    assert.ok(walkable(p.x, p.z))
    for (const q of players) if (q !== p) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 1.25)
  }
  const extra = await visit({ handshake: false })
  extra.send({ type: 'hello' })
  assert.match((await extra.next('error')).message, /full/)
  assert.equal((await extra.closed)[0], 1013)
  clients[0].socket.close()
  await clients[1].next('leave')
  const next = await visit()
  assert.equal(next.welcome.players.length, 63)
  assert.equal(players.some(p => p.name === next.self.name), false)
})
