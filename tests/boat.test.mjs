import assert from 'node:assert/strict'
import test from 'node:test'
import {prepareTerrain,walkable} from '../server/terrain.mjs'
import {castVine} from '../server/vines.mjs'
import {floorHeight,height} from '../src/world.js'
import {dock,berth,dockExit,onDock} from '../src/dock.js'
import {advance,afloat,moored,boatCommand,abandonBoat,safeExit} from '../src/boat-motion.js'

prepareTerrain()
const actor=id=>({id,...dockExit()})
const command=(b,id,action,now=1000,params={})=>boatCommand(b,actor(id),{action,...params},now,walkable)
test('the dock joins the dry bank and boarding cannot exceed four unique seats',()=>{
  assert.ok(Math.abs(dock.y-height(dock.x,dock.z))<.18)
  for(let i=0;i<99;i++){
    const z=dock.z-i/10
    assert.ok(walkable(dock.x,z))
    assert.equal(floorHeight(dock.x,z),dock.y)
  }
  assert.ok(!walkable(dock.x+1.12,dock.z-2))
  assert.ok(!walkable(dock.x,dock.z-10.6))
  assert.ok(afloat(berth.x,berth.z,0))
  let b=moored()
  for(const extra of [{x:100},{air:1},{vine:{until:1200}},{ride:{until:1700}}])
    assert.ok(boatCommand(b,{...actor('a'),...extra},{action:'drive'},1000,walkable).error)
  for(const id of ['a','b','c'])b=command(b,id,'board').boat
  assert.ok(command(b,'d','board').error)
  b=command(b,'d','drive').boat
  assert.deepEqual(b.seats,['d','a','b','c'])
  assert.ok(command(b,'a','drive').error)
  assert.ok(command(b,'d','board').error)
  assert.ok(command(b,'e','call').error)
  assert.ok(command(b,'c','steer',1000,{gas:1,steer:1}).error)
  for(const gas of [null,-2,1.1,NaN,Infinity])assert.ok(command(b,'d','steer',1000,{gas,steer:0}).error)
  assert.ok(castVine(actor('a'),{...actor('b'),aboard:true},[]).error)
  b=abandonBoat(b,['d','b'],1100).boat
  b=command(b,'a','drive',1200).boat
  assert.deepEqual(b.seats,['a',null,null,'c'])
  const out=command(b,'c','leave',1300)
  assert.ok(walkable(out.exit.x,out.exit.z))
  assert.equal(out.boat.seats[0],'a')
})

test('bounded steering, lease timeout, shoal clearance, shore exit and empty recall',()=>{
  let b=command(moored(),'d','drive').boat
  const push=(gas,steer=0)=>{
    b=command(b,'d','steer',b.at+200,{gas,steer}).boat
    assert.ok(b.speed<=7.2 && b.speed>=-3.1 && afloat(b.x,b.z,b.yaw))
  }
  push(1)
  push(1)
  assert.ok(b.speed>0 && b.speed<1.5)
  const stale=advance({...b},b.at+30000)
  assert.equal(stale.speed,0)
  assert.ok(stale.z>berth.z-10)
  for(let i=0;i<125;i++)push(1)
  assert.ok(b.z< -200 && b.speed===0)
  const shore=safeExit(b,0,walkable)
  assert.ok(shore.z< -200 && walkable(shore.x,shore.z))
  for(let i=0;i<25;i++)push(-1)
  assert.ok(b.speed< -2.8)
  for(let i=0;i<5;i++)push(-1,1)
  assert.ok(b.yaw>0)
  const out=command(b,'d','leave',b.at)
  assert.ok(onDock(out.exit.x,out.exit.z))
  const reset=command(out.boat,'e','call',b.at)
  assert.equal(reset.boat.z,berth.z)
  assert.equal(reset.boat.speed,0)
})
