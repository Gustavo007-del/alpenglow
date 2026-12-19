import * as THREE from 'three'
import {deckFloor,stationBarrier} from './zipline-path.js'
import {onDock,dock,dockBarrier} from './dock.js'
import {shopStep,shopWall} from './shop-site.js'

// The optional offline build embeds the exact same runtime files as data URLs.
export const asset = path => globalThis.alpenglowAssets?.[path] ?? path
export const clamp = (x,a=0,b=1) => Math.max(a,Math.min(b,x))
export const smooth = (a,b,v) => {const x=clamp((v-a)/(b-a));return x*x*(3-2*x)}
export const mix = (a,b,v) => a + (b-a)*v
export function random(seed) {
  return () => {
    seed |= 0
    seed = seed + 0x6D2B79F5 | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = t + Math.imul(t ^ (t >>> 7), 61 | t) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const gen = random(10915)
const lattice = Float32Array.from({length:65536},()=>gen()*2-1)
export function noise(x,z) {
  let i = Math.floor(x), j = Math.floor(z)
  const u=x-i, v=z-j, q=u*u*(3-2*u), t=v*v*(3-2*v)
  const a = (i&255), b = (i+1&255), c=(j&255)*256,d=(j+1&255)*256
  return mix(mix(lattice[a+c],lattice[b+c],q),mix(lattice[a+d],lattice[b+d],q),t)
}
export const cabins = [
  // x, z, yaw, scale, roofing color
  [-9.0,-17,-.22,1.03,0],[-43,-51,.46,.7,1], [12,-50,-.35,.68,1],
  [30,-66,.78,.62,2],[-11,-74,.34,.61,0],[-83,-93,-.91,.72,1],
  [128,-48,-1.2,.93,0],[-97,42,2.5,1,0],[56,86,.35,.88,1],
  [136,-202,1.1,.84,2],[-64,-219,.62,.75,0],[-185,-112,-.6,.9,1],
  [174,34,-.4,.8,2],[-43,144,2,.8,0]
]
export const lightDir = new THREE.Vector3(-.84,.33,-.54).normalize()
export const lake = {x:27,z:-150,rx:123,rz:69}
export function shore(x,z) {
  const a=(x-lake.x)/lake.rx, b=(z-lake.z)/lake.rz
  return (Math.sqrt(a*a+b*b)-1)*69 + noise(x*.022,z*.026)*7.2 +
     noise(x*.061,z*.067)*1.8 + noise(x*.18,z*.16)*.66 +
     9*Math.exp(-((x-15)**2)/490-((z+82)**2)/241)
}
function relief(x,z) {
  const d=shore(x,z)
  if(d<0) return Math.max(-12,d*.36)
  const r=Math.sqrt(x*x+(z+78)*(z+78))
  const h=Math.min(d,92)*.257 + Math.min(60,Math.max(d-92,0))*.10
  const rolling=noise(.017*x+25,z*.019+28)*2.15+noise(.053*x,z*.054)*.61+
          noise(.13*x+.43,z*.115+12)*.19 + noise(.31*x,z*.265)*.055
  const hills=smooth(97,310,r)*(11+24*noise(x*.009,z*.01)+8*noise(.024*x,.019*z))
  const outer=smooth(233,505,r)*(51+34*noise(.005*x,z*.005)+9*noise(.013*x,z*.015))
  const field=19.5*Math.pow(Math.max(0,1+Math.min(z,z*.26)/93),1.77)+.21*noise(x*.08,z*.095)+.057*noise(x*.29,z*.25)+.85*noise(.03*x+33,z*.023)
  const blend=(1-smooth(19,64,Math.abs(x)))*(1-smooth(38,78,-z))*(1-smooth(1,35,z))
  return mix(Math.max(.14*d/(1+d*.004),h+smooth(0,12,d)*(rolling+hills+outer)),field,blend)
}
for(const h of cabins) h.push(relief(h[0],h[1]))
export function elevation(x,z) {
  let y=relief(x,z)
  for(const h of cabins){
    if(Math.abs(h[0]-x)>9 || Math.abs(h[1]-z)>9)continue
    const d=Math.hypot(x-h[0],z-h[1])
    y=mix(h[5],y,smooth(3.85*h[3],8.8*h[3],d))
  }
  return y
}
export const SIZE=1025, STEP=.625, EXTENT=320
const data=new Uint8Array(SIZE*SIZE*4)
const heights=new Float32Array(SIZE*SIZE)
let built=false
export function height(x,z) {
  if(!built || Math.abs(x)>=EXTENT || Math.abs(z)>=EXTENT) return elevation(x,z)
  const u=(x+EXTENT)/STEP, v=(z+EXTENT)/STEP, i=Math.floor(u), j=Math.floor(v)
  const n=i+SIZE*j
  return mix(mix(heights[n],heights[n+1],u-i),mix(heights[n+SIZE],heights[n+SIZE+1],u-i),v-j)
}
export function forest(x,z) {
  const ax=x*.93,d=Math.sqrt(ax*ax+(z+71)*(z+71))
  const n=noise(x*.023,z*.023)*.38+noise(.068*x,z*.07)*.19+noise(x*.011,z*.013)*.22
  const front=smooth(-47,-121,x) * smooth(100,-39,z)
  const back=smooth(-218,-286,z)
  return clamp((smooth(186,290,d)+front+back+smooth(168,210,x))*.84 + n - .15)
}
export function buildWorld() {
  for(let j=0;j<SIZE;j++) for(let i=0;i<SIZE;i++) {
    const x=i*STEP-EXTENT,z=j*STEP-EXTENT,p=i+j*SIZE
    const y=elevation(x,z)
    heights[p]=y
    const encoded=Math.round((y+16)*256)
    data[p*4]=encoded>>8
    data[p*4+1]=encoded&255
    data[p*4+2]=Math.round(forest(x,z)*255)
    data[p*4+3]=Math.round(clamp(.49+noise(x*.06,z*.055)*.32+noise(x*.21,z*.22)*.22+noise(x*.77,z*.73)*.11)*255)
  }
  built=true
  const map=new THREE.DataTexture(data,SIZE,SIZE)
  map.minFilter=map.magFilter=THREE.LinearFilter
  map.needsUpdate=true
  return map
}
export function generateTrees() {
  const rnd=random(71008), trees=[]
  function put(x,z,h,type){
    trees.push({x,z,y:height(x,z)-.19,h,type,variation:rnd(),r:rnd()*Math.PI*2})
  }
  for(let i=0;i<45000;i++){
    const x=(rnd()-.5)*1140,z=(rnd()-.5)*1140
    const f=forest(x,z)
    if(rnd()>f*.91 || f<.17 || shore(x,z)<1.05) continue
    if(cabins.some(c=>Math.abs(x-c[0])<6 && Math.abs(z-c[1])<6))continue
    if(x>-49 && x<125 && z>-87 && z<37)continue
    put(x,z,3.9+rnd()**.88*10.5,rnd()<.15?2:rnd()>.53?0:1)
  }
  // Scattered copses and islands of light around the pasture.
  for(const [cx,cz,number,spread] of [
    [-52,-42,29,16],[-28,-78,6,7],[57,-79,5,6],[79,-69,10,13],[46,-37,4,9],
    [98,-184,25,21],[-38,-209,45,25],[100,-216,69,44],[152,-144,33,19],
    [12,-234,92,41],[-88,-142,38,22],[-103,-182,56,23],[156,-104,15,24],
    [-39,62,17,17],[36,35,11,16],[118,51,26,31],[20,105,44,34],
    [-99,9,22,24],[77,4,5,14],[-64,0,53,22],[-31,-13,14,10]
  ]){
    for(let i=0;i<number;i++){
      const x=cx+(rnd()+rnd()-1)*spread,z=cz+(rnd()+rnd()-1)*spread
      if(shore(x,z)>1.1 && !cabins.some(c=>Math.hypot(x-c[0],z-c[1])<6))put(x,z,4+rnd()*9,rnd()<.35?2:i%2)
    }
  }
  for(const p of [[-17,-16,12,0],[-18.2,-13,9,1],[-15,-21,10.7,2],[19,-22,10.3,0],[22,-20,13,1],[22,-25,8,2],
    [-8.1,1.1,10,0],[-12,4,12,1],[37,-58,6,1],[-32,-38,6.8,2],[-31,-69,5,0]])put(...p)
  return trees
}
// Horizontal coordinates in metres, relative to the middle of the sill.
export function doorway(id,x,z){
  const [px,pz,a,s]=cabins[id], dx=x-px,dz=z-pz
  return {across:dx*Math.cos(a)-dz*Math.sin(a),out:dx*Math.sin(a)+dz*Math.cos(a)-3.135*s,s}
}
export function nearDoor(id,x,z){
  const {across,out,s}=doorway(id,x,z)
  return Math.abs(across)<2.14*s+.1 && Math.hypot(Math.max(0,Math.abs(across)-1.25*s),out)<2.1
}
export function doorBlocked(id,x,z,open,margin=.23){
  const {across,out,s}=doorway(id,x,z)
  if(!open)return out>-.375*s-margin && out<.015*s+margin && Math.abs(across)<1.55*s+margin
  const u=Math.abs(across)-1.55*s
  // Distance to the nearest swung panel, including the iron latch.
  const t=clamp(.1684*u+.9857*out,0,1.8*s)
  return Math.hypot(u-.1684*t,out-.9857*t)<margin+.11*s
}
export function cabinAt(x,z){
  for(let i=0;i<cabins.length;i++){
    const h=cabins[i]
    if(Math.abs(x-h[0])>5 || Math.abs(z-h[1])>5)continue
    const {across,out,s}=doorway(i,x,z)
    if(Math.abs(across)<2.36*s && Math.abs(out+3.135*s)<3.25*s)return i
  }
  return -1
}
export function floorHeight(x,z){
  if(onDock(x,z))return dock.y
  const step=shopStep(x,z)
  if(step!==undefined)return step
  const h=cabins[cabinAt(x,z)]
  return h ? h[5]-.025+.112*h[3] : deckFloor(x,z,height(x,z))
}
export function insideCabin(x,z,margin=.23,doors) {
  for(let i=0;i<cabins.length;i++) {
    const [px,pz,angle,scale]=cabins[i]
    const dx=x-px,dz=z-pz
    if(Math.abs(dx)>6 || Math.abs(dz)>6)continue
    const c=Math.cos(angle),s=Math.sin(angle)
    const localZ=(dx*s+dz*c)/scale
    const lateral=Math.abs(dx*c-dz*s)
    if(doors){
      if(doors[i]?.open && localZ>2.6 && doorBlocked(i,x,z,true,margin))return true
      if(lateral<2.14*scale-margin && localZ*scale>margin-2.62*scale &&
         (localZ*scale<2.76*scale-margin || (doors[i]?.open && lateral<1.48*scale-margin)))continue
    }
    const half=localZ<-.25 && localZ>-2.8 ? 3.04:2.54
    if(lateral<half*scale+margin && Math.abs(localZ)*scale<3.15*scale+margin)return true
  }
  return false
}

// Keep spawned and networked rabbits on the same terrain as the local player.
export function collisions(trees) {
  const blocks=new Map()
  for(const t of trees) {
    if(Math.abs(t.x)>=288 || Math.abs(t.z)>=288)continue
    const key=Math.floor(t.x/6)+1000*Math.floor(t.z/6)
    if(!blocks.has(key))blocks.set(key,[])
    blocks.get(key).push(t)
  }
  function hitsTree(x,z) {
    const key=Math.floor(x/6)+1000*Math.floor(z/6)
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++) {
      const list=blocks.get(key+i+j*1000)
      if(list)for(const t of list)if((t.x-x)**2+(t.z-z)**2<(.18+t.h*.023)**2)return true
    }
    return false
  }
  function clear(x,z,doors) {
    return Math.abs(x)<282 && Math.abs(z)<282 && (height(x,z)>.044 || onDock(x,z)) &&
      !insideCabin(x,z,.23,doors) && !hitsTree(x,z) && !stationBarrier(x,z) && !dockBarrier(x,z) && !shopWall(x,z)
  }
  return {hitsTree,clear}
}
