// South shore. The landward planks meet the meadow at 0.5 m.
export const dock={x:2,z:-82,y:.62,length:10}
export const berth={x:4.48,z:-89.5,yaw:0}

export function onDock(x,z){
  return Math.abs(x-dock.x)<=1.07 && z<=dock.z && z>=dock.z-dock.length+.16
}
export function dockBarrier(x,z){
  const side=Math.abs(x-dock.x), d=dock.z-z
  return side>.82 && side<1.43 && d>-.12 && d<4.34
}
export function dockExit(seat=0){
  return {x:dock.x+(seat%2 ? .42 : -.42),z:berth.z+(seat<2 ? .66 : -.66),yaw:Math.PI,speed:0,air:0}
}
