import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { asset, height, cabins, random, shore } from './world.js'
import { meshShader, optics, u } from './nature.js'
import {shop} from './shop-site.js'

async function model(name){
  const {scene}=await new GLTFLoader().loadAsync(asset('/models/'+name+'.glb'))
  let part
  scene.updateMatrixWorld(true)
  scene.traverse(o=>{ if(o.isMesh)part=o })
  part.geometry.applyMatrix4(part.matrixWorld)
  return part
}
export async function huts(scene) {
  const [hut,{scene:insert}]=await Promise.all([model('cabin'),new GLTFLoader().loadAsync(asset('/models/doorway.glb'))])
  const right=insert.getObjectByName('Right')
  right.attach(insert.getObjectByName('Latch'))
  insert.traverse(o=>{
    if(o.isMesh){
      o.material=hut.material
      o.castShadow=o.receiveShadow=true
    }
  })
  const variants=[hut.geometry]
  for(const tint of [[.38,.67,.96],[.56,.65,.67]]){
    const geometry=hut.geometry.clone()
    const {position,color,uv}=geometry.attributes
    if(color)for(let i=0;i<position.count;i++) {
      if(position.getY(i)>2.25 && uv.getY(i)>.75){
        color.setXYZ(i,color.getX(i)*tint[0],color.getY(i)*tint[1],color.getZ(i)*tint[2])
      }
    }
    variants.push(geometry)
  }
  if(hut.material.map) hut.material.map.anisotropy=8
  // Share the original vertex buffers. Omit the solid backing, twelve lower
  // gable boards and old doors from cabin.py, retaining both frame posts.
  const shells=variants.map(source=>{
    const geometry=new THREE.BufferGeometry()
    for(const [key,attribute] of Object.entries(source.attributes))geometry.setAttribute(key,attribute)
    const indices=source.index.array
    geometry.setIndex([[0,36],[72,9786],[10794,16884],[17592,17676],[19128,19212],[20028,indices.length]]
      .flatMap(([a,b])=>Array.from(indices.subarray(a,b))))
    return geometry
  })
  const houses=[]
  for(const [x,z,a,s,roof,y] of cabins){
    const c=new THREE.Mesh(variants[roof],hut.material)
    c.position.set(x,y-.025,z)
    c.rotation.y=a
    c.scale.setScalar(s)
    c.receiveShadow=c.castShadow=true
    const parts=insert.clone()
    c.add(parts)
    parts.visible=false
    houses.push({c,parts,roof,left:parts.getObjectByName('Left'),right:parts.getObjectByName('Right')})
    scene.add(c)
  }
  const update=(doors,p,mask)=>{
    mask.set(10000,10000,1,0)
    if(Math.abs(p.x-shop.x)<10 && Math.abs(p.z-shop.z)<10)
      mask.set(shop.x,shop.z,Math.cos(shop.yaw),Math.sin(shop.yaw))
    const now=performance.now()
    for(let i=0;i<houses.length;i++){
      const {c,parts,roof,left,right}=houses[i], state=doors[i]
      const near=Math.abs(p.x-c.position.x)<10 && Math.abs(p.z-c.position.z)<10
      const t=state?.since ? Math.min(1,(now-state.since)/630) : 1
      const open=state?.open ? t : 1-t
      parts.visible=near || open>0
      c.geometry=parts.visible?shells[roof]:variants[roof]
      if(!parts.visible)continue
      if(near)mask.set(c.position.x,c.position.z,Math.cos(c.rotation.y)/c.scale.x,Math.sin(c.rotation.y)/c.scale.x)
      const angle=1.74*open*open*(3-2*open)
      left.rotation.y=-angle
      right.rotation.y=angle
    }
  }
  return {update,timber:hut.material}
}

export async function woods(scene,uniforms,trees) {
  const [fir,...textures]=await Promise.all([model('fir'),...['fir-1','fir-2','aspen'].map(n=>new THREE.TextureLoader().loadAsync(asset('/models/'+n+'.png')))])
  const dummy=new THREE.Object3D()
  const nearFir=new THREE.InstancedMesh(fir.geometry,fir.material,110)
  nearFir.frustumCulled=false
  nearFir.castShadow=nearFir.receiveShadow=true
  scene.add(nearFir)
  const near=trees.filter(t=>Math.max(Math.abs(t.x),Math.abs(t.z))<335)
  // Pack the trees by species. Vertex shader expansion keeps the distant
  // silhouettes camera-facing without changing thousands of matrices.
  const uniformsNear=u(new THREE.Vector3())
  for(let k=0;k<textures.length;k++){
    const tex=textures[k]
    tex.anisotropy=2
    const group=trees.filter(t=>t.type===k)
    const g=new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1,1))
    const pos=new Float32Array(group.length*4)
    const variations=new Float32Array(group.length)
    group.forEach((t,i)=>{
      pos.set([t.x,t.y,t.z,t.h],4*i)
      variations[i]=t.variation
    })
    g.setAttribute('base',new THREE.InstancedBufferAttribute(pos,4))
    g.setAttribute('variation',new THREE.InstancedBufferAttribute(variations,1))
    g.instanceCount=group.length
    const tree=meshShader(g,{...uniforms,map:u(tex),aspect:u(tex.image.width/tex.image.height),broad:u(k===2?1:0),center:uniformsNear},`
      attribute vec4 base;
      attribute float variation;
      uniform vec3 center;
      uniform float aspect, broad;
      varying vec2 st;
      varying vec3 wp;
      varying float v;
      void main(){
        v=variation;
        st=uv;
        st.x=variation<.17 ? 1.-st.x : st.x;
        vec2 delta=base.xz-cameraPosition.xz;
        float h=base.w;
        vec2 right=vec2(viewMatrix[0].x,viewMatrix[2].x);
        if((broad<.5 && distance(center.xz,base.xz)<center.y) || dot(delta,-vec2(viewMatrix[0].z,viewMatrix[2].z))<-h){
          gl_Position=vec4(2.,2.,2.,1.);return;
        }
        wp=base.xyz+vec3(right.x,0.,right.y)*position.x*h*aspect*(.87+.26*v);
        wp.y+=(uv.y-.017)*h;
        gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
      }`,optics+`
      varying vec2 st;varying float v;varying vec3 wp;
      uniform sampler2D map;
      void main(){
        vec4 tex=texture2D(map,st);
        if(tex.a<.32)discard;
        float thicket=fnoise(wp.xz*.031);
        vec3 c=tex.rgb*(.52+v*.55)*mix(.62,1.13,thicket);
        c*=mix(vec3(.54,.64,.72),vec3(1.07,1.025,.98),smoothstep(.08,.83,st.y));
        c*=mix(vec3(.74,.95,1.21),vec3(1.23,1.,.79),v);
        gl_FragColor=vec4(air(c,wp),1.);
      }`,{side:THREE.DoubleSide})
    tree.frustumCulled=false
    tree.renderOrder=1
    scene.add(tree)
  }
  let x0=1e5,z0=1e5
  return function update(x,z) {
    if(Math.hypot(x-x0,z-z0)<1)return
    x0=x;z0=z
    const list=[]
    for(const t of near){
      const d=(t.x-x)**2+(t.z-z)**2
      if(d<17**2 && t.type!==2)list.push({d,t})
    }
    list.sort((a,b)=>a.d-b.d)
    nearFir.count=Math.min(110,list.length)
    uniformsNear.value.set(x,list.length>110?Math.sqrt(list[110].d):17,z)
    for(let i=0;i<nearFir.count;i++){
      const {t}=list[i]
      dummy.position.set(t.x,t.y+.17,t.z)
      dummy.rotation.set(0,t.r,0)
      dummy.scale.setScalar(t.h/10.44)
      dummy.updateMatrix()
      nearFir.setMatrixAt(i,dummy.matrix)
    }
    nearFir.instanceMatrix.needsUpdate=true
  }
}

// Stones and reed beds along the winding waterline.
export function banks(scene,uniforms){
  const rnd=random(4443)
  const geo=new THREE.IcosahedronGeometry(1,1)
  const points=geo.attributes.position,uv=geo.attributes.uv
  for(let i=0;i<points.count;i++){
    const x=points.getX(i),y=points.getY(i),z=points.getZ(i)
    points.setXYZ(i,x*(1+.12*Math.sin(6*y)),y*.76,z*(1+.16*Math.sin(x*7)))
    uv.setXY(i,x*.31+y*.31,z*.33-y*.17)
  }
  const mat=new THREE.MeshStandardMaterial({map:uniforms.rock.value,roughness:1})
  const stones=new THREE.InstancedMesh(geo,mat,2100)
  const d=new THREE.Object3D()
  const pos=[],cols=[]
  let index=0
  for(let i=0;i<28000 && index<2100;i++){
    const x=(rnd()-.5)*290+27,z=(rnd()-.5)*165-150
    const beach=shore(x,z)
    if(beach<-1 || beach>4) continue
    const scale=.055+Math.pow(rnd(),5)*.56
    d.position.set(x,height(x,z)-scale*.17,z)
    d.scale.set(scale,.74*scale,scale*.69)
    d.rotation.set(rnd()*.42,rnd()*6.28,rnd()*.39)
    d.updateMatrix()
    stones.setMatrixAt(index,d.matrix)
    stones.setColorAt(index,new THREE.Color().setScalar(.09+rnd()*.32))
    index++
    if(beach>1.7 || beach<-.45 || rnd()>.39)continue
    for(let j=0;j<55;j++){
      const a=x+rnd()*1.5-.75,b=z+rnd()*1.5-.75,y=height(a,b)-.075
      const tint=rnd(),h=.25+rnd()*.49,w=.006+rnd()*.008
      const lean=rnd()*.36-.11,slant=rnd()*.09-.045
      const A=[a-w,y,b],B=[a+w,y,b],C=[a+.26*lean-w*.7,y+h*.52,b+slant],D=[C[0]+w*1.4,C[1],C[2]]
      const mid=[.13+.26*tint,.15+.17*tint,.024+.034*tint],root=[.043,.046,.016]
      pos.push(...A,...B,...C,...B,...D,...C,...C,...D,a+lean,y+h,b+slant*2)
      cols.push(...root,...root,...mid,...root,...mid,...mid,...mid,...mid,.25+.5*tint,.25+.29*tint,.042+.11*tint)
    }
  }
  stones.count=index
  stones.receiveShadow=true
  scene.add(stones)
  const reeds=new THREE.BufferGeometry()
  reeds.setAttribute('position',new THREE.Float32BufferAttribute(pos,3))
  reeds.setAttribute('color',new THREE.Float32BufferAttribute(cols,3))
  scene.add(new THREE.Mesh(reeds,new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide})))
}

