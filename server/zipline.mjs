import {canBoard,rideState,exitPose,restartPose,sampleRide} from '../src/zipline-path.js'

export function board(player,players,now=Date.now()){
  if(!player || player.aboard || !canBoard(player.x,player.z))return {error:'Step onto the launch deck'}
  if(player.air || player.vine?.until>now)return {error:'Wait until you’re free and on the ground'}
  if(players.some(p=>p.ride?.until>now))return {error:'The line is in use'}
  return {type:'zipline',id:player.id,ride:rideState(player,now)}
}

// Reserve a safe, walkable exit. While the reservation is active the ride
// descriptor owns the actual position and regular movement is suspended.
export function reserve(player,ride){
  Object.assign(player,exitPose,{ride})
}

export function interruptRide(player,now=Date.now()){
  if(!player.ride)return
  if(player.ride.until>now && sampleRide(player.ride,now).t<.5)Object.assign(player,restartPose)
  delete player.ride
}
