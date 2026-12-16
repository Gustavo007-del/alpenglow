// Procedural alpine trees. Run "node scripts/trees.mjs" in the project root.
// Geometry, textures, seed distributions and the CPU impostor renderer are original.
import { writeFileSync, mkdirSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'
const out = 'public/models/'
mkdirSync(out,{recursive:true})
const {sin,cos,sqrt,pow,hypot,abs,floor,max,min,PI,exp}=Math
let seed=54
const rnd=(a=0,b=1)=>a+(b-a)*((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
const choose=(a,b)=>floor(rnd(a,b+1))
const clamp=(n,a=0,b=1)=>min(b,max(a,n))
const mix=(a,b,t)=>a+(b-a)*t
const mix3=(a,b,t)=>a.map((v,i)=>mix(v,b[i],t))
const add=(a,b,s=1)=>[a[0]+b[0]*s,a[1]+b[1]*s,a[2]+b[2]*s]
const scale=(a,s)=>[a[0]*s,a[1]*s,a[2]*s]
const unit=a=>scale(a,1/hypot(...a))
const dir=(a,s,y=0)=>[cos(a)*s,y,sin(a)*s]
const up=[0,1,0]

function u32(n) { const b=Buffer.alloc(4); b.writeUInt32BE(n); return b }
function png(w,h,data) {
  const chunk=(id,payload)=>{
    const bytes=Buffer.concat([Buffer.from(id),payload])
    return Buffer.concat([u32(payload.length),bytes,u32(crc32(bytes))])
  }
  const b=Buffer.alloc(h*(w*4+1))
  for(let y=0;y<h;y++) {
    const j=y*(w*4+1)
    b[j]=1
    for(let x=0;x<w*4;x++) b[j+1+x]=data[y*w*4+x]-(x<4?0:data[y*w*4+x-4])
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([u32(w),u32(h),Buffer.from([8,6,0,0,0])])),
    chunk('IDAT',deflateSync(b,{level:9})),chunk('IEND',Buffer.alloc(0))
  ])
}

// Orthographic splat renderer, 2x supersampling, directional soft self-shadowing.
function forestRenderer() {
  const w=2400,h=2400,s=192,sm=1800
  const zbuf=new Float32Array(w*h).fill(-20)
  const colors=new Uint32Array(w*h)
  const ao=new Float32Array(w*h)
  const lightZ=new Float32Array(sm*sm).fill(-20)
  // Light direction (-.93,.34,.13), orthogonal axes in its view plane.
  const sx=(x,y,z)=>floor(900+135*(z*.99+x*.138))
  const sy=(x,y,z)=>floor(900-135*(x*.336+(y-5)*.941-z*.047))
  const sz=(x,y,z)=>-x*.931+(y-5)*.34+z*.13
  function dot([x,y,z],r,c,factor,wood=false) {
    const u=w/2+s*x,v=h/2-s*(y-5),radius=max(.82,r*s)
    const col=clamp(c[0],0,255)|clamp(c[1],0,255)<<8|clamp(c[2],0,255)<<16
    for(let j=floor(v-radius);j<=v+radius;j++) {
      const d=sqrt(max(0,radius*radius-(j-v)**2))
      for(let i=Math.ceil(u-d);i<=floor(u+d);i++) {
        const id=j*w+i
        const depth=z+sqrt(max(0,d*d-(i-u)**2))/s
        if(depth>zbuf[id]) {
          zbuf[id]=depth; colors[id]=col; ao[id]=factor
          if(wood) {
            const level=0.69+.14*sin(.66*i+depth*140+2.4*sin(j*.04+i*.13))+.19*sin(i*2.11+depth*510+.6*sin(j*.182))+.13*sin(i*4.22+2.61*j)
            colors[id]=c[0]*level | c[1]*level<<8 | c[2]*level<<16
          }
        }
      }
    }
    const a=sx(x,y,z),b=sy(x,y,z),depth=sz(x,y,z),radius2=r*135
    for(let j=floor(-radius2);j<=radius2;j++) for(let i=floor(-radius2);i<=radius2;i++) {
      if(i*i+j*j>radius2*radius2) continue
      const id=(b+j)*sm+a+i
      if(depth>lightZ[id]) lightZ[id]=depth
    }
  }
  function stem(a,b,r1,r2,f) {
    const n=Math.ceil(hypot(...add(a,b,-1))*s/max(.7,s*r2*.32))
    for(let i=0;i<=n;i++) dot(mix3(a,b,i/n),mix(r1,r2,i/n),[92,83,72],f,true)
  }
  function finish(name) {
    const image=new Uint8ClampedArray(w*h)
    let top=h,left=w,right=0,bottom=0
    for(let j=0;j<h;j+=2) for(let i=0;i<w;i+=2) {
      let r=0,g=0,b=0,n=0
      for(let k=0;k<4;k++) {
        const u=i+(k%2),v=j+(k>>1),id=v*w+u
        const z=zbuf[id]
        if(z===-20) continue
        const x=(u-w/2)/s,y=5-(v-h/2)/s
        const a=sx(x,y,z),l=sy(x,y,z),depth=sz(x,y,z)
        let lit=0
        for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++) {
          const d=lightZ[(l+dy)*sm+a+dx]-depth
          lit+=exp(-max(0,d-.024)*7)
        }
        const c=colors[id],f=ao[id],light=(lit/25)**1.55
        const ambient=.22+.37*f
        r+=(c&255)*(ambient*.84+light*1.31)+5
        g+=((c>>8)&255)*(ambient*.97+light*.92)+7
        b+=((c>>16)&255)*(ambient*1.16+light*.48)+12
        n++
      }
      if(!n) continue
      const a=w*j+i*2
      image[a]=r/n;image[a+1]=g/n;image[a+2]=b/n;image[a+3]=n*255/4
      top=min(top,j);left=min(left,i);bottom=max(bottom,j);right=max(right,i)
    }
    const width=max(w/2-left,right-w/2)+4,height=(bottom-top)/2+3
    const pixels=new Uint8ClampedArray(width*height*4)
    for(let j=0;j<height;j++) {
      const k=(j-1+top/2)*w*2+w-width*2
      pixels.set(image.subarray(k,k+4*width),j*width*4)
    }
    bleed(width,height,pixels,2)
    writeFileSync(out+name+'.png',png(width,height,pixels))
    console.log(name,width,height,width/height)
  }
  return {dot,stem,finish}
}

// Pull RGB into the transparent area to keep mipmapped cutouts free from black halos.
function bleed(w,h,pixels,n) {
  let edges=[]
  const used=new Uint8Array(w*h)
  for(let k=0;k<w*h;k++) if(pixels[4*k+3]) { used[k]=1;edges.push(k) }
  for(let j=0;j<n;j++) {
    const next=[]
    for(let k of edges) for(let q of [k-w,k+w,k+1,k-1]) if(used[q]===0){
      used[q]=1;next.push(q)
      for(let c=0;c<3;c++) pixels[q*4+c]=pixels[k*4+c]
    }
    edges=next
  }
}

function trunk(t,shape) {
  return [shape*.09*sin(t*7)*t,10*t,shape*.09*(sin(t*9)*t+t)]
}
function radius(t) { return .126*pow(1-t,.76)+.056*exp(-54*t)+.009 }

function spruce(shape,{pole,dead,spray}) {
  seed=3797+shape*613
  pole(shape)
  for(let y=.63;y<3.5;y+=rnd(.17,.34)) {
    const a=rnd(0,PI*2),base=trunk(y/10,shape)
    const tip=add(base,dir(a,rnd(.21,.65),rnd(-.23,.11)))
    dead(base,tip,rnd(.011,.029))
  }
  const low=shape===1?1.62:2.1
  const breadth=shape===1?2.03:1.57
  let spin=rnd(0,2*PI)
  for(let y=low;y<9.95;y+=rnd(.28,.52)*(1.1-.37*y/10)) {
    const n=choose(5,8)
    const vigor=rnd(.7,1.18)
    spin+=rnd(.5,1.85)
    for(let j=0;j<n;j++) {
      const a=spin+(j+rnd(-.26,.26))*PI*2/n
      const t=clamp((y+rnd(-.165,.165))/10,0,.999)
      const span=(1-t)/(1-low/10)
      const r=breadth*(pow(span,.85)+.04)*vigor*rnd(.56,1.14)
      const drop=r*(rnd(-.24,.13)-.19*span)+.16*t
      const bow=r*rnd(.04,.12)
      const skew=r*rnd(-.22,.22)
      const base=trunk(t,shape)
      const p=u=>add(add(base,dir(a,r*u,drop*u-4*bow*u*(1-u))),dir(a+PI/2,skew*u*u))
      const width=min(.105+r*.25,r*.59)
      const f=rnd(.72,1.21)
      const saved=seed
      spray(p,a,r,width,t,f)
      seed=saved
    }
  }
}

function firPortrait(shape) {
  const {dot,stem,finish}=forestRenderer()
  spruce(shape,{
    pole(shape){
      for(let i=0;i<64;i++) stem(trunk(i/64,shape),trunk((i+1)/64,shape),radius(i/64),radius((i+1)/64),.28)
    },
    dead(a,b,r){stem(a,b,r,.005,.31)},
    spray(p,a,r,width,t,f) {
      const pine=shape===1?[68,97,48]:[59,93,61]
      const moss=shape===1?[121,143,70]:[96,123,79]
      const cap=unit(dir(a,1,rnd(-.05,.55)))
      for(let j=0;j<8;j++) stem(p(j/8),p((j+1)/8),r*.021*(1-j/8),r*.021*(1-(j+1)/8)+.005,.26)
      const n=floor(14*r)+5
      for(let k=1;k<=n;k++) {
        const u=clamp((k+rnd(-.43,.43))/n)
        const sign=k%2?1:-1
        const extent=width*rnd(.45,1.21)*pow(1.07-u,.52)
        const angle=a+sign*rnd(.58,1.26)
        const d=dir(angle,extent,extent*rnd(-1.93,.24))
        const origin=p(u)
        const twig=s=>add(add(origin,d,s),up,extent*.47*s**3)
        const hue=rnd(0,.56),jitter=rnd(.74,1.18)
        const forks=choose(8,14)
        for(let j=0;j<forks;j++) {
          const v=j/forks
          const start=twig(v),end=twig((j+1)/forks)
          const length=rnd(.046,.165)*pow(1.05-v,.38)*min(1,r*3)
          const offset=dir(angle+(j%2?1:-1)*rnd(.38,1.18),length,rnd(-1,.78)*length)
          const tip=add(add(end,offset),cap,.018)
          const factor=clamp(.16+t*.3+u*.47+v*.24+rnd(-.18,.14))
          const color=scale(mix3(pine,moss,clamp(.4*u+.21*v+hue)),f*jitter)
          dot(start,.014,color,factor)
          const count=6+floor(length*120)
          for(let l=0;l<count;l++) {
            let pos=mix3(start,tip,l/count)
            pos=add(pos,dir(rnd(0,PI*2),rnd(0,.016),rnd(-.013,.014)))
            dot(pos,rnd(.005,.013),scale(color,rnd(.73,1.17)+.11*l/count),factor)
          }
        }
      }
    }
  })
  for(let i=0;i<65;i++) {
    const base=trunk(1,shape),d=rnd(.08,.25),a=rnd(0,PI*2)
    const start=add(base,up,.25-i*.008)
    const end=add(start,dir(a,.0018*i,d))
    for(let j=0;j<25;j++) dot(add(mix3(start,end,j/25),dir(rnd(0,PI*2),rnd(0,.022))),rnd(.005,.013),scale([83,115,58],rnd(.68,1.12)),.72)
  }
  finish('fir-'+shape)
}

function aspenPortrait() {
  seed=325031
  const {dot,stem,finish}=forestRenderer()
  function tuft(base,f) {
    const hue=rnd(.1,.8)
    const size=rnd(.18,.46)
    for(let i=0;i<32;i++) {
      const angle=rnd(0,PI*2),d=rnd(.16,1)*size
      const center=add(base,dir(angle,d,rnd(-.84,.85)*d))
      const factor=clamp(f+.31*(center[1]-base[1])/size+rnd(-.17,.17))
      const c=scale(mix3([68,102,38],[145,169,61],clamp(hue+rnd(-.28,.28))),rnd(.77,1.09))
      for(let j=0;j<5;j++) {
        const q=add(center,dir(rnd(0,PI*2),rnd(.0,.143),rnd(-.094,.11)))
        dot(q,rnd(.012,.031),scale(c,rnd(.56,1.23)),factor)
      }
    }
  }
  function limb(start,direction,length,r,level){
    const count=choose(4,7)
    let p=start,spin=rnd(0,PI*2)
    for(let j=1;j<=count;j++) {
      const t=j/count,a=spin+=rnd(1.67,2.9)
      direction=unit(add(direction,dir(a,rnd(.07,.32),rnd(-.065,.17))))
      const q=add(p,direction,length/count)
      stem(p,q,r*(1-(j-1)/count*.82),r*(1-t*.82),.22+.58*t)
      if(level>0 && j>=2) {
        const d=unit(add(direction,dir(a,rnd(.82,1.91),rnd(-.81,.93))))
        limb(q,d,length*rnd(.35,.61),r*rnd(.26,.42),level-1)
      } else if(level===0 && (j===count || j===3)) {
        tuft(q,clamp(.27+.05*p[1]+.056*hypot(p[0],p[2])))
      }
      p=q
    }
  }
  const base=[.16,2.1,.07]
  stem([0,0,0],[.06,.61,.03],.18,.144,.65)
  stem([.06,.61,.03],base,.144,.113,.57)
  for(let i=0;i<8;i++) {
    const d=unit(dir(2.435*i,rnd(.37,.96),1.13))
    limb(add(base,[0,i*.145,0]),d,rnd(2.7,3.7),.103,3)
  }
  limb(base,[.03,.99,.14],4.91,.146,3)
  finish('aspen')
}

// Lay out bark beneath two recursively branched needle sprays. The first axis
// of each spray runs from the trunk along the central stem.
function atlas() {
  const w=1024,h=1792
  const pixels=new Uint8ClampedArray(w*h*4)
  seed=667734
  function spot(x,y,r,c){
    const i0=floor(x-r),i1=floor(x+r+1)
    for(let j=floor(y-r);j<=y+r+1;j++) for(let i=i0;i<=i1;i++) {
      if(i<0 || i>=w || j<0 || j>=1024)continue
      const a=clamp(r+.5-hypot(i-x,j-y))
      if(!a)continue
      const id=(j*w+i)*4,opacity=a+(1-a)*pixels[id+3]/255
      for(let k=0;k<3;k++)pixels[id+k]=mix(pixels[id+k],c[k],a/opacity)
      pixels[id+3]=opacity*255
    }
  }
  function stroke(x,y,u,v,r,s,c) {
    const n=Math.ceil(hypot(u-x,v-y)*1.4)
    for(let i=0;i<=n;i++)spot(mix(x,u,i/n),mix(y,v,i/n),mix(r,s,i/n),c)
  }
  function twig(x,y,a,length,width,level,tint){
    const u=x+cos(a)*length,v=y+sin(a)*length
    const bark=scale([108,92,58],rnd(.68,1.18))
    stroke(x,y,u,v,width,width*.29,bark)
    if(level>0) {
      const count=choose(6,12)
      for(let i=1;i<=count;i++) {
        const t=(i+rnd(-.41,.39))/(count+1)
        const size=length*rnd(.17,.55)*(1-t*.81)
        twig(mix(x,u,t),mix(y,v,t),a+(i%2?1:-1)*rnd(.51,1.39),size,width*.41,level-1,tint*rnd(.73,1.17))
      }
    }
    const hue=rnd(0,.69)
    for(let i=0;i<=length*2.2;i++) {
      const t=i/(length*2.2),p=mix(x,u,t),q=mix(y,v,t)
      const roll=rnd(0,PI*2),angle=a+sin(roll)*rnd(.56,1.58)*(1-.49*t*t)
      const size=rnd(5,16),r=rnd(.45,1.1)
      const c=scale(mix3([56,88,48],[124,156,73],clamp(hue+t*.47)),tint*rnd(.60,1.14)*(1+t*.13))
      stroke(p,q,p+cos(angle)*size,q+sin(angle)*size,r,.28,c)
    }
  }
  for(let i=0;i<2;i++) {
    const y=256+512*i
    stroke(8,y,991,y,10,1,[102,82,49])
    for(let j=0;j<27;j++) {
      const t=(j+rnd(0,.81))/27,sign=j%2?1:-1
      const length=rnd(115,222)*pow(1-t,.44)
      const angle=sign*rnd(.70,1.37)
      twig(80+885*t,y,angle,length,4,1,rnd(.81,1.27))
      if(j%2===0)twig(150+800*t,y,rnd(-.72,.72),rnd(43,92)*(1-.64*t),3,1,rnd(.92,1.29))
    }
    twig(902,y,0,90,2,1,1.12)
  }
  // Tiny bark fissures emerge at different scales along the direction of growth.
  const randomTable=Float32Array.from({length:65536},()=>rnd(-1,1))
  const noise=(x,y)=>{
    const u=floor(x),v=floor(y)
    const i=(u+v*953)&65535
    return mix(mix(randomTable[i],randomTable[(i+1)&65535],x-u),
      mix(randomTable[(i+953)&65535],randomTable[(i+954)&65535],x-u),y-v)
  }
  for(let j=1024;j<h;j++)for(let i=0;i<w;i++) {
    const id=(j*w+i)*4
    const u=i+noise(i*.021,j*.012)*9+noise(i*.17,j*.09)*2
    const scaleB=.94+.32*noise(u*.054,j*.014)+.21*noise(u*.19,j*.065)+.19*noise(u*.33,j*.41)
    const crack=noise(u*.068,j*.027)+.23*noise(u*.18,j*.067)
    const grain=scaleB*rnd(.87,1.14)*(.96-.44*exp(-abs(crack)*14))
    const moss=clamp(noise(u*.008,j*.014)+noise(u*.15,j*.26)*.39-.55)*95
    pixels[id]=117*grain+moss
    pixels[id+1]=95*grain+moss*1.16
    pixels[id+2]=78*grain+moss*.88
    pixels[id+3]=255
  }
  bleed(w,h,pixels,8)
  return png(w,h,pixels)
}

function model() {
  const positions=[],normals=[],colors=[],uvs=[],indices=[]
  function vertex(p,n,uv,color) {
    const i=positions.length/3
    positions.push(...p)
    normals.push(...unit(n))
    colors.push(...color.map(v=>Math.round(clamp(v)*255)),255)
    uvs.push(uv[0]/1024,uv[1]/1792)
    return i
  }
  const quad=(a,b,c,d)=>indices.push(a,b,c,a,c,d)
  function pole(shape) {
    const n=14
    for(let j=0;j<10;j++) {
      const rings=[]
      for(let k=0;k<=2;k++){
        const t=.1*j+(k===0?0:k===1&&j===0?.024:k*.05)
        const a=clamp(t)
        const p=trunk(a,shape),row=[]
        if(!a)p[1]=-.24
        for(let l=0;l<=n;l++) {
          const angle=2*PI*l/n
          const r=radius(a)*(1+.06*sin(5*angle)+.03*sin(3*angle+14*t))
          const shade=(j<1?.88:.41)*rnd(.76,1.12)
          row.push(vertex(add(p,dir(angle,r)),dir(angle,1,.02),[5+1008*l/n,1784-742*k/2],scale([1,1,1],shade)))
        }
        rings.push(row)
      }
      for(let k=0;k<2;k++)for(let l=0;l<n;l++)
        quad(rings[k][l],rings[k+1][l],rings[k+1][l+1],rings[k][l+1])
    }
  }
  function dead(base,tip,r) {
    const d=add(tip,base,-1)
    const b=unit([-d[2],0,d[0]])
    const rings=[[],[]]
    for(let k=0;k<2;k++) for(let j=0;j<=4;j++){
      const a=j*PI/2,n=add(scale(b,cos(a)),up,sin(a))
      const p=add(k===0?base:tip,n,k===0?r:.004)
      rings[k].push(vertex(p,n,[38+j*44,1750-k*368],[.72,.68,.62]))
    }
    for(let i=0;i<4;i++)quad(rings[0][i],rings[1][i],rings[1][i+1],rings[0][i+1])
  }
  function spray(p,a,r,width,t,f) {
    const b=dir(a+PI/2,1)
    const turn=rnd(-.32,.32),row=choose(0,1)*512
    const stretch=rnd(1.10,1.47)
    const rows=[]
    const tint=[rnd(.73,.97),rnd(.79,.98),rnd(.84,1)]
    const slope=rnd(.32,1.12)
    const droop=rnd(.65,1.62)
    for(let i=0;i<4;i++){
      const u=i/3
      const origin=p(u)
      const shade=clamp((.19+.28*t+.58*u)*f)
      const normal=dir(a,.89+u,slope*.97)
      const curl=(1-u)*.39+rnd(-.34,.37)
      const v=(k,y,n,v,lit,tex)=>vertex(add(add(origin,b,k*width*stretch),up,width*y),n,
        [11+u*1007,tex+15+478*v],scale(tint,shade*lit))
      rows.push([
        v(-1,-droop+turn+curl,add(normal,b,-1),0,.84,row),
        v(0,0,add(normal,up,.58),.5,1.19,row),
        v(1,-droop-turn-curl,add(normal,b,1),1,.84,row),
        v(-.36+curl*.32,.90+curl,add(normal,b,-.36),0,1.12,512-row),
        v(.36-curl*.32,-1.08-curl,add(normal,b,.49),1,.71,512-row)
      ])
    }
    for(let i=0;i<3;i++)for(let j of [0,1,3])
      quad(rows[i][j],rows[i][j+1],rows[i+1][j+1],rows[i+1][j])
  }
  spruce(1,{pole,dead,spray})
  for(let j=0;j<7;j++) {
    const p=u=>add(trunk(1,1),dir(j*2.4,.11*u,.55*u-.17))
    spray(p,j*2.4,.49,.14,1,1)
  }
  const views=[],parts=[],accessors=[]
  let len=0
  const append=array=>{
    const b=Buffer.from(array.buffer,array.byteOffset,array.byteLength)
    const i=views.length
    views.push({buffer:0,byteOffset:len,byteLength:b.length})
    parts.push(b,Buffer.alloc((4-b.length%4)%4))
    len+=b.length+parts.at(-1).length
    return i
  }
  function accessor(array,type,n,extra={}) {
    const componentType=array instanceof Float32Array?5126:array instanceof Uint8Array?5121:5123
    return accessors.push({bufferView:append(array),componentType,count:array.length/n,type,...extra})-1
  }
  const axes=[0,1,2].map(i=>positions.filter((x,j)=>j%3===i))
  const bounds={min:axes.map(a=>min(...a)),max:axes.map(a=>max(...a))}
  const attributes={
    POSITION:accessor(new Float32Array(positions),'VEC3',3,bounds),
    NORMAL:accessor(new Float32Array(normals),'VEC3',3),
    COLOR_0:accessor(new Uint8Array(colors),'VEC4',4,{normalized:true}),
    TEXCOORD_0:accessor(new Float32Array(uvs),'VEC2',2)
  }
  const primitive={attributes,indices:accessor(new Uint16Array(indices),'SCALAR',1),material:0}
  const texture=atlas()
  const imageView=append(texture)
  const file={
    asset:{version:'2.0',generator:'scripts/trees.mjs'},
    scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,name:'Mountain fir'}],
    meshes:[{primitives:[primitive]}],
    materials:[{
      name:'Needles and bark',alphaMode:'MASK',alphaCutoff:.32,doubleSided:true,
      pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:.89}
    }],
    textures:[{source:0}],images:[{bufferView:imageView,mimeType:'image/png'}],
    accessors,bufferViews:views,buffers:[{byteLength:len}]
  }
  const json=JSON.stringify(file),data=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4))
  const le=n=>u32(n).reverse()
  writeFileSync(out+'fir.glb',Buffer.concat([Buffer.from('glTF'),le(2),le(28+data.length+len),le(data.length),
    Buffer.from('JSON'),data,le(len),Buffer.from('BIN\0'),...parts]))
  console.log('fir.glb',indices.length/3,'triangles',bounds)
}
if(!process.argv.includes('--mesh')) {
  firPortrait(1)
  firPortrait(2)
  aspenPortrait()
}
model()
