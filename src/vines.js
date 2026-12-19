import {Mesh,MeshStandardMaterial,MeshDepthMaterial,RGBADepthPacking,DoubleSide} from 'three'
import {vineGeometry} from './vine-geometry.js'
import {floorHeight} from './world.js'
import {$} from './play.js'

// Both the sun's depth pass and the lit mesh use the same growing silhouette.
// Fold unopened foliage to the stem, swell the advancing tips, then draw the
// loose coils in toward the rabbit. On release the motion reverses.
const growthShader=`
  float released = smoothstep(3.55,3.88,age);
  float phase = min(age, (4.32-age)*1.05);
  float open = smoothstep(growth.x-.045, growth.x+.052+growth.y*.075, phase);
  float tip = 1.0-smoothstep(growth.x, growth.x+.18,phase);
  vec3 transformed = mix(bud,position,open);
  float high = smoothstep(-.05,.52,bud.y);
  float loose = (1.0-smoothstep(.15,.64,age))*.42+released*.58;
  float twist = high*(loose*.65 + tip*.19 + .025*sin(age*3.9+growth.x*17.));
  float s=sin(twist), c=cos(twist);
  transformed.xz=mat2(c,s,-s,c)*transformed.xz*(1.0+loose*high);
  transformed.y+=.035*tip*high+high*sin(age*4.+bud.z*14.)*.006;
  transformed.y-=.085*(1.0-smoothstep(.0,.11,phase))+.11*released;
  transformed.y+=growth.y*open*.008*sin(age*6.+bud.x*31.)*uv.y;
`
let geometry
function sprout(age){
  geometry ??= vineGeometry()
  const surface=new MeshStandardMaterial({vertexColors:true,roughness:.72,side:DoubleSide})
  const mesh=new Mesh(geometry,surface)
  mesh.customDepthMaterial=new MeshDepthMaterial({depthPacking:RGBADepthPacking,side:DoubleSide})
  for(const material of [surface,mesh.customDepthMaterial]){
    material.onBeforeCompile=shader=>{
      shader.uniforms.age=age
      const varyings='varying vec2 blade; varying float ageV,birth;\n'
      shader.vertexShader='attribute vec3 bud; attribute vec2 growth; uniform float age;\n'+varyings+
        shader.vertexShader.replace('#include <begin_vertex>',growthShader+'\nblade=uv; ageV=phase; birth=growth.x;')
      if(material===surface){
        shader.fragmentShader=varyings+shader.fragmentShader.replace('#include <color_fragment>',`
          #include <color_fragment>
          if (blade.y>=0.) {
            float x=abs(blade.x);
            float mid=1.-smoothstep(.008,.08,x);
            float vein=abs(fract((blade.y-.15*x-.06*x*x)*6.)-.5);
            float fine=(1.-smoothstep(.0,.095,vein))*(1.-x);
            diffuseColor.rgb+=vec3(.115,.15,.039)*(mid+.6*fine);
            diffuseColor.rgb*=.92+.11*sin(vein*6.)+.12*x;
          } else {
            float grain=blade.y*48.+1.8*sin(blade.x*5.)+sin(blade.x*11.);
            float fleck=sin(grain*2.7+blade.x)*cos(blade.x*70.+grain);
            diffuseColor.rgb*=.87+.135*sin(grain)+.10*sin(grain*2.4)+.1*fleck;
            diffuseColor.rgb+=vec3(.14,.12,.05)*smoothstep(.79,1.,fleck);
          }
        `).replace('#include <opaque_fragment>',`
          float rim=pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),2.);
          outgoingLight+=diffuseColor.rgb*(.29+rim*.32);
          float spark=1.-smoothstep(.0,.097,abs(ageV-birth));
          outgoingLight+=vec3(.69,.41,.052)*spark;
          #include <opaque_fragment>
        `)
      }
    }
  }
  mesh.castShadow=mesh.receiveShadow=true
  return mesh
}

export function createVines(scene,controls,players,send){
  const active=new Map()
  const button=$('vine'), notice=$('vine-notice'), count=$('vine-count')
  let self, spare, offset=0, noticeEnd=0, nextTick=0
  const now=()=>performance.now()+offset
  function tell(message){
    notice.textContent=message
    notice.hidden=false
    noticeEnd=performance.now()+2400
  }
  function remove(id){
    const entry=active.get(id)
    if(!entry)return
    const {mesh}=entry
    mesh.removeFromParent()
    // Retain one compiled pair for the next cast, never a growing pool.
    if(!spare)spare={mesh,age:entry.age}
    else {
      mesh.material.dispose()
      mesh.customDepthMaterial.dispose()
    }
    active.delete(id)
    if(id===self?.id)controls.rooted=false
  }
  function clear(){
    for(const id of active.keys())remove(id)
    self=null
    controls.rooted=false
    notice.hidden=button.hidden=true
    noticeEnd=0
  }
  function bind(player,vine){
    if(!vine || now()>=vine.start+4320)return
    if(vine.until>now()){
      const {x,z,yaw}=vine
      Object.assign(player,{x,z,yaw,air:0,speed:0,vine})
      if(player===self){
        controls.place(player)
        controls.rooted=true
        tell('Held by '+(players.get(vine.by)?.name||'meadow')+'’s vines')
      }
    }
    const age=spare?.age || {value:0}
    const mesh=spare?.mesh || sprout(age)
    spare=null
    age.value=(now()-vine.start)*.001
    mesh.position.set(vine.x,floorHeight(vine.x,vine.z),vine.z)
    mesh.rotation.y=vine.yaw
    active.set(player.id,{mesh,age,vine})
    scene.add(mesh)
  }
  function welcome(me,serverTime){
    clear()
    offset=serverTime-performance.now()
    self=me
    button.hidden=false
    for(const p of players.values())bind(p,p.vine)
    nextTick=0
  }
  function receive(packet){
    if(!self)return
    // A delayed frame cannot wind a running capture back to its beginning.
    offset=Math.max(offset,packet.now-performance.now())
    const player=players.get(packet.id)
    if(!player || active.has(player.id))return
    if(self.id===packet.vine.by){
      self.vineReady=packet.ready
      tell('Vines caught '+player.name)
    }
    bind(player,packet.vine)
    nextTick=0
  }
  function cast(){
    if(!self || controls.rooted || controls.ride || self.vineReady>now())return
    const pose=controls.pose()
    let closest,range=8
    for(const p of players.values()){
      if(p.self || p.trip || p.air || p.vine?.until+6000>now())continue
      const d=Math.hypot(p.x-pose.x,p.z-pose.z)
      if(d<=range){closest=p;range=d}
    }
    if(pose.air)return tell('Land before using vines')
    if(!closest)return tell('Move within 8 m of an unprotected rabbit')
    if(!send({type:'vine',target:closest.id}))tell('Waiting for the meadow…')
  }
  button.onclick=cast
  function update(){
    if(!self)return
    const t=now()
    if(active.size){
      for(const [id,{vine,age}] of active){
        age.value=(t-vine.start)*.001
        if(id===self.id && t>=vine.until)controls.rooted=false
        if(age.value>=4.32)remove(id)
      }
    }
    if(t<nextTick)return
    nextTick=t+100
    if(noticeEnd && performance.now()>=noticeEnd){notice.hidden=true;noticeEnd=0}
    const remaining=Math.ceil((Math.max(self.vineReady||0,self.vine?.until||0)-t)/1000)
    const text=remaining>0?String(remaining):''
    if(count.textContent!==text)count.textContent=text
    if(button.disabled!==!!(text||controls.ride))button.disabled=!!(text||controls.ride)
  }
  return {cast,welcome,receive,clear,remove,update,tell}
}
