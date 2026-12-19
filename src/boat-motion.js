import {clamp,height} from './world.js'
import {dock,berth,dockExit,onDock} from './dock.js'

// Seat zero is the helm. Coordinates use the GLB's local axes (bow along -Z).
export const seats=[[-.39,.64],[.39,.64],[-.36,-.62],[.36,-.62]]
export const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
export function moored(now=0){
  return {...berth,speed:0,turn:0,gas:0,steer:0,until:0,at:now,rev:0,seats:seats.map(()=>null)}
}

// Sample a swept hull along its keel, including stern gear. The height field
// is the same interpolated mesh used by the shore and the walking controller.
export function afloat(x,z,yaw){
  const s=Math.sin(yaw),c=Math.cos(yaw)
  for(let i=-3;i<=3;i++){
    const u=i*.72,r=i===-3?.38:i===3?.61:.99
    const px=x+s*u,pz=z+c*u
    const dx=Math.max(0,Math.abs(px-dock.x)-1.36),dz=Math.max(0,Math.abs(pz-dock.z+dock.length/2)-dock.length/2)
    if(dx*dx+dz*dz<r*r || height(px,pz)>-.47 ||
       height(px+r*c,pz-r*s)>-.24 || height(px-r*c,pz+r*s)>-.24)return false
  }
  return true
}

// A short input lease prevents stuck throttles on lost or suspended tabs.
// Both peers and authority integrate the same bounded server-time steps.
// No idle timer or per-seat movement messages are needed.
export function advance(b,now){
  now=Math.max(b.at,now)
  while(b.at<now){
    const powered=b.at<b.until
    if(!powered && !b.speed && !b.turn)break
    const ms=Math.min(1000/30,now-b.at, powered?b.until-b.at:Infinity)
    const dt=ms/1000
    b.at+=ms
    const gas=powered?b.gas:0, steer=powered?b.steer:0
    const target=gas*(gas>0?7.2:3.1)
    const response=gas*b.speed<0 ? 2.1 : gas ? .69 : 1.24
    b.speed+=(target-b.speed)*(1-Math.exp(-dt*response))
    const rudder=-steer*Math.tanh(b.speed*.74)*(.97-.037*Math.abs(b.speed))
    b.turn+=(rudder-b.turn)*(1-Math.exp(-dt*4.4))
    if(Math.abs(b.turn)<.001)b.turn=0
    if(Math.abs(b.speed)<.012)b.speed=0
    const yaw=b.yaw+dt*b.turn
    const x=b.x-Math.sin(yaw)*dt*b.speed,z=b.z-Math.cos(yaw)*dt*b.speed
    if(afloat(x,z,yaw)){
      b.x=x;b.z=z;b.yaw=yaw
    }else if(afloat(b.x-Math.sin(b.yaw)*dt*b.speed,b.z-Math.cos(b.yaw)*dt*b.speed,b.yaw)){
      b.x-=Math.sin(b.yaw)*dt*b.speed
      b.z-=Math.cos(b.yaw)*dt*b.speed
      b.turn=0
    }else{
      b.speed=b.turn=0
      b.until=b.at
    }
  }
  b.at=now
  return b
}

export function canBoardBoat(p,b){
  return distance(p,b)<=(onDock(p.x,p.z)?3.85:4.65) && Math.abs(b.speed)<1
}
export function canCall(p,b){
  return onDock(p.x,p.z) && p.z<dock.z-4 && !b.seats.some(Boolean) && distance(berth,b)>1
}
export function safeExit(b,index,clear){
  if(distance(b,berth)<4.6 || height(b.x,b.z)<-3.5)return dockExit(index)
  // Find the nearest dry, clear bank. Open water has a dock return instead.
  for(let r=1.4;r<=4.8;r+=.25){
    for(let j=0;j<32;j++){
      const yaw=(j+index*3)*Math.PI/16
      const x=b.x-r*Math.sin(yaw),z=b.z-r*Math.cos(yaw)
      if(height(x,z)>.12 && clear(x,z))return {x,z,yaw,speed:0,air:0}
    }
  }
  return dockExit(index)
}

export function release(b,id){
  const i=b.seats.indexOf(id)
  if(i<0)return
  b.seats[i]=null
  if(!i)b.gas=b.steer=b.until=0
}

export function boatCommand(state,p,msg,now,clear){
  if(!p)return {error:'Rejoin the meadow'}
  const {action,gas,steer}=msg
  const b=advance({...state,seats:state.seats.slice()},now)
  const i=b.seats.indexOf(p.id)
  let exit
  if(action==='steer'){
    if(i!==0)return {error:'Only the driver can steer'}
    if(![gas,steer].every(v=>Number.isFinite(v)&&Math.abs(v)<=1))return {error:'Invalid controls'}
    b.gas=gas;b.steer=steer;b.until=b.at+750
  }else if(action==='leave'){
    if(i<0)return {error:'Already ashore'}
    exit=safeExit(b,i,clear)
    release(b,p.id)
  }else{
    if(p.air || p.vine?.until>now || p.ride?.until>now)return {error:'Wait until you are free to board'}
    if(action==='call'){
      if(!canCall(p,b))return {error:'The boat is unavailable'}
      Object.assign(b,moored(now))
    }else{
      if(action!=='board' && action!=='drive')return {error:'Unknown boat action'}
      if(i<0 && !canBoardBoat(p,b))return {error:'Move closer to the stopped boat'}
      if(action==='drive'){
        if(b.seats[0])return {error:'The helm is occupied'}
        release(b,p.id)
        b.seats[0]=p.id
      }else{
        if(i>=0)return {error:'Already aboard'}
        const slot=b.seats.indexOf(null,1)
        if(slot<0)return {error:'Passenger seats are full'}
        b.seats[slot]=p.id
      }
    }
  }
  b.rev=state.rev+1
  return {type:'boat',boat:b,id:p.id,action,exit}
}

export function abandonBoat(state,ids,now=Date.now()){
  if(!state.seats.some(id=>id && ids.includes(id)))return
  const boat=advance({...state,seats:state.seats.slice()},now)
  for(const id of ids)release(boat,id)
  boat.rev++
  return {type:'boat',boat,action:'release'}
}
