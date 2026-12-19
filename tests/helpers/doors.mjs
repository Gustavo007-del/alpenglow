import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { cabins } from '../../src/world.js'

// Approach the first cabin from the ridge under normal movement limits.
export async function checkDoor(a,b,visit){
  const [x,z,angle]=cabins[0]
  const move=(d,k=1)=>a.send({type:'move',x:(x+d*Math.sin(angle))*k,z:(z+d*Math.cos(angle))*k,yaw:angle,speed:0,air:0})
  const door={type:'door',cabin:0,open:true}
  a.send({type:'reset'})
  assert.equal((await a.next('position')).player.x,0)
  a.send(door)
  await a.next('door-error')
  for(let i=1;i<=8;i++){
    move(4.6,i/8)
    await wait(235)
  }
  await b.next('moves',e=>e.players.some(p=>p.id===a.self.id && p.z< -12.4))
  // A single packet cannot teleport across a closed door.
  move(2)
  assert.ok((await a.next('position')).player.z> -13)
  a.send(door)
  assert.equal((await a.next('door')).open,true)
  assert.equal((await b.next('door')).open,true)
  const late=await visit()
  assert.equal(late.welcome.doors.find(d=>d.cabin===0).open,true)
  move(3.15)
  await wait(720)
  a.send({...door,open:false})
  assert.match((await a.next('door-error')).message,/doorway/)
  move(1.8)
  await wait(210)
  a.send({...door,open:false})
  assert.equal((await a.next('door')).open,false)
  assert.equal((await b.next('door')).open,false)
  assert.equal((await late.next('door')).open,false)
  move(4.6)
  assert.ok((await a.next('position')).player.z< -15)
  await wait(720)
  a.send(door)
  assert.equal((await b.next('door')).open,true)
  move(4.6)
  await b.next('moves',e=>e.players.some(p=>p.id===a.self.id && p.z> -13 && p.z< -12.5))
}
