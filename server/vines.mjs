import { walkable } from './terrain.mjs'

// The pose and both deadlines belong to the server. The same decision runs
// inside the shared room transaction and in a single-process meadow.
export function castVine(actor, target, doors) {
  const now=Date.now()
  if (!actor || !target || actor.id === target.id) return {error:'Choose another rabbit nearby.'}
  if(actor.aboard || target.aboard)return {error:'Vines only work on land.'}
  if (actor.ride?.until>now || target.ride?.until>now)return {error:'Wait until the ride is over.'}
  if (actor.vineReady > now || actor.vine?.until > now) return {error:'Your vines are resting.'}
  if (target.vine?.until + 6000 > now) return {error:'That rabbit is protected.'}
  const {x,z,yaw} = target
  const dx=x-actor.x, dz=z-actor.z
  const distance=Math.hypot(dx,dz)
  if (distance>8 || target.air || actor.air) return {error:'Both rabbits must be on the ground within 8 m.'}
  for (let step=.25;step<distance;step+=.25) {
    if (!walkable(actor.x+dx*step/distance,actor.z+dz*step/distance,doors))
      return {error:'Find a clear path to the other rabbit.'}
  }
  // Pin the feet during the initial half-second of growth, then hold for 3 s.
  const vine={by:actor.id,x,z,yaw,start:now,until:now+3550}
  return {type:'vine',id:target.id,vine,ready:now+12000}
}

export function bindVine(player,vine) {
  const {x,z,yaw}=vine
  Object.assign(player,{x,z,yaw,speed:0,air:0,vine})
}
