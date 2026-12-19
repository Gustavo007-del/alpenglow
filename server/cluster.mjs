import { createHash, randomBytes } from 'node:crypto'
import { Client } from 'pg'
import { spawn, walkable } from './terrain.mjs'
import {voiceEvent} from './voice.mjs'
import {castVine,bindVine} from './vines.mjs'
import {changeDoor} from './doors.mjs'
import {board,reserve,interruptRide} from './zipline.mjs'
import {abandonBoat,boatCommand,moored} from '../src/boat-motion.js'

const hash = value => createHash('sha256').update(value).digest('hex')
const key = () => randomBytes(24).toString('base64url')
const active = "connected AND touched > now() - interval '22 seconds'"

// One unpooled PostgreSQL session per active worker. LISTEN requires a stable
// connection. Only presence is stored. Chat and WebRTC signaling are transient.
export function sharedRoom({ databaseUrl, room, receive, failed }) {
  const channel = 'meadow_' + hash(room).slice(0,32)
  const source = key()
  const url = new URL(databaseUrl)
  if (url.searchParams.get('sslmode') === 'require') url.searchParams.set('sslmode','verify-full')
  let db, serial = Promise.resolve(), idle
  const parts = new Map()

  function notification({payload}) {
    let packet = JSON.parse(payload)
    if (packet.source === source) return
    if (packet.chunk) {
      const pieces = parts.get(packet.key) || []
      pieces.push(packet.chunk)
      if (!packet.last) {
        parts.set(packet.key, pieces)
        return
      }
      parts.delete(packet.key)
      packet = JSON.parse(Buffer.from(pieces.join(''), 'base64').toString())
    }
    receive(packet.event)
  }

  function broken(client, error) {
    if (client !== db) return
    db = null
    parts.clear()
    console.warn('Meadow database disconnected',error?.code || 'closed')
    client.end().catch(()=>{})
    failed()
  }

  async function connect() {
    const client = db = new Client({
      connectionString: url.href, connectionTimeoutMillis: 8000, query_timeout: 8000,
      keepAlive: true, application_name: 'Alpenglow'
    })
    client.on('error', error => broken(client,error))
    client.on('end', () => broken(client))
    client.on('notification',notification)
    await client.connect()
    // Multiple cold starts can run concurrently against a new branch.
    await client.query(`
      BEGIN;
      SELECT pg_advisory_xact_lock(hashtext('alpenglow_init_v1'));
      CREATE TABLE IF NOT EXISTS alpenglow_presence (
        room text NOT NULL, id text NOT NULL, ticket text NOT NULL, owner text NOT NULL,
        player jsonb NOT NULL, connected boolean NOT NULL, touched timestamptz NOT NULL,
        PRIMARY KEY (room, id)
      );
      CREATE TABLE IF NOT EXISTS alpenglow_doors (
        room text NOT NULL, cabin integer NOT NULL, state jsonb NOT NULL, PRIMARY KEY(room,cabin)
      );
      CREATE TABLE IF NOT EXISTS alpenglow_boats (room text PRIMARY KEY, state jsonb NOT NULL);
      LISTEN ${channel};
      COMMIT`)
  }

  // Never interleave transactions on one client. A broken listener is treated
  // as a lost transport so browsers rejoin from an authoritative snapshot.
  function run(task) {
    clearTimeout(idle)
    const result = serial.then(async () => {
      if (!db) await connect()
      return task(db)
    })
    serial = result.catch(error => { if (db) broken(db,error) })
    return result
  }

  async function notify(client,event) {
    const payload = JSON.stringify({source,event})
    if (Buffer.byteLength(payload) < 7900)
      return client.query('SELECT pg_notify($1,$2)',[channel,payload])
    // PostgreSQL limits one notification to 8 kB. Large SDP offers are
    // delivered as ordered pieces, never persisted in a table.
    const encoded = Buffer.from(payload).toString('base64')
    const id = key(), chunks = []
    for (let i=0; i<encoded.length; i+=7200) chunks.push(JSON.stringify({
      source,key:id,chunk:encoded.slice(i,i+7200),last:i+7200>=encoded.length
    }))
    await client.query('SELECT pg_notify($1,msg) FROM unnest($2::text[]) AS msg',[channel,chunks])
  }

  async function transaction(client,task){
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[channel])
    const result = await task(client)
    await client.query('COMMIT')
    return result
  }
  const locked = task => run(client=>transaction(client,task))

  async function readBoat(client){
    const {rows}=await client.query('SELECT state FROM alpenglow_boats WHERE room=$1 FOR UPDATE',[room])
    return rows[0]?.state ?? moored()
  }
  async function saveBoat(client,event){
    await client.query(`INSERT INTO alpenglow_boats(room,state) VALUES ($1,$2)
      ON CONFLICT(room) DO UPDATE SET state=excluded.state`,[room,event.boat])
    await notify(client,event)
    return event
  }
  async function dropSeats(client,ids){
    const event=abandonBoat(await readBoat(client),ids)
    if(!event)return
    await saveBoat(client,event)
    receive(event)
  }

  async function expire(client,checking=false) {
    const gone = await client.query(`UPDATE alpenglow_presence SET connected=false
      WHERE room=$1 AND connected AND NOT (${active}) RETURNING id,player ? 'aboard' AS aboard`,[room])
    const seats=gone.rows.filter(r=>r.aboard).map(r=>r.id)
    if(seats.length){
      if(checking)await transaction(client,async db=>{
        const live=await db.query('SELECT id FROM alpenglow_presence WHERE room=$1 AND connected',[room])
        await dropSeats(db,seats.filter(id=>!live.rows.some(p=>p.id===id)))
      })
      else await dropSeats(client,seats)
    }
    for (const {id} of gone.rows) {
      await notify(client,{type:'leave',id})
      receive({type:'leave',id})
    }
    await client.query(`DELETE FROM alpenglow_presence
      WHERE room=$1 AND NOT connected AND touched < now() - interval '90 seconds'`,[room])
  }

  function join(token, rotate, create, capacity, identity) {
    return locked(async client => {
      await expire(client)
      const {rows} = await client.query(`SELECT player,ticket,connected FROM alpenglow_presence
        WHERE room=$1 ORDER BY connected DESC,touched DESC LIMIT 512`,[room])
      const digest = typeof token === 'string' && token.length === 32 ? hash(token) : null
      const saved = rows.find(row => row.player.id === identity.id)
      if(saved?.connected && saved.ticket!==digest) return {occupied:true}
      const rotated = !!(rotate && saved?.connected)
      if (rotate && !rotated) return {rejected:true}
      const online = new Map(rows.filter(r=>r.connected && r !== saved).map(r=>[r.player.id,r]))
      if (online.size >= capacity) return {full:true}
      const player = saved ? saved.player : create(online,identity)
      if(!rotated)delete player.aboard
      let boat=await readBoat(client)
      const stale=boat.seats.filter(id=>id && !online.has(id) && !(rotated && player.id===id))
      if(stale.length){
        const event=abandonBoat(boat,stale)
        await saveBoat(client,event)
        receive(event)
        boat=event.boat
      }
      if (!rotated) delete player.vine
      if (!rotated || player.ride?.until<=Date.now()) interruptRide(player)
      if (saved && !rotated) Object.assign(player,spawn(online,player),{speed:0,air:0,voice:false})
      if (!saved || saved.ticket!==digest) token = key()
      const owner = key()
      await client.query(`INSERT INTO alpenglow_presence(room,id,ticket,owner,player,connected,touched)
        VALUES ($1,$2,$3,$4,$5,true,now()) ON CONFLICT (room,id) DO UPDATE SET
        ticket=excluded.ticket, owner=excluded.owner, player=excluded.player, connected=true, touched=now()`,
        [room,player.id,hash(token),owner,player])
      const claim = {type:'claim',player,rotated,replacing:!!saved?.connected,owner}
      await notify(client,claim)
      const doors=await client.query('SELECT state FROM alpenglow_doors WHERE room=$1',[room])
      return {player,token,owner,claim,rotated,boat,doors:doors.rows.map(r=>r.state),resumed:!!saved,players:[...online.values()].map(r=>r.player)}
    })
  }

  function leave({player,owner}) {
    return locked(async client => {
      const result = await client.query(`UPDATE alpenglow_presence SET connected=false,touched=now(),
        player=(player - 'ride') || ($4::jsonb - 'vineReady' - 'vine')
        WHERE room=$1 AND id=$2 AND owner=$3 AND connected RETURNING player ? 'aboard' AS aboard`,[room,player.id,owner,player])
      if (!result.rowCount) return
      if(result.rows[0].aboard)await dropSeats(client,[player.id])
      await notify(client,{type:'leave',id:player.id})
    })
  }

  // Serialize seat changes with joins, expiring presences and vine casts.
  function boatAction({owner,player},msg){
    return locked(async client=>{
      const state=await readBoat(client)
      const {rows}=await client.query(`SELECT player FROM alpenglow_presence
        WHERE room=$1 AND owner=$2 AND ${active} FOR UPDATE`,[room,owner])
      const actor=rows[0]?.player
      if(actor)Object.assign(actor,{x:player.x,z:player.z,yaw:player.yaw,air:player.air})
      const event=boatCommand(state,actor,msg,Date.now(),walkable)
      if(event.error)return event
      if(event.action!=='call'){
        if(event.exit)delete actor.aboard
        else actor.aboard=true
        Object.assign(actor,{speed:0,air:0},event.exit)
        await client.query('UPDATE alpenglow_presence SET player=$3 WHERE room=$1 AND owner=$2',[room,owner,actor])
      }
      return saveBoat(client,event)
    })
  }

  // Continuous input costs one round trip. A concurrent seat change or a
  // superseded socket invalidates this tick instead of overwriting the crew.
  function steer({owner,player},state,msg){
    return run(async client=>{
      const event=boatCommand(state,player,msg,Date.now(),walkable)
      if(event.error)return event
      const result=await client.query(`WITH changed AS (
        UPDATE alpenglow_boats SET state=$2 WHERE room=$1 AND (state->>'rev')::bigint=$3
        AND state->'seats'->>0=$4 AND EXISTS (SELECT 1 FROM alpenglow_presence
          WHERE room=$1 AND id=$4 AND owner=$5 AND ${active}) RETURNING room
        ) SELECT pg_notify($6,$7) FROM changed`,
        [room,event.boat,state.rev,player.id,owner,channel,JSON.stringify({source,event})])
      return result.rowCount?event:null
    })
  }

  function zipline({owner,player}){
    return locked(async client=>{
      const {rows}=await client.query(`SELECT player,owner FROM alpenglow_presence
        WHERE room=$1 AND ${active} AND (owner=$2 OR player ? 'ride') FOR UPDATE`,[room,owner])
      const actor=rows.find(r=>r.owner===owner)?.player
      // The authenticated worker may be one movement batch ahead of SQL.
      if(actor)Object.assign(actor,{x:player.x,z:player.z,yaw:player.yaw,air:player.air})
      const event=board(actor,rows.map(r=>r.player))
      if(event.error)return event
      reserve(actor,event.ride)
      await client.query('UPDATE alpenglow_presence SET player=$3 WHERE room=$1 AND owner=$2',[room,owner,actor])
      await notify(client,event)
      return event
    })
  }

  function door({owner},cabin,open){
    return locked(async client=>{
      const previous=await client.query('SELECT state FROM alpenglow_doors WHERE room=$1 AND cabin=$2',[room,cabin])
      const {rows}=await client.query(`SELECT owner,player FROM alpenglow_presence WHERE room=$1 AND ${active} FOR UPDATE`,[room])
      const event=changeDoor(rows.find(r=>r.owner===owner)?.player,rows.map(r=>r.player),cabin,open,previous.rows[0]?.state)
      if(event.error)return event
      await client.query(`INSERT INTO alpenglow_doors(room,cabin,state) VALUES($1,$2,$3)
        ON CONFLICT(room,cabin) DO UPDATE SET state=excluded.state`,[room,cabin,event])
      await notify(client,event)
      return event
    })
  }

  function vine({player,owner},target,doors) {
    return locked(async client=>{
      // Serialize competing casts with joins and lock the two latest poses.
      const {rows}=await client.query(`SELECT player,owner FROM alpenglow_presence
        WHERE room=$1 AND ${active} AND id IN ($2,$3) FOR UPDATE`,[room,player.id,target])
      const actor=rows.find(r=>r.owner===owner)?.player
      const victim=rows.find(r=>r.player.id===target)?.player
      const event=castVine(actor,victim,doors)
      if(event.error)return event
      actor.vineReady=event.ready
      bindVine(victim,event.vine)
      await client.query(`UPDATE alpenglow_presence SET player=CASE WHEN id=$2 THEN $4::jsonb ELSE $5::jsonb END
        WHERE room=$1 AND id IN ($2,$3)`,[room,player.id,target,actor,victim])
      await notify(client,event)
      return event
    })
  }

  function voice({player,owner},enabled,scope) {
    return locked(async client => {
      const {rowCount} = await client.query(`UPDATE alpenglow_presence SET player=jsonb_set(player,'{voice}',$4::jsonb)
        WHERE room=$1 AND id=$2 AND owner=$3 AND connected AND
        ($4::jsonb='false'::jsonb OR (SELECT count(*) FROM alpenglow_presence
          WHERE room=$1 AND ${active} AND player->'voice'=$4::jsonb AND id<>$2)<8)`,
        [room,player.id,owner,JSON.stringify(enabled && scope)])
      if (rowCount) await notify(client,voiceEvent(player.id,enabled,scope))
      return !!rowCount
    })
  }

  function heartbeat(peers) {
    return run(async client => {
      const {rows} = await client.query(`UPDATE alpenglow_presence SET touched=now()
        WHERE room=$1 AND owner=ANY($2::text[]) AND connected RETURNING owner`,
        [room,peers.map(p=>p.owner)])
      const current = new Set(rows.map(row=>row.owner))
      for (const p of peers) if (!current.has(p.owner)) p.socket?.close(4001,'Reconnected')
      await expire(client,true)
    })
  }

  // Coalesce motion under backpressure and never replay an old owner's poses
  // after a rollover. The SQL statement both checkpoints and publishes a batch.
  const pending = new Map()
  let sending = false
  function move(players) {
    for (const {owner,pose} of players) pending.set(owner,pose)
    if (sending || !pending.size) return
    sending = true
    const batch = [...pending].slice(0,32).map(([owner,pose])=>({owner,pose}))
    for (const {owner} of batch) pending.delete(owner)
    run(client => client.query(`WITH moved AS (
      UPDATE alpenglow_presence AS p SET player=p.player || m.pose, touched=now()
      FROM jsonb_to_recordset($2::jsonb) AS m(owner text,pose jsonb)
      WHERE p.room=$1 AND p.owner=m.owner AND p.connected
        AND NOT (p.player ? 'aboard')
        AND COALESCE((p.player->'vine'->>'until')::bigint,0)<=extract(epoch FROM now())*1000
        AND COALESCE((p.player->'ride'->>'until')::bigint,0)<=extract(epoch FROM now())*1000
      RETURNING m.pose
    ) SELECT pg_notify($3,json_build_object('source',$4::text,'event',
        json_build_object('type','moves','players',json_agg(pose)))::text)
      FROM moved HAVING count(*)>0`,[room,JSON.stringify(batch),channel,source]))
      .then(()=>{sending=false;move([])},()=>{sending=false;pending.clear()})
  }

  function close() {
    clearTimeout(idle)
    serial = serial.then(async () => {
      const old = db
      db = null
      parts.clear()
      if (old) await old.end().catch(()=>{})
    })
    return serial
  }

  return {
    join,leave,heartbeat,move,voice,vine,door,zipline,boatAction,steer,close,
    publish:event=>run(client=>notify(client,event)),
    pause:()=>{ clearTimeout(idle);idle=setTimeout(close,2000);idle.unref() }
  }
}
