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
  const threads=new Map(), directory=new Map(), chosen=new Set()
  const key=members=>members ? members.join(',') : 'public'
  function thread(members){
    const id=key(members)
    if(!threads.has(id)){
      if(threads.size>=32){
        const oldest=[...threads.values()].find(t=>t.members && t!==active && t!==callThread)
        if(oldest){oldest.tab.remove();threads.delete(oldest.id)}
      }
      const tab=item('button','')
      const t={id,members,tab,rows:[],unread:0,top:0,follow:true,draft:''}
      tab.onclick=()=>select(t)
      threads.set(id,t)
      $('threads').append(tab)
    }
    return threads.get(id)
  }
  const meadow=thread()
  let active=meadow,callThread=meadow,me,players=[],timer,mic={state:'off',speaking:new Set()}
  const picking=()=>!$('choose-players').hidden
  const visible=()=>dialog.open && !picking()
  function threadName(t){
    if(!t.members)return 'Everyone'
    return t.members.filter(id=>id!==me?.id).map(id=>{
      const player=directory.get(id)
      if(!player)return 'Offline'
      const duplicate=players.some(p=>p.id!==id && p.name===player.name)
      return duplicate || player.name==='Everyone' ? '@'+player.username : player.name
    }).join(', ')
  }
  const eligible=t=>!!me && (!t.members || t.members.every(id=>players.some(p=>p.id===id)))
  const voiceRoster=(target=callThread)=>players.map(p=>({...p,voice:!!p.voice && (Array.isArray(p.voice)?key(p.voice):'public')===target.id}))
  const voice = createVoice({send:packet=>send(packet.type==='voice'?{...packet,members:callThread.members}:packet),notify,onChange:state=>{
    mic = state
    renderVoice()
  }})
  function avatar(player){
    const el=item('i','')
    el.className='chat-avatar'
    el.style.backgroundColor=player.color
    el.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11C3 0 10-2 11 10h2c1-12 8-10 4 1 5 4 3 10-5 10S2 15 7 11Z"/><path d="M9 15v.5m6-.5v.5m-3 2v.2"/></svg>'
    return el
  }

  function badges(){
    let unread=0
    for(const t of threads.values()){
      const title=threadName(t)
      t.tab.title=title
      t.tab.setAttribute('aria-pressed',String(t===active))
      t.tab.replaceChildren(item('span',title))
      if(t.unread)t.tab.append(item('sup',t.unread))
      unread+=t.unread
    }
    $('threads').hidden=threads.size===1
    $('unread').hidden=!unread
    $('unread').textContent=unread>9?'9+':unread
    $('jump-latest').hidden=!active.unread
  }

  function layout(){
    const privateChat=!!active.members
    dialog.classList.toggle('private-chat',privateChat)
    $('chat-title').textContent=privateChat?'Private chat':'Live chat'
    history.ariaLabel=privateChat?'Private messages with '+threadName(active):'Meadow messages'
    $('greeting').hidden=!!active.rows.length
    const solo=players.length===1
    $('greeting-title').textContent=!me?'Playing solo':privateChat?'Just between you':solo?'First in the meadow':'Say hello'
    $('greeting-text').textContent=!me?'Connect to the shared meadow to chat.':privateChat?'Only the selected players can see these messages.':solo?'Share the link to invite friends.':'Everyone in the meadow can see your messages.'
    $('identity').textContent=privateChat?threadName(active):me ? me.name+' · You' : 'Solo stroll'
    $('identity').title=privateChat?active.members.map(id=>'@'+(directory.get(id)?.username||'offline')).join(', '):me?.username||''
    $('new-chat').disabled=!me
    input.disabled=!eligible(active)
    input.placeholder=!me?'Chat is offline':input.disabled?'Waiting for players to return…':privateChat?'Private message…':'Message everyone…'
    input.ariaLabel=input.placeholder
    enableSend()
    badges()
    renderVoice()
  }

  function picker(open){
    if(open===picking())return
    if(open){chosen.clear();options()}
    $('choose-players').hidden=!open
    $('new-chat').setAttribute('aria-expanded',String(open))
    dialog.classList.toggle('picking',open)
    if(!open)restore()
  }
  function options(){
    const box=$('player-options')
    const others=players.filter(p=>!p.self)
    for(const id of chosen)if(!others.some(p=>p.id===id))chosen.delete(id)
    box.replaceChildren()
    if(!others.length)box.append(item('p','You’re the only rabbit here. Invite a friend to start a private chat.'))
    function count(){
      $('picked').textContent=chosen.size+' / 7'
      $('start-chat').disabled=!chosen.size
      for(const input of box.querySelectorAll('input'))input.disabled=!input.checked && chosen.size>=7
    }
    for(const p of others){
      const label=item('label',''),check=item('input','')
      check.type='checkbox'
      check.checked=chosen.has(p.id)
      check.onchange=()=>{if(check.checked)chosen.add(p.id);else chosen.delete(p.id);count()}
      label.append(avatar(p),item('span',p.name),item('small','@'+p.username),check)
      box.append(label)
    }
    count()
  }
  $('new-chat').onclick=()=>picker(!picking())
  $('cancel-pick').onclick=()=>picker(false)
  $('start-chat').onclick=()=>{
    if(chosen.size && me)select(thread([me.id,...chosen].sort()))
  }
  function notify(message) {
    clearTimeout(timer)
    $('chat-notice').hidden = false
    $('chat-notice').textContent = message
    timer = setTimeout(()=>{ $('chat-notice').hidden = true },6000)
  }
  function renderVoice() {
    const {state,muted,speaking,connected} = mic
    const live = state === 'live', waiting = state === 'joining'
    const speakers=voiceRoster(live||waiting?callThread:active).filter(p=>p.voice && !p.self)
    const bar = $('voice-bar'), quick = $('quick-mic')
    bar.classList.toggle('live',live)
    bar.classList.toggle('speaking',speaking.has(me?.id))
    $('voice-action').disabled = !live && !waiting && !eligible(active)
    $('voice-action').textContent = live ? 'Leave' : waiting ? 'Cancel' : 'Join voice'
    $('voice-status').textContent = live
      ? (muted ? 'Muted' : 'Mic on') + (speakers.length ? ' · ' + connected + ' connected' : '')
      : waiting ? 'Connecting…' : speakers.length ? speakers.length+' in voice' : 'Voice chat'
    const mute = $('voice-mute')
    mute.hidden = !live
    mute.textContent = muted ? 'Unmute' : 'Mute'
    quick.hidden = !live && !waiting
    quick.classList.toggle('muted',!!muted)
    quick.classList.toggle('speaking',speaking.has(me?.id))
    quick.querySelector('span').textContent = waiting ? 'Cancel voice' : muted ? 'Muted' : 'Mic on'
    quick.title = quick.ariaLabel = waiting ? 'Cancel voice' : mute.textContent+' microphone'
    const peers = $('listeners')
    peers.hidden = !live || !speakers.length
    for (const child of [...peers.children]) {
      if (!live || !speakers.some(p=>p.id === child.dataset.id)) child.remove()
    }
    if (!live) return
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
    me=self
    players=all
    if(!me)voice.disconnect()
    const keep=new Set(players.map(p=>p.id))
    for(const t of threads.values())for(const id of t.members||[])keep.add(id)
    for(const id of directory.keys())if(!keep.has(id))directory.delete(id)
    for(const {id,name,username} of players)directory.set(id,{name,username})
    for(const p of players)if(Array.isArray(p.voice))thread(p.voice)
    if(mic.state==='off')callThread=active
    voice.sync(me?.id,voiceRoster())
    for(const id of mutedPeers)if(!players.some(p=>p.id===id))mutedPeers.delete(id)
    const offline=status==='solo'
    const state=me ? players.length+' online' : offline?'Offline':status==='full'?'Meadow full':status==='connecting'?'Connecting…':'Reconnecting…'
    $('chat-button').title='Live chat (Enter) · '+state
    $('presence').classList.toggle('online',!!me)
    $('presence').hidden=offline
    $('headcount').textContent=me?players.length:''
    $('identity').style.setProperty('--tint',me?.color||'#ffdfa2')
    $('online').textContent=state
    if(picking())options()
    layout()
  }
  function bottom(){
    active.follow=true
    list.scrollTop=list.scrollHeight
    active.top=list.scrollTop
    if(active.unread){active.unread=0;badges()}
  }
  function restore(){
    if(!visible())return
    if(active.follow)bottom()
    else list.scrollTop=active.top
  }
  list.onscroll=()=>{
    if(!visible())return
    active.top=list.scrollTop
    active.follow=list.scrollHeight-list.scrollTop-list.clientHeight<=8
    if(active.follow && active.unread){active.unread=0;badges()}
  }
  new ResizeObserver(()=>{if(visible() && active.follow)bottom()}).observe(list)
  $('jump-latest').onclick=bottom
  function select(t){
    if(t!==callThread && mic.state!=='off'){
      voice.leave()
      notify('Voice ended when you changed chats.')
    }
    active.draft=input.value
    active=t
    history.replaceChildren(...t.rows)
    input.value=t.draft
    picker(false)
    layout()
    resize()
    restore()
    active.tab.scrollIntoView({block:'nearest',inline:'nearest'})
    if(!input.disabled)input.focus({preventScroll:true})
  }
  function append(t,row,alert=false){
    const here=t===active && visible()
    const follow=here && t.follow
    t.rows.push(row)
    if(t.rows.length>120){
      const first=t.rows.shift()
      const h=first.offsetHeight
      first.remove()
      if(!t.follow)t.top=Math.max(0,t.top-h)
    }
    if(t===active){
      $('greeting').hidden=true
      history.append(row)
      if(here){
        row.classList.add('arrive')
        row.onanimationend=()=>row.classList.remove('arrive')
        if(follow)bottom()
        else list.scrollTop=t.top
      }
    }
    if(alert && !follow){t.unread++;badges()}
  }
  function event(text){append(meadow,item('small',text))}
  function call(player,members,enabled){
    append(thread(members),item('small',player.name+(enabled?' joined private voice. Join to talk.':' left voice.')),enabled)
  }
  function message(player,text,at,members){
    const row=item('div','')
    row.className='chat-line'
    const name=item('b',player.name+(player.self?' · You':''))
    name.style.color=player.color
    name.title='@'+player.username
    const time=item('time',new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}))
    const content=item('div','')
    content.append(name,item('p',text))
    row.append(avatar(player),content,time)
    append(thread(members),row,!player.self)
  }
  function enableSend(){ $('send-message').disabled=input.disabled||!input.value.trim() }
  function resize(){
    input.style.height='auto'
    input.style.height=Math.min(86,input.scrollHeight)+'px'
    enableSend()
  }
  input.oninput=resize
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
      e.preventDefault()
      if(!e.repeat)$('compose').requestSubmit()
    }
  }
  $('compose').onsubmit=e=>{
    e.preventDefault()
    const text=input.value.trim()
    if(!text||!eligible(active))return
    if(send({type:'chat',text,members:active.members}))input.value=''
    else notify('Connection lost. Try sending again shortly.')
    resize()
    input.focus()
  }
  $('voice-action').onclick=()=>{
    if(mic.state!=='off')return voice.leave()
    if(!eligible(active))return
    callThread=active
    voice.sync(me.id,voiceRoster())
    voice.join()
  }
  $('voice-mute').onclick = voice.toggleMute
  $('quick-mic').onclick = () => mic.state === 'joining' ? voice.leave() : voice.toggleMute()
  function open() {
    stop()
    dialog.showModal()
    picker(false)
    resize()
    restore()
    if (me) input.focus()
  }
  // Mobile keyboards can resize the visible area without resizing the page.
  function fitKeyboard() {
    const screen = window.visualViewport
    if (!screen || !dialog.open) return
    const inset = Math.max(0,innerHeight - screen.offsetTop - screen.height)
    dialog.style.bottom = inset > 0 ? (inset+8)+'px' : ''
    dialog.style.maxHeight = Math.max(160,screen.height-16)+'px'
    restore()
  }
  window.visualViewport?.addEventListener('resize',fitKeyboard)
  dialog.addEventListener('close',()=>{
    picker(false)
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
  return {open,refresh,event,message,call,notify,voice,get speaking(){return mic.speaking}}
}
