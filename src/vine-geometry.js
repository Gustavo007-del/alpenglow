import {BufferGeometry,Float32BufferAttribute,Vector3,Color,MathUtils,Sphere} from 'three'

const {sin,cos,PI}=Math
const tau=2*PI, up=new Vector3(0,1,0)
const v=(x,y,z)=>new Vector3(x,y,z)

// A single botanical mesh shared across the room. Local -Z is the rabbit's
// nose. Each vertex knows where it buds and when its piece of stem unfurls.
export function vineGeometry(){
  const positions=[],colors=[],buds=[],growth=[],indices=[],uv=[]
  let seed=715
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  function vertex(p,base,t,leaf,color,u,w){
    positions.push(p.x,p.y,p.z)
    buds.push(base.x,base.y,base.z)
    growth.push(t,leaf)
    colors.push(color.r,color.g,color.b)
    uv.push(u,w)
  }
  function quad(a,b){
    indices.push(a,a+1,b,b,a+1,b+1)
  }
  // Swept cross sections follow a parallel-transport frame so steep tips
  // curl back on themselves without flipping. Offset ribs spiral in the bark.
  function stem(path,steps,sides,radius,start,duration,hue){
    let side=v(1,0,0)
    const dark=new Color(hue), fresh=new Color(0xaaca49)
    for(let i=0;i<=steps;i++){
      const t=i/steps, p=path(t)
      const tangent=path(Math.min(1,t+.001)).sub(path(Math.max(0,t-.001))).normalize()
      side.addScaledVector(tangent,-side.dot(tangent)).normalize()
      const binormal=tangent.clone().cross(side)
      const size=radius*(1-.57*t)*(1-.94*MathUtils.smoothstep(t,.84,1))*(1+.095*sin(t*39)+.042*cos(t*111))
      const offset=positions.length/3
      for(let j=0;j<sides;j++){
        const a=tau*j/sides, ridge=cos(a*3+11*t), r=size*(1+ridge*.078)
        const point=p.clone().addScaledVector(side,r*cos(a)).addScaledVector(binormal,r*sin(a))
        const c=dark.clone().lerp(fresh,t*t*.65).multiplyScalar(.85+.19*ridge+.08*sin(a+t*22))
        vertex(point,p,start+t*duration,0,c,t*steps*.12,-1.5+.4*cos(2*a))
        if(i){
          const x=offset+j,y=offset+(j+1)%sides
          indices.push(x,x-sides,y,y,x-sides,y-sides)
        }
      }
    }
  }

  // Raised midrib, drooping tip, bent margins and a different roll at each node.
  function leaf(base,dir,length,start){
    const side=dir.clone().cross(up).normalize().applyAxisAngle(dir,(rnd()-.5)*1.75)
    const normal=side.clone().cross(dir)
    const width=length*(.24+rnd()*.12)
    const tint=new Color([0x417727,0x7d9f27,0x246135,0x629128,0x367524][Math.floor(rnd()*5)])
    const bend=.2+rnd()*.34
    for(let i=0;i<=10;i++){
      const t=i/10
      const mid=base.clone().addScaledVector(dir,length*t)
        .addScaledVector(normal,length*(.21*sin(PI*t)-bend*t*t*.54))
      const w=width*Math.pow(Math.max(.00003,sin(PI*t)),.72)*(1.23-.55*t)*(i%2?.94:1)
      for(let j=-2;j<=2;j++){
        const u=j/2
        const p=mid.clone().addScaledVector(side,w*u)
          .addScaledVector(normal,w*(.23*Math.abs(u)+.19*u*sin(t*5)+(!j?.055:0)))
        const c=tint.clone().lerp(new Color(0xb7cd49),t*t*.37).multiplyScalar(.73+.24*t+.07*u)
        const k=positions.length/3
        vertex(p,base,start+.043*t,1,c,u,t)
        if(i&&j>-2)quad(k-6,k-1)
      }
    }
  }

  for(let i=0;i<4;i++){
    const phase=tau*i/4+.35, sign=i===3?-1:1
    const delay=.026*i
    const path=t=>{
      const rise=MathUtils.smoothstep(t,0,.36)
      const a=phase+sign*(1.76*t+3.42*t*t)+.18*sin(11*t+i)
      const r=(1-rise)*.25+.018*sin(20*t+phase)+.015*cos(8*t+i)
      // Wind at different pitches and dip beneath the nose.
      const front=MathUtils.smoothstep(-sin(a),.48,.98)
      const y=i===2
        ? -.11+.13*rise+.225*t+.036*sin(t*8+.8)*rise+.11*MathUtils.smoothstep(t,.65,1)
        : -.14+(i===1?.15:.22)*rise+t*(.28+i*.043)+.072*sin(7*t+phase)*rise-.123*front*t
      return v((.222+r)*cos(a),y,(.37+r)*sin(a)+.02)
    }
    stem(path,88,10,.031,delay,.5,i%2?0x526725:0x304d21)
    for(let n=0;n<9;n++){
      const t=.2+n*.09+rnd()*.025, p=path(t)
      const a=Math.atan2(p.z,p.x)+(n%2?1:-1)*(.44+rnd()*.82)
      leaf(p,v(cos(a),.15+rnd()*.86,sin(a)).normalize(),.09+rnd()*.089,delay+t*.5)
    }
    // Each secondary shoot climbs away from its node then winds into a
    // tightening tendril in its own inclined plane.
    for(let j=0;j<2;j++){
      const t=.28+j*.46+rnd()*.08, p=path(t), when=delay+t*.5
      const out=v(p.x,0,p.z).normalize(), lateral=out.clone().cross(up).multiplyScalar(j?1:-1)
      const shoot=s=>{
        const curl=Math.max(0,(s-.53)/.47), a=curl*7.8
        const r=(.057-.039*curl)
        const reach=Math.min(1,s/.53)
        const h=reach*(.23+rndHeight)
        return p.clone().addScaledVector(out,.13*reach+.034*sin(s*6))
          .addScaledVector(lateral,.058*sin(reach*PI)+r*cos(a)-.057)
          .addScaledVector(up,h+r*sin(a))
      }
      const rndHeight=.15*rnd()-.025
      stem(shoot,42,7,.013,when,.245,0x67912c)
      for(let k=1;k<=3;k++){
        const s=k*.137
        const dir=out.clone().addScaledVector(lateral,k%2?1.7:-1.7).addScaledVector(up,.62).normalize()
        leaf(shoot(s),dir,(.155-.025*k)*(.82+rnd()*.4),when+s*.245)
      }
    }
  }
  const g=new BufferGeometry()
  for(const [name,data,size] of [['position',positions,3],['color',colors,3],['bud',buds,3],['growth',growth,2],['uv',uv,2]])
    g.setAttribute(name,new Float32BufferAttribute(data,size))
  g.setIndex(indices)
  g.computeVertexNormals()
  g.boundingSphere=new Sphere(v(0,.3,0),1.25)
  return g
}
