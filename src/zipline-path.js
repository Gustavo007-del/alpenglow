// Surveyed through the clear stretch between the eastern copses. The decks
// sit on posts above the existing slopes. Coordinates are in world metres.
export const launch={x:103,z:-4,y:22.27,step:.061,sign:1}
export const landing={x:62,z:-229,y:5.67,step:.106,sign:-1}
export const span=Math.hypot(launch.x-landing.x,launch.z-landing.z)
export const heading=Math.atan2(launch.x-landing.x,launch.z-landing.z)
const sin=Math.sin(heading),cos=Math.cos(heading)
export const stations=[launch,landing]
export const mountMs=1100, travelMs=24500, duration=mountMs+900+travelMs
export const hang=1.42, cableHeight=2.12

export function platformPoint(station,across,back){
  const k=station.sign
  return {x:station.x+k*(cos*across+sin*back),z:station.z+k*(cos*back-sin*across)}
}
export function platformAt(x,z){
  const st=Math.abs(x-launch.x)<6 && Math.abs(z-launch.z)<6 ? launch :
    Math.abs(x-landing.x)<6 && Math.abs(z-landing.z)<6 ? landing : null
  if(!st)return
  const dx=(x-st.x)*st.sign,dz=(z-st.z)*st.sign
  return {st,side:Math.abs(dx*cos-dz*sin),back:dx*sin+dz*cos}
}
export function stationBarrier(x,z){
  const p=platformAt(x,z)
  if(!p)return false
  const {side,back}=p
  if(side<2.38 && back> -2.32 && back<2.32){
    return side>1.81 || back< -1.8 || (back>1.79 && side>.9)
  }
  return back>=2.32 && back<4.12 && side>.9 && side<1.41
}
export function deckFloor(x,z,terrain){
  const p=platformAt(x,z)
  if(!p)return terrain
  const {st,side,back}=p
  if(back>=-2.1 && back<=2.1 && side<2.2)return st.y
  if(side<1.17 && back>2.1 && back<=4)
    return Math.max(terrain,st.y-st.step*Math.ceil((back-2.1)/.38))
  return terrain
}
export function canBoard(x,z){
  const p=platformAt(x,z)
  return p?.st===launch && p.side<1.7 && p.back>=-1.55 && p.back<2.65 && !stationBarrier(x,z)
}
export const exitPose={...platformPoint(landing,-.43,1.22),speed:0,air:0,yaw:heading}
export const restartPose={x:launch.x,z:launch.z,yaw:heading,speed:0,air:0}
export const cableY=t=>launch.y+cableHeight+(landing.y-launch.y)*t-10*t*(1-t)
const smooth=n=>n<=0?0:n>=1?1:n*n*(3-2*n)
export function rideState(player,now){
  return {start:now,until:now+duration,x:player.x,z:player.z,yaw:player.yaw}
}

// Integrate a gravity run, fast glide and terminal brake. Riding peers only
// exchange the initial pose and clock, never airborne movement packets.
export function sampleRide(ride,now,out={}){
  const ms=now-ride.start
  const mount=smooth(ms/mountMs), release=smooth((ms-mountMs-travelMs)/900)
  const sec=Math.min(travelMs/1000,Math.max(0,(ms-mountMs)/1000))
  const remaining=travelMs/1000-sec
  const t=sec<12 ? sec*sec/(24*16.25) : remaining<4.5 ? 1-remaining*remaining/(9*16.25) : (sec-6)/16.25
  const weight=mount*(1-release)
  const flex=Math.sin(Math.PI*t)
  const cable=cableY(t)-flex*.065
  const swing=flex*(.054*Math.sin(sec*1.84)+.021*Math.sin(sec*3.5))
  const x=launch.x+(landing.x-launch.x)*t, z=launch.z+(landing.z-launch.z)*t
  const offset=hang*Math.sin(swing)
  const jump=mount*(1-mount)+release*(1-release)
  out.x=ride.x*(1-mount)+(x+cos*offset)*weight+exitPose.x*release
  out.z=ride.z*(1-mount)+(z-sin*offset)*weight+exitPose.z*release
  out.y=deckFloor(ride.x,ride.z,launch.y-.16)*(1-mount)+(cable-hang*Math.cos(swing))*weight+
    landing.y*release+.013+.87*jump
  out.yaw=heading+Math.atan2(Math.sin(ride.yaw-heading),Math.cos(ride.yaw-heading))*(1-mount)
  out.t=t
  out.cx=x
  out.cy=cable
  out.cz=z
  out.swing=swing
  out.mount=mount
  out.weight=weight
  return out
}
