import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { asset } from './world.js'
import { launch, landing, span, heading, cableY, canBoard, exitPose, restartPose, rideState, sampleRide } from './zipline-path.js'

class Cable extends THREE.Curve {
  getPoint(t,out=new THREE.Vector3()){
    return out.set(0,cableY(t),-span*t)
  }
  getPointAt(u,out){
    return this.getPoint(u+(2*u-1)*1.6/span,out)
  }
}

export async function buildZipline(scene,timber){
  const {scene:parts}=await new GLTFLoader().loadAsync(asset('/models/zipline.glb'))
  const iron=new THREE.MeshStandardMaterial({vertexColors:true,metalness:.55,roughness:.39})
  const seat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.76})
  for(const part of parts.children){
    part.material=part.name.endsWith('Wood')?timber:part.name==='Sling'?seat:iron
    part.castShadow=part.receiveShadow=true
  }
  for(const st of [launch,landing]){
    for(const kind of ['Wood','Iron']){
      const part=parts.getObjectByName((st===launch?'Launch':'Landing')+kind)
      part.position.set(st.x,st.y,st.z)
      part.rotation.y=heading+(st===landing?Math.PI:0)
      scene.add(part)
    }
  }
  const load={value:0}
  const wire=new THREE.MeshStandardMaterial({color:0x727676,metalness:.61,roughness:.48})
  wire.onBeforeCompile=shader=>{
    shader.uniforms.deflection=load
    shader.fragmentShader=shader.fragmentShader.replace('#include <clipping_planes_fragment>',
      '#include <clipping_planes_fragment>\nif(length(vViewPosition)<1.15)discard;')
    shader.vertexShader='uniform float deflection;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      transformed.y-=deflection*sin(3.14159265*clamp(-position.z/${span.toFixed(5)},0.,1.));
    `)
  }
  const cable=new THREE.Mesh(new THREE.TubeGeometry(new Cable(),160,.024,8,false),wire)
  cable.rotation.y=heading
  cable.position.set(launch.x,0,launch.z)
  scene.add(cable)
  const rig=new THREE.Group(),head=new THREE.Group(),basket=new THREE.Group()
  const rollers=['Roller0','Roller1'].map(name=>parts.getObjectByName(name))
  head.add(parts.getObjectByName('Carriage'),...rollers)
  basket.add(parts.getObjectByName('Suspension'),parts.getObjectByName('Sling'))
  rig.add(head,basket)
  rig.rotation.y=heading
  scene.add(rig)
  function draw(t,swing=0,loaded=false){
    load.value=loaded ? .065 : 0
    rig.position.set(launch.x+(landing.x-launch.x)*t,cableY(t)-load.value*Math.sin(Math.PI*t),
      launch.z+(landing.z-launch.z)*t)
    head.rotation.x=Math.atan((landing.y-launch.y-10+20*t)/span)
    basket.rotation.z=swing
    for(const wheel of rollers)wheel.rotation.x=-t*span/.101
  }
  draw(0)
  return draw
}

export function createZipline({controls,rabbit,players,send,draw}){
  const button=document.getElementById('zipline'),label=button.querySelector('span')
  const solo=location.protocol==='file:'
  let self,active,clock=0,pending=0,notice='',noticeUntil=0,next=0,returning
  function prompt(){
    const p=rabbit.root.position
    const near=Math.abs(p.x-launch.x)<5 && Math.abs(p.z-launch.z)<6
    button.hidden=!!controls.ride || (!self&&!solo) || !near
    if(button.hidden)return
    const now=performance.now()
    const ready=canBoard(p.x,p.z)
    button.disabled=!!active || !ready || controls.rooted || pending>now
    const text=noticeUntil>now?notice:active?'Zipline in use':!ready?'Board from the steps':pending>now?'Boarding…':'Ride zipline'
    if(label.textContent!==text)label.textContent=text
  }
  function error(text){
    pending=0
    notice=text
    noticeUntil=performance.now()+1800
    prompt()
  }
  function board(){
    prompt()
    if(button.hidden || button.disabled)return
    const pose=controls.pose()
    if(pose.air)return error('Land on the deck first')
    controls.stop()
    if(solo){
      const now=performance.now()
      begin(null,rideState(pose,now),now)
    } else if(send({type:'zipline'})){
      pending=performance.now()+3500
      prompt()
    }
  }
  button.onclick=board
  function begin(player,ride,now){
    if(ride.until<=now)return
    if(active?.player===player && active?.ride.start===ride.start){
      clock=Math.max(clock,now-performance.now())
      return
    }
    // A background tab can receive a second dispatch before its first
    // animation has had a frame to release the previous rider.
    if(active)finish(false)
    returning=undefined
    clock=now-performance.now()
    const mine=solo || player===self
    const sample=sampleRide(ride,now)
    active={player,ride,mine,sample}
    if(player)player.trip=sample
    if(mine){
      pending=0
      controls.ride=sample
      controls.stop()
    }
    prompt()
  }
  function finish(interrupted){
    if(!active)return
    const {mine,player,sample}=active
    const pose=interrupted && sample.t<.5 ? restartPose : exitPose
    if(player){
      delete player.trip
      Object.assign(player,pose)
    }
    if(mine){
      controls.stop()
      controls.place(pose)
      controls.ride=null
    }
    active=null
    if(interrupted)draw(0)
    else returning=performance.now()
    next=0
  }
  function sync(me,now){
    self=me
    const rider=[...players.values()].find(p=>p.ride?.until>now)
    if(active && (active.player!==rider || active.ride.start!==rider?.ride.start))finish(true)
    if(rider)begin(rider,rider.ride,now)
    next=0
  }
  function update(){
    const now=performance.now()
    if(active){
      const {ride,sample}=active
      sampleRide(ride,clock+now,sample)
      draw(sample.t,sample.swing,true)
      if(clock+now>=ride.until)finish(false)
    } else if(returning){
      // Unloaded haul-back. A fresh dispatch can use the next carrier.
      const t=THREE.MathUtils.smoothstep(now-returning,950,14400)
      draw(1-t)
      if(t>=1)returning=undefined
    }
    if(now>=next){prompt();next=now+100}
  }
  return {
    update,sync,error,board,
    receive({id,ride,now}){
      const rider=players.get(id)
      if(!rider)return
      rider.ride=ride
      begin(rider,ride,now)
    },
    remove(id){if(active?.player?.id===id)finish(true)},
    clear(){finish(true);self=null;pending=0;prompt()}
  }
}
