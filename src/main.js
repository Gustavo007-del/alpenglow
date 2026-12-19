import * as THREE from 'three'
import {asset,buildWorld,generateTrees,lightDir} from './world.js'
import {u,sky,hills,mountains,randomTexture,sunlight} from './nature.js'
import {lake} from './lake.js'
import {meadow} from './meadow.js'
import {huts,woods,banks} from './forest.js'
import {createRabbit} from './rabbit.js'
import {play,$} from './play.js'
import {createSocial} from './social.js'
import {buildZipline} from './zipline.js'
import {buildBoat} from './boat.js'
import {buildShop} from './shop.js'
import {accountGate} from './account.js'

async function start() {
  const scene=new THREE.Scene()
  scene.fog=new THREE.FogExp2(0xa6bac4,.0027)
  const renderer=new THREE.WebGLRenderer({canvas:$('view'),powerPreference:'high-performance',antialias:true,alpha:false})
  const camera=new THREE.PerspectiveCamera(46,1,.052,3000)
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=THREE.PCFSoftShadowMap
  const sun=new THREE.DirectionalLight(0xffdfa9,4.7)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048)
  Object.assign(sun.shadow.camera,{left:-19,right:19,top:18,bottom:-18,near:1,far:138})
  sun.shadow.bias=-.00027
  sun.shadow.normalBias=.027
  scene.add(sun,sun.target,new THREE.HemisphereLight(0xfff8f0,0xe2ce98,1.55))
  function progress(v) { $('progress').value=v }
  progress(8)
  const uniforms={
    sun:u(lightDir),bunny:u(new THREE.Vector3()),clock:u(0),cabinMask:u(new THREE.Vector4()),
    shadowTex:u(null),shadowMat:u(sun.shadow.matrix),seeds:u(randomTexture())
  }
  const loader=new THREE.TextureLoader()
  const maps=Object.entries({grassMap:'grass_ground.jpg',leaves:'leafy_grass.jpg',gravel:'rock_ground.jpg',mountainMap:'granite.webp',rock:'rocky_terrain.jpg'})
    .map(async ([key,path])=>{
      const t=await loader.loadAsync(asset('/textures/'+path))
      t.wrapS=t.wrapT=THREE.RepeatWrapping
      t.anisotropy=key==='grassMap'?8:4
      uniforms[key]=u(t)
    })
  const house=huts(scene), animal=createRabbit(), range=mountains(scene,uniforms)
  const zipline=house.then(({timber})=>buildZipline(scene,timber))
  const boat=house.then(({timber})=>buildBoat(scene,timber,uniforms))
  const shop=house.then(({timber})=>buildShop(scene,timber,uniforms.seeds))
  await new Promise(done=>setTimeout(done,20))
  uniforms.field=u(buildWorld())
  const trees=generateTrees()
  const forest=woods(scene,uniforms,trees)
  progress(33)
  await new Promise(done=>setTimeout(done,25))
  uniforms.shade=u(sunlight(trees))
  progress(53)
  const [{update:updateHuts},drawZipline,drawBoat]=await Promise.all([house,zipline,boat,shop,range,...maps])
  const rabbit=await animal, updateTrees=await forest
  scene.add(rabbit.root)
  sky(scene,uniforms)
  const terrain=hills(scene,uniforms)
  // The light's depth render target becomes available after the shadow pass.
  terrain.onBeforeRender=()=>{uniforms.shadowTex.value=sun.shadow.map?.texture}
  const grass=meadow(scene,uniforms)
  banks(scene,uniforms)
  const reflect=lake(scene,uniforms,grass,renderer)
  progress(72)
  let quality,automatic,seconds=0,frames=0
  function resize(){
    const w=innerWidth,h=innerHeight
    const dpr=Math.min(devicePixelRatio,Math.sqrt(quality.pixels/(w*h)))
    camera.aspect=w/h
    camera.fov=camera.aspect<1.16?Math.min(68,46+22*(1.16-camera.aspect)):46
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(dpr)
    renderer.setSize(w,h,false)
  }
  const presets={high:{pixels:3300000,density:1},balanced:{pixels:1780000,density:.77},low:{pixels:1040000,density:.53}}
  function settings(value) {
    automatic=value==='auto'
    quality=presets[value]||presets[matchMedia('(pointer: coarse)').matches?'balanced':'high']
    grass.level(quality.density)
    frames=seconds=0
    resize()
  }
  settings('auto')
  window.addEventListener('resize',resize)
  const controls=play(camera,rabbit,trees,settings)
  const gate=accountGate(controls,rabbit)
  let social
  const clock=new THREE.Clock()
  let time=0
  function draw(dt) {
    time+=dt
    social?.beforeUpdate(dt,time)
    controls.update(dt,time)
    social?.update(dt,time)
    const p=rabbit.root.position
    updateHuts(controls.doors,p,uniforms.cabinMask.value)
    uniforms.bunny.value.copy(p)
    if(!rabbit.root.visible)uniforms.bunny.value.set(9999,0,9999)
    uniforms.clock.value=time
    updateTrees(camera.position.x,camera.position.z)
    sun.target.position.set(Math.round(p.x),Math.round(p.y),Math.round(p.z))
    sun.position.copy(sun.target.position).addScaledVector(lightDir,65)
    reflect(camera,time)
    renderer.render(scene,camera)
  }
  progress(90)
  await new Promise(done=>requestAnimationFrame(done))
  draw(0)
  progress(100)
  function animate() {
    requestAnimationFrame(animate)
    const elapsed=clock.getDelta()
    if($('panel').open || document.hidden)return
    draw(Math.min(.07,elapsed))
    if(automatic && time>2 && elapsed<.35) {
      seconds+=elapsed
      frames++
      if(seconds>3.5){
        if(frames/seconds<32 && quality!==presets.low) {
          quality=quality===presets.high?presets.balanced:presets.low
          grass.level(quality.density)
          resize()
        }
        frames=seconds=0
      }
    }
  }
  $('loader').classList.add('loaded')
  requestAnimationFrame(animate)
  await gate.ready
  social=createSocial({controls,scene,camera,rabbit,trees,gate,drawZipline,drawBoat})
}
$('retry').onclick=()=>location.reload()
start().catch(err=>{
  console.error(err)
  $('status').textContent='The meadow could not load. Check your connection and enable WebGL 2 in your browser.'
  $('retry').hidden=false
})
