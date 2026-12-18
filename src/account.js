import {$} from './play.js'
import './account.css'

async function request(data) {
  const response=await fetch('/api/account', {
    method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',
    ...(data && {headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),
    signal:AbortSignal.timeout(18000)
  })
  const result=await response.json()
  if(!response.ok)throw new Error(result.error || 'Please try again.')
  return result.player
}

export function accountGate(controls,rabbit) {
  if(location.protocol==='file:')return {ready:Promise.resolve(),enter(){},lock(){},waiting(){}}
  const modal=$('welcome'), form=$('account-form'), fields=$('account-fields')
  const submit=$('enter'), mode=$('account-mode'), message=$('account-error')
  const field=name=>form.elements.namedItem(name)
  let resolve,login=false,locked=false,busy=false,player
  const ready=new Promise(done=>{resolve=done})
  const error=text=>{message.hidden=!text;message.textContent=text}
  function show(){
    controls.stop()
    rabbit.root.visible=false
    $('hud').hidden=true
    if(!modal.open)modal.showModal()
  }
  function layout(signIn){
    login=signIn
    error('')
    fields.hidden=false
    mode.parentElement.hidden=false
    $('welcome-title').textContent=login?'Welcome back':'Join the meadow'
    for(const name of ['name','email']){
      const input=field(name)
      input.disabled=input.parentElement.hidden=login
    }
    field('username').placeholder=login?'Your username':'Choose a unique username'
    field('password').value=''
    field('password').autocomplete=login?'current-password':'new-password'
    field('password').placeholder=login?'Your password':'Create a password'
    mode.previousElementSibling.textContent=login?'New to Rabitcon?':'Already have a rabbit?'
    mode.textContent=login?'Sign up':'Log in'
    submit.textContent='Enter Rabitcon'
    submit.disabled=mode.disabled=busy=false
  }
  function waiting(state){
    if(!modal.open)return
    fields.hidden=mode.parentElement.hidden=true
    submit.disabled=busy=true
    $('welcome-title').textContent=player?'Welcome, '+player.name:'Rabitcon'
    submit.textContent=state==='full'?'Meadow full · Retrying…':state==='reconnecting'?'Reconnecting…':'Entering the meadow…'
    $('gate-logout').hidden=!player
  }
  function accept(profile){
    player=profile
    field('password').value=''
    if(locked)return location.reload()
    waiting()
    resolve()
  }
  function enter(identity){
    if(identity.id!==player?.id)return location.reload()
    modal.close()
    form.reset()
    $('hud').hidden=false
    rabbit.root.visible=true
    $('account-row').hidden=false
    $('account-name').textContent='@'+identity.username
  }
  function lock(state){
    locked=true
    for(const d of document.querySelectorAll('dialog[open]'))if(d!==modal)d.close()
    show()
    layout(true)
    if(state==='occupied'){
      fields.hidden=mode.parentElement.hidden=true
      $('welcome-title').textContent='Rabbit already online'
      for(const input of fields.querySelectorAll('input'))input.disabled=true
      submit.textContent='Try again'
      error('Close the other tab or device, then try again here.')
      $('gate-logout').hidden=false
    }else{
      $('gate-logout').hidden=true
      error('Your session ended. Log in to return to the meadow.')
    }
  }
  modal.oncancel=e=>e.preventDefault()
  mode.onclick=()=>{layout(!login);field(login?'username':'name').focus()}
  form.onsubmit=async event=>{
    event.preventDefault()
    if(busy)return
    if(fields.hidden)return location.reload()
    error('')
    submit.disabled=mode.disabled=busy=true
    submit.textContent='Please wait…'
    try {
      const data=Object.fromEntries(new FormData(form))
      accept(await request({...data,action:login?'login':'register'}))
    }catch(e){
      submit.disabled=mode.disabled=busy=false
      submit.textContent='Enter Rabitcon'
      error(e.name==='Error'?e.message:'Could not reach Rabitcon. Try again.')
    }
  }
  $('gate-logout').onclick=$('logout').onclick=async event=>{
    const button=event.currentTarget
    button.disabled=true
    try { await request({action:'logout'});location.reload() }
    catch {button.disabled=false;button.textContent='Retry logout'}
  }
  show()
  waiting()
  request().then(data=>data?accept(data):layout(false)).catch(()=>{
    layout(false)
    error('Could not check your session. Try logging in.')
  })
  return {ready,enter,lock,waiting}
}
