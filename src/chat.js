import {$} from './play.js'
import {createVoice} from './voice.js'

const item = (tag,text) => {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}

export function createChat({stop,send}) {
  const dialog = $('chat'), input = $('message'), history = $('history'), list = $('conversation')
  const mutedPeers = new Set()
  let me, players = [], unread = 0, timer, mic = {state:'off', speaking:new Set()}
  const voice = createVoice({send,notify,onChange:state=>{
    mic = state
    renderVoice()
  }})

  function notify(message) {
    clearTimeout(timer)
    $('chat-notice').hidden = false
    $('chat-notice').textContent = message
    timer = setTimeout(()=>{ $('chat-notice').hidden = true },6000)
  }
  function renderVoice() {
    const {state,muted,speaking,connected} = mic
    const active = state === 'live', waiting = state === 'joining'
    const speakers = players.filter(p=>p.voice && !p.self)
    const bar = $('voice-bar'), quick = $('quick-mic')
    bar.classList.toggle('live',active)
    bar.classList.toggle('speaking',speaking.has(me?.id))
    $('voice-action').disabled = !me
    $('voice-action').textContent = active ? 'Leave' : waiting ? 'Cancel' : 'Join voice'
    $('voice-status').textContent = active
      ? (muted ? 'Muted' : 'Mic on') + (speakers.length ? ' · ' + connected + ' connected' : '')
      : waiting ? 'Connecting…' : speakers.length ? speakers.length+' in voice' : 'Voice chat'
    const mute = $('voice-mute')
    mute.hidden = !active
    mute.textContent = muted ? 'Unmute' : 'Mute'
    quick.hidden = !active && !waiting
    quick.classList.toggle('muted',!!muted)
    quick.classList.toggle('speaking',speaking.has(me?.id))
    quick.querySelector('span').textContent = waiting ? 'Cancel voice' : muted ? 'Muted' : 'Mic on'
    quick.title = quick.ariaLabel = waiting ? 'Cancel voice' : mute.textContent+' microphone'
    const peers = $('listeners')
    peers.hidden = !active || !speakers.length
    for (const child of [...peers.children]) {
      if (!active || !speakers.some(p=>p.id === child.dataset.id)) child.remove()
    }
    if (!active) return
    for (const {name,id,color} of speakers) {
      let button = [...peers.children].find(el=>el.dataset.id === id)
      if (!button) {
        button = item('button',name)
        button.dataset.id = id
        button.style.setProperty('--tint',color)
        peers.append(button)
        button.onclick = () => {
          if (mutedPeers.has(id)) mutedPeers.delete(id)
          else mutedPeers.add(id)
          voice.mutePeer(id,mutedPeers.has(id))
          renderVoice()
        }
      }
      button.classList.toggle('speaking',speaking.has(id))
      button.ariaPressed = String(mutedPeers.has(id))
      button.title = button.ariaLabel = (mutedPeers.has(id) ? 'Unmute ' : 'Mute ')+name
    }
  }

  function refresh(self,all,status) {
    me = self
    players = all
    const total = players.length
    if (!me) voice.disconnect()
    voice.sync(me?.id,players)
    for (const id of mutedPeers) if (!players.some(p=>p.id === id)) mutedPeers.delete(id)
    const offline = status === 'solo', full = status === 'full'
    const state = me ? total+' online' : offline ? 'Offline' : full ? 'Meadow full' : status === 'connecting' ? 'Connecting…' : 'Reconnecting…'
    $('chat-button').title = 'Meadow chat (Enter) · '+ state
    $('presence').classList.toggle('online',!!me)
    $('presence').hidden = offline
    $('headcount').textContent = me ? total : ''
    $('identity').textContent = me ? me.name+' · You' : 'Solo stroll'
    $('identity').style.setProperty('--tint', me?.color || '#ffdfa2')
    $('online').textContent = state
    $('greeting-title').textContent = !me ? 'Playing solo' : total === 1 ? 'First in the meadow' : 'Say hello'
    $('greeting-text').textContent = !me
      ? offline ? 'Open the shared server link to play and chat together.' : full ? 'All 64 spots are taken. We’ll keep trying to join.' : 'Explore while we connect you to the meadow.'
      : total === 1 ? 'Friends who open this server link will appear here.' : 'Everyone in the meadow can see your messages.'
    input.disabled = !me
    input.placeholder = me ? 'Message everyone…' : 'Chat is offline'
    enableSend()
    renderVoice()
  }

  function append(row) {
    const atEnd = list.scrollTop+list.clientHeight >= list.scrollHeight-30
    $('greeting').hidden = true
    if (history.children.length >= 60) history.firstElementChild.remove()
    history.append(row)
    if (atEnd) list.scrollTop = list.scrollHeight
  }
  function event(text) { append(item('small',text)) }
  function message(player,text,at) {
    const row = item('div','')
    row.className = 'chat-line'
    const name = item('b',player.name + (player.self ? ' · You' : ''))
    name.style.color = player.color
    const time = item('time',new Date(at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}))
    row.append(name,time,item('p',text))
    append(row)
    if (player.self) list.scrollTop = list.scrollHeight
    else if (!dialog.open) {
      $('unread').hidden = false
      $('unread').textContent = ++unread > 9 ? '9+' : unread
    }
  }
  function enableSend() { $('send-message').disabled = !me || !input.value.trim() }
  input.oninput = enableSend
  $('compose').onsubmit = e => {
    e.preventDefault()
    const text = input.value.trim()
    if (!me || !text) return
    if (send({type:'chat',text})) input.value = ''
    else notify('Connection lost. Try sending again shortly.')
    enableSend()
    input.focus()
  }
  $('voice-action').onclick = () => mic.state === 'off' ? voice.join() : voice.leave()
  $('voice-mute').onclick = voice.toggleMute
  $('quick-mic').onclick = () => mic.state === 'joining' ? voice.leave() : voice.toggleMute()
  function open() {
    stop()
    dialog.showModal()
    list.scrollTop = list.scrollHeight
    unread = 0
    $('unread').hidden = true
    if (me) input.focus()
  }
  // Mobile keyboards can resize the visible area without resizing the page.
  function fitKeyboard() {
    const screen = window.visualViewport
    if (!screen || !dialog.open) return
    const inset = Math.max(0,innerHeight - screen.offsetTop - screen.height)
    dialog.style.bottom = inset > 0 ? (inset+8)+'px' : ''
    dialog.style.maxHeight = Math.max(160,screen.height-16)+'px'
    list.scrollTop = list.scrollHeight
  }
  window.visualViewport?.addEventListener('resize',fitKeyboard)
  dialog.addEventListener('close',()=>{
    dialog.style.bottom = ''
    dialog.style.maxHeight = ''
  })
  $('chat-button').onclick = open
  $('chat-close').onclick = () => dialog.close()
  dialog.addEventListener('click',event=>{
    if (event.target !== dialog) return
    const {left,right,top,bottom} = dialog.getBoundingClientRect()
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close()
  })
  return {open,refresh,event,message,notify,voice,get speaking(){return mic.speaking}}
}
