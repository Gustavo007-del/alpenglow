import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {asset} from './world.js'
import {shop,nearShop} from './shop-site.js'
import {categories,products} from './shop-catalog.js'
import './shop.css'

export async function buildShop(scene,timber,seeds){
  const {scene:store}=await new GLTFLoader().loadAsync(asset('/models/shop.glb'))
  const surface=props=>new THREE.MeshStandardMaterial({vertexColors:true,...props})
  const materials={
    Terracotta:timber,Larch:timber,
    Canvas:surface({side:THREE.DoubleSide,roughness:.86}),
    Glazing:surface({roughness:.12,metalness:.43}),
    Hardware:surface({roughness:.39,metalness:.43}),
    Lanterns:surface({emissive:0xffad48,emissiveIntensity:1.22}),
    Lettering:surface({roughness:.58,emissive:0x684b20})
  }
  // Suggest the ridge and tree line in the small panes using the landscape's
  // noise texture. The view vector moves the glints without a second camera.
  materials.Glazing.onBeforeCompile=shader=>{
    shader.uniforms.grain=seeds
    shader.fragmentShader='uniform sampler2D grain;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 ray=normalize(reflect(-vViewPosition,normal))*mat3(viewMatrix);
      float u=atan(ray.x,ray.z);
      float ridge=.075+.036*sin(25.*u)+.061*sin(8.*u)+.045*texture2D(grain,vec2(u*.42,.47)).r;
      float fir=.031*sin(18.*u)+.052*texture2D(grain,vec2(u*2.,.32)).g;
      float haze=smoothstep(ridge-.006,ridge+.006,ray.y);
      vec3 reflection=mix(vec3(.06,.134,.166),vec3(.34,.53,.65),haze);
      reflection=mix(vec3(.016,.045,.046),reflection,smoothstep(fir-.01,fir+.006,ray.y));
      float gleam=pow(max(0.,dot(ray,normalize(vec3(-.84,.33,-.54)))),28.);
      outgoingLight=outgoingLight*.36+reflection*.69+vec3(.76,.406,.134)*gleam;
      #include <opaque_fragment>
    `)
  }
  for(const part of store.children){
    part.material=materials[part.name]
    part.castShadow=part.receiveShadow=true
  }
  store.position.set(shop.x,shop.y,shop.z)
  store.rotation.y=shop.yaw
  scene.add(store)
}

export function createShop(controls,rabbit){
  const dialog=document.getElementById('shop'),open=document.getElementById('shop-open')
  const filters=dialog.querySelector('.shop-filters'),grid=dialog.querySelector('.shop-grid')
  const empty=dialog.querySelector('.shop-empty')
  const solo=location.protocol==='file:'
  let next=0
  function filter(category){
    for(const button of filters.children)button.setAttribute('aria-pressed',String(button.value===category))
    const visible=products.filter(p=>category==='all'||p.category===category)
    grid.replaceChildren(...visible.map(p=>{
      const card=document.createElement('li'),image=document.createElement('img')
      image.src=asset(p.preview)
      image.alt=''
      card.append(image,p.name)
      return card
    }))
    grid.hidden=!visible.length
    empty.hidden=!!visible.length
    grid.ariaLabel=category==='all'?'All items':categories[category]
  }
  for(const [id,title] of Object.entries({all:'All items',...categories})){
    const button=document.createElement('button')
    button.value=id
    button.textContent=title
    button.onclick=()=>filter(id)
    filters.append(button)
  }
  function ready(){
    const {x,z}=rabbit.root.position
    return !controls.ride && !controls.rooted && nearShop(x,z) && !controls.pose().air
  }
  function use(){
    if(open.hidden || !ready() || document.querySelector('dialog[open]'))return
    controls.stop()
    filter('all')
    dialog.showModal()
  }
  open.onclick=use
  dialog.querySelector('.shop-close').onclick=()=>dialog.close()
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return
    const r=dialog.getBoundingClientRect()
    if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)dialog.close()
  })
  function close(){
    if(dialog.open)dialog.close()
    open.hidden=true
  }
  function update(me){
    const now=performance.now()
    if(now<next)return
    next=now+100
    if((me || solo) && ready())open.hidden=false
    else if(!open.hidden || dialog.open)close()
  }
  return {use,update,close}
}
