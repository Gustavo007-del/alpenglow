import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {WebSocket} from 'ws'
import {accounts} from '../server/accounts.mjs'
import {attachMeadow} from '../server/meadow.mjs'

test('register, authenticate, restore profile and reject duplicate or unauthenticated rabbits',async t=>{
  const auth=accounts({filename:':memory:',url:process.env.MEADOW_TEST_DATABASE_URL,secure:false})
  const server=createServer(auth.handle)
  const meadow=attachMeadow(server,auth)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  t.after(async()=>{meadow.close();server.close();await auth.close()})
  const post=(body,cookie='')=>fetch(base,{method:'POST',headers:{origin:base,'Content-Type':'application/json',cookie},body:JSON.stringify(body)})
  const user={username:'qa_'+randomBytes(7).toString('hex'),name:'Fern',password:'x',action:'register'}
  assert.equal((await post({...user,password:''})).status,400)
  const result=await post(user)
  assert.equal(result.status,200)
  const {player}=await result.json()
  assert.equal(player.name,'Fern')
  assert.deepEqual([player.level,player.xp,player.unlockedItems,player.progression],[1,0,[],{}])
  assert.equal((await post({...user,username:user.username.toUpperCase()})).status,409)
  assert.equal((await post({...user,action:'login',password:'y'})).status,401)
  const cookie=result.headers.get('set-cookie').split(';')[0]
  assert.match(result.headers.get('set-cookie'),/HttpOnly/)
  const session=async()=> (await (await fetch(base,{headers:{cookie}})).json()).player
  assert.deepEqual(await session(),player)
  async function open(value){
    const socket=new WebSocket(base.replace('http','ws')+'/meadow',{origin:base,headers:{cookie:value}})
    await once(socket,'open')
    socket.send(JSON.stringify({type:'hello',id:'fake',name:'Fake'}))
    return socket
  }
  assert.equal((await once(await open(''),'close'))[0],4401)
  const first=await open(cookie)
  const welcome=JSON.parse((await once(first,'message'))[0])
  assert.equal(welcome.self.id,player.id)
  assert.equal(welcome.self.name,player.name)
  assert.equal(welcome.self.username,user.username)
  assert.equal((await once(await open(cookie),'close'))[0],4409)
  first.close()
  await once(first,'close')
  assert.equal((await post({action:'logout'},cookie)).status,200)
  assert.equal(await session(),null)
  assert.equal((await once(await open(cookie),'close'))[0],4401)
  const login=await post({...user,action:'login'})
  const restored=(await login.json()).player
  assert.deepEqual({...restored,lastLogin:player.lastLogin},player)
  await post({action:'logout'},login.headers.get('set-cookie').split(';')[0])
})
