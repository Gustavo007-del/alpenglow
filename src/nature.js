import * as THREE from 'three'
import {asset, random, height, lightDir, cabins, clamp} from './world.js'
import {shop} from './shop-site.js'

export const u = v => ({value:v})
export function randomTexture() {
  const rnd=random(19382)
  const tx=new THREE.DataTexture(Uint8Array.from({length:256*256*4},()=>Math.floor(rnd()*256)),256,256)
  tx.wrapS=tx.wrapT=THREE.RepeatWrapping
  tx.magFilter=THREE.LinearFilter
  tx.minFilter=THREE.LinearMipmapLinearFilter
  tx.generateMipmaps=true
  tx.needsUpdate=true
  return tx
}

// The stationary canopy and long cast shadows share a texture across ground,
// flowers and blades. A finer moving shadow map handles nearby geometry.
export function sunlight(trees) {
  const cv=document.createElement('canvas')
  cv.width=cv.height=3072
  const c=cv.getContext('2d')
  c.scale(4,4)
  c.translate(384,384)
  c.fillStyle='white'
  c.fillRect(-384,-384,768,768)
  for(const t of trees){
    if(Math.abs(t.x)>390 || Math.abs(t.z)>390) continue
    const h=t.h,sx=t.x+h*1.34,sz=t.z+h*.85
    const theta=Math.atan2(-lightDir.z,-lightDir.x)
    const l=clamp((h+t.y-height(sx,sz))*.92,2,h*1.5)
    c.save()
    c.translate(t.x,t.z)
    c.rotate(theta)
    c.scale(l,h*(t.type===2?.39:.22))
    c.fillStyle='rgba(0,0,0,.58)'
    c.beginPath()
    c.moveTo(0,-.07)
    if(t.type===2)c.ellipse(1.35,0,1.17,1,0,0,Math.PI*2)
    else{
      for(let i=1;i<18;i++){
        const w=(1-i/18)*(i%2===0?1.12:.85)
        c.lineTo(.21+i*.143,-w)
      }
      c.lineTo(2.66,0)
      for(let i=17;i>=1;i--){
        const w=(1-i/18)*(i%2===0?1.12:.85)
        c.lineTo(.21+i*.143,w)
      }
    }
    c.lineTo(0,.07)
    c.fill()
    c.restore()
    c.fillStyle='rgba(0,0,0,.30)'
    c.beginPath()
    c.arc(t.x,t.z,h*.15,0,Math.PI*2)
    c.fill()
  }
  for(const [x,z,angle,s] of [...cabins,[shop.x,shop.z,shop.yaw,.84]]){
    c.save()
    c.translate(x,z)
    c.save()
    c.rotate(.57)
    c.scale(s,s)
    c.fillStyle='rgba(0,0,0,.67)'
    c.beginPath()
    c.moveTo(-1,-3.1)
    c.lineTo(7.1,-3.1)
    c.lineTo(10.4,-1.1)
    c.lineTo(8.4,3.2)
    c.lineTo(-1,3.2)
    c.fill()
    c.restore()
    c.rotate(-angle)
    c.scale(s,s)
    c.fillStyle='rgba(0,0,0,.5)'
    c.fillRect(-2.73,-3.29,5.46,6.58)
    c.restore()
  }
  const tex=new THREE.CanvasTexture(cv)
  tex.flipY=false
  tex.anisotropy=4
  return tex
}

export const optics=`
uniform vec3 sun;
uniform sampler2D seeds;
uniform float clock;
float fnoise(vec2 st){return texture2D(seeds,st/256.).r;}
vec3 air(vec3 col, vec3 pos){
  vec3 view=pos-cameraPosition;
  float dist=length(view);
  float g=dot(view/dist,sun)*.5+.5;
  float light=pow(max(g,0.),9.);
  float density=(.00087 + .00085*exp(-max(0.,pos.y)*.038))*(1.+1.3*light);
  vec3 haze=mix(vec3(.422,.62,.799),vec3(1.14,.76,.49),light);
  float mist=smoothstep(140.,440.,dist)*exp(-abs(pos.y-36.)*.027);
  return mix(col,haze,1.-exp(-density*dist))+vec3(.67,.317,.093)*pow(g,22.)*smoothstep(0.,145.,dist)
         +vec3(.095,.108,.129)*mist;
}
`
export const groundInfo=`
uniform sampler2D field, shade, shadowTex;
uniform mat4 shadowMat;
uniform vec3 bunny;
vec4 readField(vec2 p){return texture2D(field,p/640.625+.5);}
float decode(vec4 f){return dot(f.rg,vec2(255.,.99609375))-16.;}
float canopy(vec2 p){return texture2D(shade,p/768.+.5).r;}
float occlusion(vec3 p) {
  vec2 diff=p.xz-bunny.xz;
  return mix(.49,1.,smoothstep(.06,.49,length(diff*vec2(1.21,1.))))+
    .01*clamp(bunny.y-p.y,0.,1.);
}
`
export const groundLight=`
#include <packing>
float castShadow(vec3 wp) {
  vec4 coord=shadowMat*vec4(wp+vec3(0.,.035,0.),1.);
  float edge=max(abs(coord.x-.5),abs(coord.y-.5));
  if(edge>=.5)return 1.;
  float d=coord.z-.00036;
  vec2 off=vec2(.00036,.00019);
  float lit=step(d,unpackRGBAToDepth(texture2D(shadowTex,coord.xy+off.xy)));
  lit+=step(d,unpackRGBAToDepth(texture2D(shadowTex,coord.xy-off.xy)));
  lit+=step(d,unpackRGBAToDepth(texture2D(shadowTex,coord.xy+vec2(off.y,-off.x))));
  lit+=step(d,unpackRGBAToDepth(texture2D(shadowTex,coord.xy-vec2(off.y,-off.x))));
  return mix(lit*.25,1.,smoothstep(.43,.5,edge));
}
`
export function meshShader(geometry,uniforms,vertexShader,fragmentShader,extra={}) {
  return new THREE.Mesh(geometry,new THREE.ShaderMaterial({uniforms,vertexShader,fragmentShader,...extra}))
}

// Frustum culling works on whole draw calls. Give each patch its own bounds
// and index slice while sharing the large vertex/normal buffers between tiles.
function tileGrid(scene,mesh,columns,rows,tileWidth,tileHeight){
  const {geometry,material}=mesh, {position}=geometry.attributes
  const map=geometry.index.array, v=new THREE.Vector3()
  for(let row=0;row<rows;row+=tileHeight)for(let col=0;col<columns;col+=tileWidth){
    const w=Math.min(tileWidth,columns-col),h=Math.min(tileHeight,rows-row)
    const tile=new THREE.BufferGeometry()
    for(const key in geometry.attributes)tile.setAttribute(key,geometry.attributes[key])
    const index=new Uint32Array(w*h*6),box=new THREE.Box3()
    for(let i=0;i<=h;i++){
      const source=6*((row+i)*columns+col)
      if(i<h)index.set(map.subarray(source,source+6*w),i*6*w)
      for(let j=0;j<=w;j++){
        box.expandByPoint(v.fromBufferAttribute(position,(row+i)*(columns+1)+col+j))
      }
    }
    tile.setIndex(new THREE.BufferAttribute(index,1))
    tile.boundingSphere=box.getBoundingSphere(new THREE.Sphere())
    const section=new THREE.Mesh(tile,material)
    scene.add(section)
  }
}

export function hills(scene,uniforms) {
  const coords=[0]
  for(let i=0;i<790;){
    i+=i<88?.625:i<320?1.25:i<362?4:7.5
    coords.push(i)
  }
  coords.unshift(...coords.slice(1).reverse().map(x=>-x))
  const n=coords.length, geo=new THREE.PlaneGeometry(1,1,n-1,n-1)
  for(let i=0;i<n;i++)for(let j=0;j<n;j++){
    const x=coords[i],z=coords[j]
    geo.attributes.position.setXYZ(j*n+i,x,height(x,z),z)
  }
  geo.computeVertexNormals()
  const terrain=meshShader(geo,uniforms,`
  varying vec3 wp,N;
  void main(){
    wp=position; N=normal;
    gl_Position=projectionMatrix * viewMatrix * vec4(wp,1.);
  }`,optics+groundInfo+groundLight+`
  varying vec3 wp,N;
  uniform sampler2D grassMap, gravel, leaves;
  void main(){
    if(wp.y<-.055) discard;
    vec2 p=wp.xz;
    float dist=distance(cameraPosition,wp);
    vec4 info=readField(p);
    float rough=fnoise(p*.47);
    float f=info.b;
    float far=smoothstep(282.,355.,max(abs(p.x),abs(p.y)));
    f=mix(f,.92,far);
    float cover=canopy(p);
    float occl=occlusion(wp);
    float growth=info.a;
    float noiseA=texture2D(grassMap,p*.058).r;
    vec3 clover=texture2D(leaves,p*.254).rgb;
    float detail=dot(clover,vec3(.5,.62,.42))-.718;
    float high=fnoise(p*1.76)*.28+rough*.36+growth*.65;
    float blades=smoothstep(4.,33.,dist);
    float sunlit=min(mix(cover,.24,far),castShadow(wp));
    sunlit*=clamp(.93+dot(normalize(N),sun)*.41,.35,1.1);
    float patches=fnoise(p*.053)*.42+growth*.58+.19*(rough-.5);
    float grassRills=fnoise(mat2(.32,.88,-.88,.32)*p*vec2(.76,2.82));
    patches+=.15*(grassRills-.5);
    vec3 meadow=mix(vec3(.325,.433,.112),vec3(.895,.752,.265),smoothstep(.05,.94,patches));
    meadow*=.82+(noiseA-.35)*1.35+detail*1.14+(high-.6)*.27;
    meadow*=mix(.67,1.19,blades);
    meadow*=.966+.14*(grassRills-.5);
    vec3 deep=mix(vec3(.094,.198,.093),vec3(.206,.27,.127),patches);
    deep*=clover*1.34+.45;
    vec3 col=mix(meadow,deep,smoothstep(.08,.86,f));
    col*=mix(vec3(.39,.57,.83),vec3(1.11,1.016,.89),sunlit)*occl;
    float coast=wp.y+.28*(rough-.5)+.15*(high-.6);
    if(coast<.98){
      vec3 stones=texture2D(gravel,p*.32).rgb;
      vec3 beach=stones*(.61+.54*sunlit)*vec3(1.2,1.08,.94);
      col=mix(beach*(.7+.3*smoothstep(.0,.26,wp.y)),col,smoothstep(.19,.71,coast));
    }
    gl_FragColor=vec4(air(col,wp),1.);
  }`)
  tileGrid(scene,terrain,n-1,n-1,110,110)
  return terrain.material
}

export async function mountains(scene,uniforms) {
  const response=await fetch(asset('/textures/ridge.bin'))
  if(!response.ok) throw new Error('Could not load mountain data')
  const heights=new Float32Array(await response.arrayBuffer())
  const count=2048, rows=129
  const geo=new THREE.PlaneGeometry(1,1,count,rows-1)
  for(let j=0;j<rows;j++) for(let i=0;i<=count;i++){
    const a=(i/count-.5)*Math.PI*2
    const r=555+1200*j/(rows-1)
    const h=heights[j*count+i%count]
    const k=i+j*(count+1)
    geo.attributes.position.setXYZ(k,Math.sin(a)*r,h,-Math.cos(a)*r)
    geo.attributes.uv.setXY(k,i/count,1-j/(rows-1))
  }
  // Double-sided so both slopes are visible from the valley and in the lake.
  const range=meshShader(geo,uniforms,`
    varying vec3 wp;
    varying vec2 st;
    void main(){
      wp=position; st=uv;
      gl_Position=projectionMatrix * viewMatrix *vec4(position,1.);
    }`,optics+`
    uniform sampler2D mountainMap, rock;
    varying vec3 wp; varying vec2 st;
    void main(){
      vec3 m=texture2D(mountainMap,st).rgb;
      vec2 coord=vec2(wp.x*.71+wp.z*.79,wp.y*.95+wp.x*.21-wp.z*.25);
      vec3 tex=texture2D(rock,coord*.008).rgb;
      float s=smoothstep(.04,.82,m.r);
      float snow=pow(m.b,1.5)*smoothstep(.13,.69,m.g);
      vec3 shadow=vec3(.057,.118,.184)*(.55+.86*m.g);
      vec3 direct=vec3(.59,.484,.409)*(.28+tex*1.13)*(.45+.55*m.g);
      vec3 col=shadow+direct*s;
      col=mix(col,vec3(.62,.74,.84)+vec3(.53,.36,.195)*s,snow*.89);
      col=mix(col,vec3(.061,.15,.143)*(.71+.46*s),1.-smoothstep(70.,147.+35.*tex.r,wp.y));
      vec3 ray=wp-cameraPosition;
      float g=pow(max(0.,.5+.5*dot(normalize(ray),sun)),10.);
      float haze=1.-exp(-length(ray)*(.00024+.00173*exp(-max(0.,wp.y)*.012)));
      col=mix(col*vec3(.78,1.1,1.17),vec3(.427,.660,.84),haze);
      col=mix(col,vec3(1.06,.722,.546),clamp(g*.85+g*.5*exp(-max(0.,wp.y)*.008),0.,1.));
      gl_FragColor=vec4(col,1.);
    }`,{side:THREE.DoubleSide})
  tileGrid(scene,range,count,rows-1,128,rows-1)
}

export function sky(scene,uniforms){
  const dome=meshShader(new THREE.SphereGeometry(2500,48,24),uniforms,`
    varying vec3 dir;
    void main(){
      dir=position;
      gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
    }`,optics+`
    varying vec3 dir;
    void main(){
      vec3 d=normalize(dir);
      float a=max(0.,d.y);
      float r=distance(d,sun);
      float mus=max(0.,dot(d,sun));
      vec3 tint=mix(vec3(.902,.898,.843),vec3(.23,.54,.78),pow(smoothstep(-.014,.83,a),.46));
      float warm=pow(.5+.5*mus,6.);
      tint=mix(tint,vec3(1.,.776,.569),warm*.92);
      vec2 uv=d.xz/(a+.08)*vec2(2.3,5.8)+vec2(clock*.004,0.);
      float clouds=fnoise(uv)*.51+fnoise(uv*2.25)*.244+fnoise(uv*5.5)*.143+fnoise(uv*11.7)*.075+fnoise(uv*28.)*.035;
      tint=mix(tint,vec3(1.,.957,.902),smoothstep(.48,.82,clouds)*.67);
      tint+=vec3(1.,.83,.61)*(.058/(.10+r)+.26*exp(-r*10.)+1.3*exp(-r*112.));
      gl_FragColor=vec4(tint,1.);
    }`,{side:THREE.BackSide,depthWrite:false})
  dome.frustumCulled=false
  dome.renderOrder=12
  scene.add(dome)
}

