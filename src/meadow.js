import * as THREE from 'three'
import {random} from './world.js'
import {meshShader,u,optics,groundInfo,groundLight} from './nature.js'

// Each far clump shares a small alpha mask of fine grass stems.
function tuftMask() {
  const canvas=document.createElement('canvas')
  canvas.width=256
  canvas.height=96
  const ctx=canvas.getContext('2d'),rnd=random(152)
  for(let i=0;i<310;i++){
    const x=8+240*rnd(),lean=(rnd()-.41)*42
    const y=94-(.13+.83*rnd())*Math.sin(x*Math.PI/256)**.26*94
    const w=1.1+1.75*rnd()
    ctx.beginPath()
    ctx.moveTo(x-w,96)
    ctx.quadraticCurveTo(x-w,80,y*.04+x+lean,y)
    ctx.quadraticCurveTo(x+w,80,x+w,96)
    ctx.fill()
  }
  return new THREE.CanvasTexture(canvas)
}

// A fixed pool of individual plants wraps around the camera. Their world
// positions are stable as the camera turns, including at patch boundaries.
function populate(geometry, count, radius) {
  const rnd=random(5100+count), buf=new Float32Array(4*count)
  for(let i=0;i<buf.length;i+=4) {
    buf[i]=(rnd()-.5)*2*radius
    buf[i+1]=(rnd()-.5)*2*radius
    buf[i+2]=rnd()
    buf[i+3]=rnd()
  }
  const inst=new THREE.InstancedBufferGeometry().copy(geometry)
  inst.setAttribute('plant',new THREE.InstancedBufferAttribute(buf,4))
  inst.instanceCount=count
  return inst
}
const plantShader=optics+groundInfo+`
  attribute vec4 plant;
  uniform float radius;
  uniform vec4 cabinMask;
  bool underFloor(vec2 p){
    vec2 d=p-cabinMask.xy;
    vec2 local=mat2(cabinMask.z,cabinMask.w,-cabinMask.w,cabinMask.z)*d;
    return abs(local.x)<2.37 && abs(local.y)<3.06;
  }
  varying vec3 color, wp;
  vec2 origin(){
    vec2 c=cameraPosition.xz;
    return plant.xy+floor((c-plant.xy)/(radius*2.)+.5)*(radius*2.);
  }
  float gust(vec2 p){
    vec2 t=vec2(.64,.27)*clock;
    return .25+smoothstep(.25,.89,fnoise(p*.35-t))+.42*fnoise(p*1.5-t*1.63);
  }
`
const fragment=groundInfo+groundLight+`
  varying vec3 color, wp;
  void main(){
    float shadow=castShadow(wp);
    vec3 c=color*mix(vec3(.43,.56,.78),vec3(1.),shadow);
    gl_FragColor=vec4(c,1.);
  }`
export function meadow(scene,uniforms){
  const batches=[]
  function add(geo,count,radius,shader,kind=0) {
    const o=meshShader(populate(geo,count,radius),{...uniforms,radius:u(radius),kind:u(kind)},shader,fragment,{side:THREE.DoubleSide})
    o.frustumCulled=false
    o.renderOrder=3
    scene.add(o)
    batches.push({o,count})
  }

  function blade(levels) {
    const xyz=[], idx=[]
    for(let i=0;i<levels;i++) {
      let t=i/levels
      xyz.push(-1,t,0,1,t,0)
      const j=i*2
      idx.push(j,j+1,j+2)
      if(i+1<levels) idx.push(j+1,j+3,j+2)
    }
    xyz.push(0,1,0)
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3))
    g.setIndex(idx)
    return g
  }
  const vertex=plantShader+`
  uniform float kind;
  void main(){
    vec2 p=origin();
    float dist=distance(cameraPosition.xz,p);
    float far=step(.5,kind);
    vec2 cam=p-cameraPosition.xz;
    vec2 forward=-vec2(viewMatrix[0].z,viewMatrix[2].z);
    if(dist>radius || dot(cam,forward)<-.6 || dist<far*4. || underFloor(p)){
      gl_Position=vec4(2.,2.,2.,1.);return;
    }
    vec4 info=readField(p);
    float y=decode(info);
    float a=plant.z,b=plant.w;
    float t=position.y;
    float h=info.a;
    float patchiness=fnoise(p*1.62);
    float fade=1.-smoothstep(.68,1.,dist/radius);
    fade*=mix(1.,smoothstep(4.,7.,dist),far);
    float tall=smoothstep(.35,.76,y)*fade*(1.-.74*info.b);
    float len=(.078+.15*b+.075*h+.036*a)*(.51+.87*patchiness)*tall;
    len*=mix(.88,1.46,far);
    float width=(.005+.005*b+.002*a)*mix(1.,1.52,far);
    vec2 outwards=p-bunny.xz;
    float d=length(outwards);
    float stomp=1.-smoothstep(.12,.48,d);
    len*=1.-stomp*.68;
    vec2 fan=vec2(cos(a*6.2831),sin(a*6.2831));
    float gusts=gust(p);
    vec2 wind=vec2(.40,.155)*(gusts-.27)+sin(clock*2.95+a*6.2831+p.x*3.)*.074;
    vec2 sway=fan*(.19+b*.35)+wind+outwards*stomp*2.8;
    vec2 span=mix(fan.yx*vec2(1.,-1.),vec2(viewMatrix[0].x,viewMatrix[2].x),.38);
    vec2 offset=sway*t*t*len+span*position.x*width*(1.-.62*t*t)*fade;
    wp=vec3(p.x+offset.x,y-.028+len*t,p.y+offset.y);
    float life=clamp(h*.7+.34*patchiness+(a-.5)*.51,0.,1.);
    float exposed=smoothstep(.79,.94,b);
    vec3 tint=mix(vec3(.163,.398,.065),vec3(.873,.765,.16),life);
    tint=mix(tint,vec3(.875,.701,.339),exposed*.79);
    float highlight=pow(max(0.,dot(fan,sun.xz)),3.);
    float tip=t*(.86+.25*gusts)+.12*highlight;
    color=mix(tint*vec3(.34,.415,.384),tint*vec3(1.42,1.31,1.55),tip);
    color=mix(color,mix(tint*.67,tint*1.14,t),far*.8);
    color+=vec3(.225,.164,.057)*pow(t,3.)*(.22+highlight);
    color*=mix(vec3(.39,.57,.77),vec3(1.),canopy(p))*occlusion(wp);
    color*=mix(.79,1.1,fract(b*12.));
    gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
  }`
  add(blade(3),128000,7.8,vertex)
  add(blade(2),104000,22,vertex,1)
  const tufts=meshShader(populate(new THREE.PlaneGeometry(1,1),31000,48),
    {...uniforms,radius:u(48),mask:u(tuftMask())},plantShader+`
    varying vec2 st;
    void main(){
      vec2 p=origin();
      float d=distance(p,cameraPosition.xz);
      vec4 info=readField(p);
      float y=decode(info);
      if(d<5. || d>48. || y<.49 || info.b>.68 || underFloor(p)){
        gl_Position=vec4(2.,2.,2.,1.);return;
      }
      float width=.56+plant.w*.51;
      float height=(.2+.196*plant.z)*smoothstep(5.,10.,d)*(1.-smoothstep(32.,48.,d));
      vec2 span=vec2(viewMatrix[0].x,viewMatrix[2].x);
      vec2 point=p+position.x*width*span;
      float base=decode(readField(point));
      point.x+=height*.21*gust(p)*uv.y*uv.y;
      wp=vec3(point.x,base-.056+height*uv.y,point.y);
      st=uv;
      color=mix(vec3(.195,.285,.056),vec3(.916,.757,.245),clamp(info.a+.38*(plant.w-.5),.0,1.));
      color*=mix(.63,1.43,uv.y)*(.79+.35*plant.z)*mix(vec3(.39,.57,.77),vec3(1.),canopy(p));
      gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
    }`,groundInfo+groundLight+`
      varying vec2 st;varying vec3 color,wp;
      uniform sampler2D mask;
      void main(){
        float a=texture2D(mask,st).a;
        if(a<.29) discard;
        vec3 c=color*mix(vec3(.48,.56,.78),vec3(1.),castShadow(wp));
        gl_FragColor=vec4(c,a);
      }`,{side:THREE.DoubleSide,alphaToCoverage:true})
  tufts.renderOrder=2
  tufts.frustumCulled=false
  scene.add(tufts)
  batches.push({o:tufts,count:31000})

  // Wild daisies, buttercups, blue flax and slender ripe seed heads.
  function flowers(spike) {
    const pos=[],parts=[],idx=[]
    function tri(a,b,c,k) {
      const i=parts.length
      pos.push(...a,...b,...c)
      parts.push(k,k,k)
      idx.push(i,i+1,i+2)
    }
    tri([-.006,0,0],[.006,0,0],[.0025,1,0],0)
    tri([-.006,0,0],[.0025,1,0],[-.0025,1,0],0)
    if(spike){
      for(let j=0;j<6;j++){
        const t=1-j*.038
        const s=(j%2?1:-1)*.015
        tri([0,t-.03,0],[s,t+.03,0],[s*.7,t+.13,0],3)
      }
    }else{
      for(let j=0;j<10;j++){
        function vertex(a,r,h){
          return [Math.cos(a*.628319)*r,h,Math.sin(a*.628319)*r]
        }
        const root=vertex(j,.004,1),tip=vertex(j,.044,1.037)
        const l=vertex(j-.45,.034,1.015),r=vertex(j+.45,.034,1.015)
        tri(root,l,tip,1)
        tri(root,r,tip,1)
        tri([0,1.042,0],vertex(j,.014,1.011),vertex(j+1,.014,1.011),2)
      }
    }
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3))
    g.setAttribute('part',new THREE.Float32BufferAttribute(parts,1))
    g.setIndex(idx)
    return g
  }
  const petals=plantShader+`
    attribute float part;
    uniform float kind;
    void main(){
      vec2 p=origin();
      float dist=distance(cameraPosition.xz,p);
      float cluster=fnoise(p*.71);
      float seed=plant.w;
      float a=plant.z;
      vec4 info=readField(p);
      float y=decode(info);
      if(y<.68 || info.b>.49 || dist>radius || cluster<.39+seed*.39 || length(p-bunny.xz)<.37 || underFloor(p)) {
        gl_Position=vec4(2.,2.,2.,1.);return;
      }
      float t=position.y;
      float fade=1.-smoothstep(.73,1.,dist/radius);
      float h=(.15+info.a*.13+.16*a+.04*kind)*fade;
      vec2 dir=vec2(cos(a*153.),sin(a*153.));
      vec2 wind=vec2(.07,.034)*gust(p)*t*t;
      vec2 offset=position.xz*(.59+seed*.8);
      float angle=dot(offset,dir)*1.13+offset.y*.54;
      offset.y*=.72;
      if(part<.5 || kind>.5)offset=vec2(viewMatrix[0].x,viewMatrix[2].x)*position.x;
      offset+=(wind+dir*.051*t)*fade;
      wp=vec3(p.x+offset.x,y+h*t+angle-.027,p.y+offset.y);
      float species=fnoise(p*.87+vec2(3.9,15.2))+.32*seed;
      color=vec3(.364,.459,.102);
      if(part>.5) color=species<.42 ? vec3(.568,.503,.953):species<.65 ? vec3(1.15,.772,.085) :vec3(1.15,1.086,.947);
      if(part>1.5)color=vec3(1.05,.66,.054);
      if(part>2.5)color=vec3(1.,.841,.423)*(.83+a*.35);
      color*=mix(vec3(.50,.59,.81),vec3(1.),canopy(p));
      gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
    }`
  add(flowers(false),2900,12,petals)
  add(flowers(true),5100,11,petals,1)
  return {
    level(scale){for(const {o,count} of batches)o.geometry.instanceCount=Math.floor(count*scale)},
    show(on){for(const {o} of batches)o.visible=on}
  }
}
