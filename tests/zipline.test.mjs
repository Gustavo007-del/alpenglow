import test from 'node:test'
import assert from 'node:assert/strict'
import { board,interruptRide,reserve } from '../server/zipline.mjs'
import { prepareTerrain, walkable } from '../server/terrain.mjs'
import { height,generateTrees,cabins,floorHeight } from '../src/world.js'
import { launch,landing,span,heading,cableY,hang,canBoard,platformPoint,sampleRide,rideState,duration,exitPose } from '../src/zipline-path.js'

test('the deck approaches are walkable and the span clears both shores and the forest',()=>{
  prepareTerrain()
  for(const st of [launch,landing]){
    for(let j=0;j<=60;j++){
      const {x,z}=platformPoint(st,0,j*.09)
      assert.ok(walkable(x,z))
      if(j<20)assert.ok(Math.abs(floorHeight(x,z)-st.y)<.001)
    }
    const rail=platformPoint(st,2,0)
    assert.ok(!walkable(rail.x,rail.z))
  }
  let water=0
  const ride=rideState({...launch,yaw:heading},0)
  for(let i=0;i<=1000;i++){
    const t=i/1000
    if(height(launch.x-41*t,launch.z-225*t)<0)water+=span/1000
    const p=sampleRide(ride,duration*t)
    assert.ok(p.y>height(p.x,p.z))
    if(p.weight===1){
      assert.ok(Math.abs(Math.hypot(p.cx-p.x,p.cy-p.y+.013,p.cz-p.z)-hang)<1e-6)
      assert.ok(Math.abs(p.cy-cableY(p.t))<=.066)
    }
  }
  assert.ok(water>120)
  for(const p of [...generateTrees(),...cabins.map(([x,z])=>({x,z,y:height(x,z),h:5}))]){
    const dx=p.x-launch.x,dz=p.z-launch.z
    const t=-(dx*Math.sin(heading)+dz*Math.cos(heading))/span
    if(t<0||t>1 || p.y+p.h<cableY(t)-2)continue
    assert.ok(Math.abs(dx*Math.cos(heading)-dz*Math.sin(heading))>p.h*.24+2)
  }
})

test('boarding requires a free grounded rabbit and an available cable, with a smooth bounded ride',()=>{
  const user={id:'a',...platformPoint(launch,.48,1.6),yaw:2,air:0}
  assert.ok(canBoard(user.x,user.z))
  for(const diff of [{...landing},{x:0,z:0},{air:.2},{vine:{until:5000}}]){
    assert.ok(board({...user,...diff},[],1000).error)
  }
  const {ride}=board(user,[],1000)
  assert.ok(board(user,[{ride}],ride.until-1).error)
  assert.ok(board(user,[{ride}],ride.until).ride)
  const first=sampleRide(ride,0),last=sampleRide(ride,ride.until+1000)
  assert.equal(first.x,user.x)
  assert.equal(last.z,exitPose.z)
  assert.equal(last.x,exitPose.x)
  prepareTerrain()
  assert.ok(walkable(last.x,last.z))
  for(const fraction of [.25,.85]){
    const interrupted={...user}
    reserve(interrupted,ride)
    interruptRide(interrupted,ride.start+duration*fraction)
    assert.equal(interrupted.ride,undefined)
    assert.equal(interrupted.x,fraction<.5?launch.x:exitPose.x)
    assert.ok(walkable(interrupted.x,interrupted.z))
  }
  let prev=first
  for(let i=0;i<=duration;i+=20){
    const p=sampleRide(ride,i+ride.start)
    assert.ok(p.t>=prev.t && p.t<=1)
    assert.ok(Math.hypot(p.x-prev.x,p.y-prev.y,p.z-prev.z)<.3)
    prev=p
  }
})
