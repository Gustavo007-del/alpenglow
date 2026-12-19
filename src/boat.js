import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {asset,mix} from './world.js'
import {dock,berth,dockExit,onDock} from './dock.js'
import {moored,seats,advance,boatCommand,distance,canBoardBoat,canCall,safeExit} from './boat-motion.js'

export async function buildBoat(scene,timber,uniforms){
  const {scene:parts}=await new GLTFLoader().loadAsync(asset('/models/boat.glb'))
  const hull=new THREE.Group()
  const metal=new THREE.MeshStandardMaterial({vertexColors:true,metalness:.49,roughness:.34})
  const enamel=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.46})
  for(const part of [...parts.children]){
    part.castShadow=part.receiveShadow=true
    part.material=part.name.endsWith('Wood')?timber:part.name.endsWith('Metal')?metal:enamel
    if(part.name==='DockWood'){
      // Only the mirror clips submerged piles. Keep the shared timber intact.
      part.material=timber.clone()
      part.material.clippingPlanes=[new THREE.Plane(new THREE.Vector3(0,1,0),0)]
    }
    if(part.name.startsWith('Dock')){
      part.position.set(dock.x,0,dock.z)
      scene.add(part)
    }else hull.add(part)
  }
  const wake=new THREE.Vector4(berth.x,berth.z,0,0)
  uniforms.launch={value:wake}
  hull.position.set(berth.x,0,berth.z)
  scene.add(hull)
  const seat=new THREE.Vector3()
  // Follow the same two travelling waves as lake.js, with inertia across
  // the waterline, bow lift under power and a slight heel into each turn.
  function wave(x,z,t){
    return .024*Math.sin(x*1.2+z*2+t*1.2)+.017*Math.sin(x*2.9-z*1.65+t*1.54)
  }
  return function draw({x,z,yaw,speed,turn},time,crew){
    const s=Math.sin(yaw),c=Math.cos(yaw)
    const bow=wave(x-s,z-c,time),stern=wave(x+s,z+c,time)
    const pitch=(bow-stern)*.26+.006*speed
    const roll=(wave(x+c*.65,z-s*.65,time)-wave(x-c*.65,z+s*.65,time))*.39+turn*speed*.015
    hull.position.set(x,(bow+stern)*.21+wave(x,z,time)*.35+.012*Math.sin(time*1.75),z)
    hull.rotation.set(pitch,yaw,roll,'YXZ')
    wake.set(x,z,yaw,speed)
    for(const [i,{trip}] of crew){
      seat.set(seats[i][0],.533,seats[i][1]).applyQuaternion(hull.quaternion).add(hull.position)
      trip.x=seat.x;trip.y=seat.y;trip.z=seat.z
      trip.cx=x;trip.cz=z
      trip.pitch=pitch;trip.yaw=yaw;trip.roll=roll
    }
  }
}

export function createBoat({controls,players,send,draw}){
  const solo=location.protocol==='file:'
  const panel=document.getElementById('boating'),status=document.getElementById('boat-status')
  const button=document.getElementById('boat-use'),drive=document.getElementById('boat-drive')
  const label=button.querySelector('span'),crew=new Map()
  const local={id:'solo',name:'Rabbit'}
  let self=solo?local:null,state=moored(),view={...state},offset=0
  let next=0,pending=0,notice='',until=0,useAction='',lastInput=0,gas=0,steer=0
  const setText=(node,value)=>{if(node.textContent!==value)node.textContent=value}
  const clock=()=>performance.now()+offset
  const player=id=>id===self?.id?self:players.get(id)
  function prompt(){
    const p=controls.pose(),i=self?state.seats.indexOf(self.id):-1
    const now=performance.now(),nearDock=onDock(p.x,p.z)&&p.z<dock.z-4
    const near=canBoardBoat(p,view)
    panel.hidden=!self || (i<0 && !nearDock && !near && now>=until)
    if(panel.hidden)return
    const driver=state.seats[0]
    const count=state.seats.filter(Boolean).length
    const canDrive=!driver && (near||i>0)
    const call=canCall(p,state)
    useAction=i>=0?'leave':near?'board':call?'call':''
    const full=state.seats.indexOf(null,1)<0
    button.hidden=!useAction || (useAction==='board'&&full)
    drive.hidden=!canDrive
    button.disabled=drive.disabled=controls.rooted||pending>now
    setText(label,i>=0?'Leave boat':call&&!near?'Call boat':'Board boat')
    let info='Alpine Lake · '+count+'/4 aboard'
    if(i===0)info='Driving · '+Math.round(Math.abs(view.speed)*3.6)+' km/h · '+count+'/4'
    else if(driver)info=(player(driver)?.name||'Rabbit')+' driving · '+count+'/4'
    if(i<0&&!near&&!call)info=distance(view,berth)<1?'Board at the end of the dock':'Boat on lake · '+Math.round(distance(p,view))+' m'
    if(i>=0){
      const exit=safeExit(view,i,controls.clear)
      if(distance(exit,view)>5)info+=' · Exit to dock'
    }
    setText(status,now<until?notice:info)
  }
  function error(text){
    pending=0;until=performance.now()+2100;notice=text
    prompt()
  }
  function detach(i,exit){
    const {trip,player:p}=crew.get(i)
    crew.delete(i)
    if(p.trip===trip)delete p.trip
    Object.assign(p,exit)
    if(p===self){
      controls.stop()
      controls.ride=null
      controls.place(exit)
      gas=steer=0
    }
  }
  function reconcile(exit){
    for(const [i,{player:p}] of crew){
      if(state.seats[i]!==p.id || player(p.id)!==p)
        detach(i,exit||dockExit(i))
    }
    for(let i=0;i<seats.length;i++){
      const p=player(state.seats[i])
      if(!p || crew.has(i))continue
      const trip={boat:true,weight:0}
      crew.set(i,{player:p,trip})
      p.trip=trip
      if(p===self){
        controls.ride=trip
        controls.stop()
      }
    }
  }
  function receive(packet,snapshot=false){
    if(!snapshot && packet.boat.rev<=state.rev)return
    const now=performance.now()
    offset=packet.now-now
    state=advance({...packet.boat},packet.now)
    if(snapshot || distance(state,view)>4)Object.assign(view,state)
    if(snapshot || (packet.id===self?.id && packet.action!=='steer')){
      pending=until=0
      lastInput=0
    }
    if(snapshot || packet.action!=='steer')reconcile(packet.exit)
    next=0
  }
  function request(action,axes={}){
    if(!self)return
    const msg={type:'boat',action,...axes}
    if(action!=='steer'){
      if(pending>performance.now())return
      if(!controls.ride)controls.stop()
      pending=performance.now()+3800
      prompt()
    }
    if(!solo){
      if(!send(msg))error('Waiting for the meadow…')
      return
    }
    const now=clock()
    const event=boatCommand(state,{...self,...controls.pose()},msg,now,controls.clear)
    if(event.error)return error(event.error)
    receive({...event,now})
  }
  function use(){
    prompt()
    if(!panel.hidden && !button.hidden && !button.disabled)request(useAction)
  }
  function takeHelm(){
    prompt()
    if(!panel.hidden && !drive.hidden && !drive.disabled)request('drive')
  }
  button.onclick=use
  drive.onclick=takeHelm
  function helm(now,x,y){
    if(!self || state.seats[0]!==self.id || pending>now)return
    const active=x||y,changed=Math.abs(x-steer)+Math.abs(y-gas)>.045
    if(!changed && !(active && now-lastInput>=205) && !(!active && (gas||steer)))return
    if(active && now-lastInput<90)return
    steer=x;gas=y;lastInput=now
    request('steer',{steer,gas})
  }
  function update(dt,time){
    const now=performance.now()
    if(self && state.seats[0]===self.id){
      const input=controls.axes()
      helm(now,input.x,-input.y)
    }
    if(state.speed||state.turn||state.until>state.at)advance(state,clock())
    const f=1-Math.exp(-dt*18)
    for(const key of ['x','z','yaw','speed','turn'])view[key]=mix(view[key],state[key],f)
    draw(view,time,crew)
    if(now>=next){
      prompt()
      next=now+140
    }
  }
  return {
    update,receive,use,drive:takeHelm,error,position:()=>view,
    stop(){helm(performance.now(),0,0)},
    sync(me,packet){self=me;receive(packet,true)},
    clear(){
      if(solo)return
      for(const [i] of crew)detach(i,dockExit(i))
      self=null;pending=until=0
      panel.hidden=true
    }
  }
}
