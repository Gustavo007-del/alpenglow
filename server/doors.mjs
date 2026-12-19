import {cabins,nearDoor,doorBlocked,insideCabin} from '../src/world.js'
import {stationBarrier} from '../src/zipline-path.js'
import {dockBarrier} from '../src/dock.js'
import {shopWall} from '../src/shop-site.js'

export function changeDoor(actor,players,cabin,open,previous){
  if(!actor || !Number.isInteger(cabin) || !cabins[cabin] || typeof open!=='boolean' ||
    !nearDoor(cabin,actor.x,actor.z))return {error:'Move closer to the door'}
  const at=Date.now()
  if(actor.vine?.until>at)return {error:'Wait for the vines to release'}
  if(open===!!previous?.open || at-previous?.at<650)return {error:'The door has just moved'}
  if(players.some(p=>doorBlocked(cabin,p.x,p.z,open)))
    return {error:open?'Step clear of the swinging panels':'A rabbit is in the doorway'}
  return {type:'door',cabin,open,at}
}

// Check the segment as well as the end point. A fast move must not skip
// across a thin wall or a closed door between two valid patches of floor.
export function crossesWall(player,x,z,doors){
  const dx=x-player.x,dz=z-player.z
  const steps=Math.ceil(Math.hypot(dx,dz)/.18)
  for(let j=1;j<steps;j++){
    const px=player.x+dx*j/steps,pz=player.z+dz*j/steps
    if(insideCabin(px,pz,.23,doors)||stationBarrier(px,pz)||dockBarrier(px,pz)||shopWall(px,pz))return true
  }
  return false
}
