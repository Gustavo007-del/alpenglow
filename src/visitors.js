import {Vector3} from 'three'
import {createPeerRabbit} from './rabbit.js'
import {shopWall} from './shop-site.js'
import {floorHeight, height, insideCabin, mix} from './world.js'

function label(player) {
  const tag = document.createElement('div')
  tag.className = 'rabbit-tag'
  tag.style.setProperty('--tint',player.color)
  tag.hidden = true
  const caption = document.createElement('span')
  const bubble = document.createElement('div')
  caption.textContent = player.name
  caption.hidden = player.self
  bubble.hidden = true
  tag.append(bubble,caption)
  document.getElementById('nameplates').append(tag)
  return {tag, bubble, until:0, width:Math.round(player.name.length*7.5+38)}
}

function obstructed(eye, point, distance,doors) {
  for (let f = 1 / distance; f < .98; f += 1 / distance) {
    const x = mix(eye.x,point.x,f), z = mix(eye.z,point.z,f), y = mix(eye.y,point.y,f)
    const ground = height(x,z)
    if (ground > y || (y < ground + 3.7 && (insideCabin(x,z,0,doors)||shopWall(x,z,0)))) return true
  }
  return false
}

export function createVisitors(scene,camera,rabbit,doors) {
  const visitors = new Map(), point = new Vector3()
  const labels = [], placed = []
  const edges=[], visibleEdges=[]
  let nextEdge=0
  function directions(now) {
    if(now<nextEdge || !visitors.size)return
    nextEdge=now+80
    edges.length=visibleEdges.length=0
    const origin=rabbit.root.position, m=camera.matrixWorld.elements
    const cx=innerWidth/2, cy=innerHeight/2
    const rx=Math.max(24,cx-58), ry=Math.max(20,cy-(cy<220?76:104))
    for(const peer of visitors.values()){
      const p=peer.avatar.root.position, dx=p.x-origin.x, dz=p.z-origin.z
      const d2=dx*dx+dz*dz
      if(d2<10000){
        point.copy(p)
        point.y+=.38
        point.project(camera)
        if(Math.abs(point.z)>1 || Math.abs(point.x)>1 || Math.abs(point.y)>1){
          // Horizontal camera axes keep bearings stable even behind the camera.
          const x=dx*m[0]+dz*m[2], y=dz*m[0]-dx*m[2]
          const scale=1/Math.max(Math.abs(x)/rx,Math.abs(y)/ry,.001)
          peer.ex=Math.round(cx+x*scale)
          peer.ey=Math.round(cy+y*scale)
          peer.angle=Math.atan2(y,x)
          peer.range=Math.round(Math.sqrt(d2))
          edges.push(peer)
          continue
        }
      }
      if(peer.edge)peer.edge.hidden=true
    }
    edges.sort((a,b)=>a.range-b.range)
    for(const peer of edges){
      const near=visibleEdges.find(p=>Math.abs(p.ex-peer.ex)<116 && Math.abs(p.ey-peer.ey)<62)
      if(near){
        near.extra++
        if(peer.edge)peer.edge.hidden=true
        continue
      }
      peer.extra=0
      visibleEdges.push(peer)
    }
    for(const peer of visibleEdges){
      if(!peer.edge){
        const el=peer.edge=document.createElement('div')
        el.className='rabbit-edge'
        el.style.setProperty('--tint',peer.player.color)
        el.append(document.createElement('b'),document.createElement('small'))
        el.firstChild.textContent=peer.player.name
        peer.label.tag.parentNode.append(el)
      }
      const el=peer.edge
      el.hidden=false
      el.style.transform='translate('+peer.ex+'px,'+peer.ey+'px)'
      el.style.setProperty('--bearing',peer.angle+'rad')
      const text=peer.range+' m'+(peer.extra?' · +'+peer.extra:'')
      if(el.lastChild.textContent!==text)el.lastChild.textContent=text
    }
  }
  let own
  function add(player) {
    if (player.self) {
      own = label(player)
      return
    }
    if (visitors.has(player.id)) return
    const avatar = createPeerRabbit()
    avatar.root.rotation.y = player.yaw
    avatar.root.position.set(player.x,height(player.x,player.z)+player.air+.013,player.z)
    scene.add(avatar.root)
    visitors.set(player.id,{player,avatar,label:label(player),air:player.air,phase:Math.random()*5})
  }
  function remove(id) {
    const peer = visitors.get(id)
    if (!peer) return
    peer.label.tag.remove()
    peer.edge?.remove()
    peer.avatar.dispose()
    visitors.delete(id)
  }
  function clear() {
    own?.tag.remove()
    own = null
    for (const id of visitors.keys()) remove(id)
  }
  function say(player,text) {
    const plate = player.self ? own : visitors.get(player.id)?.label
    if (!plate) return
    plate.bubble.textContent = text
    plate.bubble.hidden = false
    plate.until = performance.now() + 5600
  }
  function project(plate, position, now, speaking, self=false) {
    const {tag,bubble,until} = plate
    if (now >= until && !bubble.hidden) bubble.hidden = true
    if (self && bubble.hidden) {
      tag.hidden = true
      return
    }
    point.copy(position)
    point.y += .87
    const distance = camera.position.distanceTo(point)
    if (distance > 48) {
      tag.hidden = true
      return
    }
    point.project(camera)
    if (Math.abs(point.z) > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) {
      tag.hidden = true
      return
    }
    plate.x = (point.x+1)*innerWidth/2
    plate.y = (1-point.y)*innerHeight/2
    point.copy(position)
    point.y += .87
    if (!self && obstructed(camera.position,point,distance,doors)) {
      tag.hidden = true
      return
    }
    plate.rank = distance - (speaking ? 50 : 0) - (bubble.hidden ? 0 : 100)
    tag.classList.toggle('speaking',speaking)
    labels.push(plate)
  }
  // When rabbits gather, keep messages and speakers legible first. Every
  // rabbit still renders in 3D and is individually selectable on the map.
  function placeLabels() {
    labels.sort((a,b)=>a.rank-b.rank)
    placed.length = 0
    for (const plate of labels) {
      const {tag,bubble} = plate
      const w = bubble.hidden ? plate.width : Math.min(innerWidth*.55,200)
      const x = Math.round(Math.max(w/2+4,Math.min(innerWidth-w/2-4,plate.x)))
      const y = Math.round(plate.y)
      plate.left = x-w/2
      plate.right = x+w/2
      plate.top = y-(bubble.hidden ? 26 : 91)
      tag.hidden = placed.some(p=>p.right>plate.left && p.left<plate.right && p.top<y && p.y>plate.top)
      if (tag.hidden) continue
      tag.style.transform = 'translate3d('+x+'px,'+y+'px,0) translate(-50%,-100%)'
      placed.push(plate)
    }
  }
  function update(dt,time,speaking) {
    const now = performance.now()
    labels.length = 0
    if (own) project(own,rabbit.root.position,now,false,true)
    for (const peer of visitors.values()) {
      const {avatar,player:p,phase} = peer
      const {position,rotation} = avatar.root
      if(p.trip){
        position.set(p.trip.x,p.trip.y,p.trip.z)
        rotation.set(p.trip.pitch||0,p.trip.yaw,p.trip.roll||0,'YXZ')
        peer.air=0
        avatar.update(dt,time,0,0)
        project(peer.label,position,now,speaking.has(p.id))
        continue
      }
      rotation.x=rotation.z=0
      if(peer.binding!==p.vine){
        peer.binding=p.vine
        position.set(p.x,0,p.z)
        rotation.y=p.yaw
        peer.air=p.air
      }
      const dx = p.x-position.x, dz = p.z-position.z
      const alpha = dx*dx+dz*dz > 16 ? 1 : 1-Math.exp(-dt*18)
      position.x += dx*alpha
      position.z += dz*alpha
      peer.air = mix(peer.air,p.air,alpha)
      position.y = floorHeight(position.x,position.z)+.013+peer.air
      const theta = p.yaw - rotation.y
      rotation.y += alpha*Math.atan2(Math.sin(theta),Math.cos(theta))
      avatar.update(dt,time+phase,p.speed,peer.air)
      project(peer.label,position,now,speaking.has(p.id))
    }
    if (labels.length) placeLabels()
    directions(now)
  }
  return {add,remove,clear,say,update}
}
