import './social.css'
import {$} from './play.js'
import {createMap} from './map.js'
import {createVisitors} from './visitors.js'
import {connect} from './connection.js'
import {createChat} from './chat.js'
import {createVines} from './vines.js'
import {cabinDoors} from './doors.js'
import {createZipline} from './zipline.js'
import {createBoat} from './boat.js'
import {createShop} from './shop.js'

export function createSocial({controls,scene,camera,rabbit,trees,gate,drawZipline,drawBoat}) {
  const players = new Map()
  const visitors = createVisitors(scene,camera,rabbit,controls.doors)
  const send = packet => network.send(packet)
  const doors=cabinDoors(controls,rabbit,send)
  const store=createShop(controls,rabbit)
  const line=createZipline({controls,rabbit,players,send,draw:drawZipline})
  const boat=createBoat({controls,players,send,draw:drawBoat})
  const chat = createChat({stop:controls.stop,send})
  const vines = createVines(scene,controls,players,send)
  const solo = {id:'solo',name:'Rabbit',self:true,color:'#ffdfa2'}
  let me, lastMove, sentAt = 0, resetting = false
  const map = createMap({
    trees, onOpen:controls.stop, onFace:controls.face,getBoat:boat.position,
    getPlayers:() => {
      const {x,z} = rabbit.root.position
      const local = {...(me || solo), x,z,yaw:controls.yaw}
      return [local,...[...players.values()].filter(p=>!p.self).map(p=>p.trip?{...p,...p.trip}:p)]
    }
  })
  $('map-button').onclick = map.open
  window.addEventListener('keydown',e=>{
    if (e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || !e.code) return
    if (e.code === 'KeyM' && map.dialog.open) return map.close()
    if (document.querySelector('dialog[open]') || e.target.matches?.('input,textarea,select')) return
    if (e.code === 'Enter' && e.target.tagName === 'BUTTON') return
    if (e.code === 'KeyM') map.open()
    else if(e.code==='KeyG')boat.drive()
    else if(e.code==='KeyE'){
      if(!$('zipline').hidden)line.board()
      else if(!$('boating').hidden)boat.use()
      else if(!$('shop-open').hidden)store.use()
      else doors.use()
    }
    else if (e.code === 'KeyV' && me) vines.cast()
    else if (e.code === 'Enter' || e.code === 'KeyT') chat.open()
    else return
    e.preventDefault()
  })

  function refresh(state='online') {
    chat.refresh(me,[...players.values()],state)
  }
  function status(state) {
    store.close()
    if(state==='expired'||state==='occupied') gate.lock(state)
    else gate.waiting(state)
    if (me) chat.event('Connection lost. Playing solo while we reconnect.')
    me = lastMove = undefined
    resetting = false
    vines.clear()
    line.clear()
    boat.clear()
    doors.sync(null)
    players.clear()
    visitors.clear()
    refresh(state)
  }
  function add(player) {
    const previous = players.get(player.id)
    if (previous) return Object.assign(previous,player)
    players.set(player.id,player)
    visitors.add(player)
  }
  function renew(packet) {
    // Keep the existing poses, skeletons, voice peers, and map selection.
    // Reconcile membership in case anyone joined or left during the handoff.
    const roster = new Set(packet.players.map(p=>p.id))
    for (const id of players.keys()) {
      if (id === me.id || roster.has(id)) continue
      players.delete(id)
      visitors.remove(id)
    }
    Object.assign(me,packet.self)
    for (const other of packet.players) add(other)
    vines.welcome(me,packet.now)
    line.sync(me,packet.now)
    boat.sync(me,packet)
    lastMove = undefined
    if (resetting) resetting = send({type:'reset'})
    refresh()
  }
  function receive(packet) {
    const player = players.get(packet.id)
    switch (packet.type) {
      case 'welcome':
        doors.sync(packet.doors)
        gate.enter(packet.self)
        if (packet.rotated && me?.id === packet.self.id) return renew(packet)
        me = {...packet.self,self:true}
        controls.place(me)
        add(me)
        for (const other of packet.players) add(other)
        vines.welcome(me,packet.now)
        line.sync(me,packet.now)
        boat.sync(me,packet)
        if (packet.resumed) chat.event('Welcome back, '+me.name+'.')
        return refresh()
      case 'boat':
        if(packet.id===me?.id && packet.action!=='steer'){resetting=false;lastMove=undefined}
        return boat.receive(packet)
      case 'boat-error':return boat.error(packet.message)
      case 'zipline':
        if(packet.id===me?.id){resetting=false;lastMove=undefined}
        return line.receive(packet)
      case 'zipline-error':return line.error(packet.message)
      case 'door':return doors.receive(packet)
      case 'door-error':return doors.notice(packet.message)
      case 'vine':
        if(packet.id===me?.id){resetting=false;lastMove=undefined}
        return vines.receive(packet)
      case 'vine-error':return vines.tell(packet.message)
      case 'join':
        if (players.has(packet.player.id)) return
        add(packet.player)
        chat.event(packet.player.name+' joined the meadow.')
        return refresh()
      case 'leave':
        if (!player) return
        players.delete(player.id)
        line.remove(player.id)
        vines.remove(player.id)
        visitors.remove(player.id)
        chat.event(player.name+' left the meadow.')
        return refresh()
      case 'moves':
        for (const pose of packet.players) {
          const other = players.get(pose.id)
          if (other) Object.assign(other,pose)
        }
        return
      case 'position':
        resetting = false
        controls.place(packet.player)
        lastMove = undefined
        return
      case 'chat':
        if (!player) return
        chat.message(player,packet.text,packet.at,packet.members)
        if(!packet.members) visitors.say(player,packet.text)
        return
      case 'voice':
        if (!player) return
        player.voice = packet.enabled && (packet.members || true)
        if(packet.members && !player.self)chat.call(player,packet.members,packet.enabled)
        return refresh()
      case 'signal': return chat.voice.signal(packet.from,packet.data)
      case 'error':
        if (/voice/i.test(packet.message) && !me?.voice) chat.voice.disconnect()
        return chat.notify(packet.message)
    }
  }
  const network = connect({receive,status})
  function move(stop=false) {
    const now = performance.now()
    if (!me || controls.rooted || controls.ride || resetting || (!stop && now-sentAt < 65)) return
    const pose = controls.pose()
    if (pose.speed < .01) pose.speed = 0
    if (stop) pose.speed = pose.air = 0
    if (lastMove && !pose.speed && !pose.air && !lastMove.speed && !lastMove.air &&
      Math.abs(lastMove.x-pose.x)+Math.abs(lastMove.z-pose.z)+Math.abs(lastMove.yaw-pose.yaw) < .001) return
    if (send({type:'move', ...pose})) {
      lastMove = pose
      sentAt = now
    }
  }
  controls.onStop = () => {boat.stop();move(true)}
  controls.onReset = () => {
    if (me && !resetting) resetting = send({type:'reset'})
    lastMove = undefined
  }
  function update(dt,time) {
    vines.update()
    doors.update()
    store.update(me)
    move()
    visitors.update(dt,time,chat.speaking)
  }
  return {update,beforeUpdate(dt,time){line.update();boat.update(dt,time)},ready:network.ready}
}
