import * as THREE from 'three'
import {height, floorHeight, cabinAt, cabins, insideCabin, clamp, mix, collisions} from './world.js'
import {heading} from './zipline-path.js'
import {shopWall} from './shop-site.js'

export const $=id=>document.getElementById(id)
function soundscape() {
  let ctx, volume
  const button=$('audio')
  function chirp() {
    if(ctx.state==='running'){
      const pitch=1850+Math.random()*1420
      for(let j=0;j<2+Math.random()*3;j++){
        const t=ctx.currentTime+.145*j
        const tone=ctx.createOscillator(), env=ctx.createGain()
        tone.frequency.setValueAtTime(pitch*(1+Math.random()*.12),t)
        tone.frequency.exponentialRampToValueAtTime(pitch*1.45,t+.057)
        tone.frequency.exponentialRampToValueAtTime(pitch*.86,t+.125)
        env.gain.setValueAtTime(0,t)
        env.gain.linearRampToValueAtTime(.011,t+.023)
        env.gain.exponentialRampToValueAtTime(.0001,t+.133)
        tone.connect(env).connect(volume)
        tone.start(t);tone.stop(t+.14)
      }
    }
    setTimeout(chirp,3800+Math.random()*7200)
  }
  function start() {
    ctx=new AudioContext()
    volume=ctx.createGain()
    volume.gain.value=.65
    volume.connect(ctx.destination)
    const waves=ctx.createBuffer(2,ctx.sampleRate*5,ctx.sampleRate)
    for(let ch=0;ch<2;ch++) {
      const data=waves.getChannelData(ch)
      for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1
    }
    const source=ctx.createBufferSource()
    source.buffer=waves
    source.loop=true
    for(const [hz,range,speed,level] of [[430,197,.113,.27],[1840,660,.199,.048]]){
      const filter=ctx.createBiquadFilter(), breeze=ctx.createOscillator(), amp=ctx.createGain(), out=ctx.createGain()
      breeze.frequency.value=speed
      amp.gain.value=range
      filter.type='lowpass'
      filter.frequency.value=hz
      filter.Q.value=-3
      out.gain.value=level
      breeze.connect(amp).connect(filter.frequency)
      source.connect(filter).connect(out).connect(volume)
      breeze.start()
    }
    source.start()
    setTimeout(chirp,500)
  }
  button.onclick=async ()=>{
    if(!ctx)start()
    if(button.ariaPressed==='true')await ctx.suspend()
    else await ctx.resume()
    button.ariaPressed=String(ctx.state==='running')
    button.title=button.ariaLabel=ctx.state==='running'?'Mute nature sounds':'Enable nature sounds'
  }
}

export function play(camera,rabbit,trees,onQuality) {
  const el=$('view'), panel=$('panel'), hints=$('instructions')
  const keys=new Set(), stick=new THREE.Vector2(), input=new THREE.Vector2(), vel=new THREE.Vector2()
  const hero=rabbit.root
  const boatCenter=new THREE.Vector3()
  const {hitsTree,clear}=collisions(trees)
  let yaw,pitch,zoom,actual,ground,air,vertical,speed,hideAt=Infinity
  function place({x,z,yaw:heading},resetView=false) {
    air=vertical=speed=0
    ground=floorHeight(x,z)
    hero.position.set(x,ground,z)
    hero.rotation.y=heading
    vel.set(0,0)
    if(!resetView)return
    yaw=camera.aspect<.68?.116:0
    pitch=.14
    zoom=actual=5.1
    $('zoom').value=zoom
    document.body.classList.remove('hide')
    hints.classList.remove('dim')
    hideAt=Infinity
  }
  const controls={
    update,place,stop,clear,axes,rooted:false,ride:null,doors:[],
    face(x,z){
      const p=hero.position
      yaw=Math.atan2(p.x-x,p.z-z)
      pitch=.14
    },
    get yaw(){return yaw},
    pose(){
      const {x,z}=hero.position
      return {x,z,yaw:hero.rotation.y%(2*Math.PI),speed,air}
    }
  }
  function reset(){
    if(controls.rooted||controls.ride)return
    place({x:0,z:0,yaw:-1.18},true)
    controls.onReset?.()
  }
  reset()
  const toggle=()=>{
    if(panel.open)panel.close()
    else{
      stop()
      panel.showModal()
    }
  }
  $('settings').onclick=toggle
  panel.addEventListener('click',ev=>{if(ev.target===panel)panel.close()})
  $('reset').onclick=reset
  $('quality').onchange=()=>onQuality($('quality').value)
  $('hints').onchange=()=>{
    document.body.classList.toggle('noHints',!$('hints').checked)
    hints.classList.remove('dim')
    hideAt=Infinity
  }
  $('zoom').oninput=()=>zoom=Number($('zoom').value)
  const north=()=>{yaw=0;pitch=.14}
  $('north').onclick=north
  const full=async ()=>{
    if(document.fullscreenElement)await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
  }
  $('fullscreen').onclick=full
  if(!document.fullscreenEnabled)$('fullscreen').hidden=true
  document.onfullscreenchange=()=>{
    $('fullscreen').ariaPressed=String(!!document.fullscreenElement)
    $('fullscreen').ariaLabel=document.fullscreenElement?'Exit fullscreen':'Enter fullscreen'
  }
  soundscape()
  const jump=()=>{if(!controls.rooted && !controls.ride && air===0)vertical=5.32}
  $('jump').onpointerdown=jump
  window.addEventListener('keydown',e=>{
    if(document.querySelector('dialog[open]') || e.ctrlKey || e.altKey || e.metaKey || e.isComposing)return
    if(e.code==='Space' && e.target.tagName==='BUTTON')return
    if(['Space','ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(e.code))e.preventDefault()
    keys.add(e.code)
    if(e.repeat)return
    switch(e.code){
      case 'Space':jump();break
      case 'KeyF':if(document.fullscreenEnabled)full();break
      case 'KeyR':reset();break
      case 'KeyN':north();break
      case 'KeyH':document.body.classList.toggle('hide');break
      case 'Escape':
        e.preventDefault()
        if(document.body.classList.contains('hide')) document.body.classList.remove('hide')
        else toggle()
        break
    }
  })
  window.addEventListener('keyup',e=>keys.delete(e.code))
  window.addEventListener('blur',stop)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
  for(const b of document.querySelectorAll('button'))b.addEventListener('click',()=>b.blur())
  let drag=null
  el.onpointerdown=e=>{
    if(drag || e.button!==0)return
    el.setPointerCapture(e.pointerId)
    drag=e
  }
  el.onpointermove=e=>{
    if(!drag || e.pointerId!==drag.pointerId)return
    yaw-=(e.clientX-drag.clientX)*.0048
    pitch=clamp(pitch+(e.clientY-drag.clientY)*.0038,-.29,1.06)
    drag=e
  }
  el.onlostpointercapture=()=>drag=null
  el.onwheel=e=>{
    e.preventDefault()
    zoom=clamp(zoom*Math.exp(clamp(e.deltaY,-120,120)*.00165),1.8,9)
    $('zoom').value=zoom
  }
  const joy=$('joystick'), held=new Set()
  function stop(){
    keys.clear()
    if(drag && el.hasPointerCapture(drag.pointerId))el.releasePointerCapture(drag.pointerId)
    drag=null
    for(const id of held)if(joy.hasPointerCapture(id))joy.releasePointerCapture(id)
    held.clear()
    stopStick()
    vel.set(0,0)
    speed=0
    controls.onStop?.()
  }
  function updateStick(e){
    const bounds=joy.getBoundingClientRect()
    stick.set((e.clientX-bounds.left-bounds.width/2)/38,(e.clientY-bounds.top-bounds.height/2)/38).clampLength(0,1)
    joy.firstElementChild.style.transform='translate('+stick.x*32+'px,'+stick.y*32+'px)'
  }
  function stopStick(){stick.set(0,0);joy.firstElementChild.style.transform=''}
  joy.onpointerdown=e=>{held.add(e.pointerId);joy.setPointerCapture(e.pointerId);updateStick(e)}
  joy.onpointermove=e=>{if(joy.hasPointerCapture(e.pointerId))updateStick(e)}
  joy.onlostpointercapture=e=>{held.delete(e.pointerId);stopStick()}
  const down=(a,b)=>Number(keys.has(a)||keys.has(b))
  function axes(){
    input.set(down('KeyD','ArrowRight')-down('KeyA','ArrowLeft'),down('KeyS','ArrowDown')-down('KeyW','ArrowUp'))
    return input.add(stick).clampLength(0,1)
  }
  function walk(dt,time) {
    axes()
    if(controls.rooted)input.set(0,0)
    const running=down('ShiftLeft','ShiftRight')||stick.length()>.88
    input.multiplyScalar(running?9:4.1)
    const c=Math.cos(yaw),s=Math.sin(yaw)
    input.set(c*input.x+s*input.y,-s*input.x+c*input.y)
    vel.lerp(input,1-Math.exp(-dt*(air>0?6:14)))
    const p=hero.position,ox=p.x,oz=p.z
    const steps=1+Math.floor(vel.length()*dt/.094)
    for(let j=0;j<steps;j++){
      const x=p.x+vel.x*dt/steps,z=p.z+vel.y*dt/steps
      if(clear(x,p.z,controls.doors))p.x=x
      if(clear(p.x,z,controls.doors))p.z=z
    }
    speed=Math.hypot(p.x-ox,p.z-oz)/Math.max(.00001,dt)
    if(input.length()>.02){
      const theta=Math.atan2(-input.x,-input.y)-hero.rotation.y
      hero.rotation.y+=Math.atan2(Math.sin(theta),Math.cos(theta))*(1-Math.exp(-dt*14))
      if(hideAt===Infinity)hideAt=time+4
    }
    if(time>hideAt)hints.classList.add('dim')
    vertical-=dt*15.7
    air=Math.max(0,air+vertical*dt)
    if(air===0)vertical=0
    const surface=floorHeight(p.x,p.z)
    p.y=surface+air+.013
    ground=mix(ground,surface,1-Math.exp(-dt*14))
  }
  function update(dt,time){
    const trip=controls.ride
    if(trip){
      air=vertical=speed=0
      ground=trip.y-.013
      hero.position.set(trip.x,trip.y,trip.z)
      hero.rotation.set(trip.pitch||0,trip.yaw,trip.roll||0,'YXZ')
      if(trip.boat){
        if(trip.lastYaw===undefined){
          yaw=trip.yaw
          pitch=.275
        }else yaw+=trip.yaw-trip.lastYaw
        trip.lastYaw=trip.yaw
      }else if(trip.initialYaw===undefined){
        trip.initialYaw=yaw
        trip.initialPitch=pitch
      }
      if(!trip.boat && !trip.facing){
        const turn=Math.atan2(Math.sin(heading-trip.initialYaw),Math.cos(heading-trip.initialYaw))
        yaw=trip.initialYaw+turn*trip.mount
        pitch=mix(trip.initialPitch,.025,trip.mount)
        trip.facing=trip.mount===1
      }
    }else{
      hero.rotation.x=hero.rotation.z=0
      walk(dt,time)
    }
    rabbit.update(dt,time,speed,air)

    // Track from the side of the wire. Ease back to the walking heading
    // on dismount without changing the player's orbit or zoom bindings.
    const viewYaw=yaw+(trip ? trip.weight*.44 : 0)
    const viewPitch=pitch+(trip ? trip.weight*.15 : 0)
    // Orbit the hull rather than an individual bench, keeping the stern
    // and wake clear of the mobile controls from every seat.
    const p=trip?.boat ? boatCenter.set(trip.cx,trip.y,trip.cz) : hero.position
    const c=Math.cos(viewYaw),s=Math.sin(viewYaw)
    const tilt=viewPitch+(trip?.boat ? .046 : .20)
    const dx=s*Math.cos(tilt),dz=c*Math.cos(tilt)
    const range=trip?.boat ? Math.max(4.5,zoom+2.6) : zoom
    let reach=range
    for(let i=.16;i<range;i+=.14) {
      const x=p.x+dx*i,z=p.z+dz*i
      const h=cabins[cabinAt(x,z)]
      const ceiling=h && ground+.322+air*.56+i*Math.sin(tilt)>h[5]+2.17*h[3]-.08
      if(ceiling||insideCabin(x,z,.12,controls.doors)||shopWall(x,z,.12)){reach=Math.max(.32,i-.17);break}
      if(hitsTree(x,z)){reach=Math.max(.65,i-.17);break}
    }
    actual=Math.min(reach,mix(actual,reach,1-Math.exp(-dt*7)))
    const x=p.x+dx*actual,z=p.z+dz*actual
    const cy=ground+.322+air*.56+actual*Math.sin(tilt)
    let rise=Math.max(0,trip?.boat ? .35-cy : 0,height(x,z)+.42-cy)
    // Lift above convex terrain as well as the ground right under the camera.
    for(let fraction=.24;fraction<1;fraction+=.12){
      const y=height(mix(p.x,x,fraction),mix(p.z,z,fraction))
      rise=Math.max(rise,(y+.27-mix(p.y+.32,cy,fraction))/fraction)
    }
    camera.position.set(x,cy+rise,z)
    const correction=Math.atan2(actual*Math.sin(tilt)+rise,actual*Math.cos(tilt))-tilt
    camera.rotation.set(-viewPitch-correction,viewYaw,0,'YXZ')
    camera.updateMatrixWorld()
    $('north').firstElementChild.style.transform='rotate('+viewYaw+'rad)'
  }
  return controls
}
