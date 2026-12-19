import {cabins,nearDoor,doorBlocked} from './world.js'

export function cabinDoors(controls,rabbit,send){
  const button=document.getElementById('door'), label=button.querySelector('span')
  const doors=controls.doors
  let room=-1,next=0,message='',until=0,online=false
  const solo=location.protocol==='file:'
  function refresh(){
    const {x,z}=rabbit.root.position
    room=cabins.findIndex(([px,pz],id)=>Math.abs(px-x)<7 && Math.abs(pz-z)<7 && nearDoor(id,x,z))
    button.hidden=room<0 || (!online&&!solo)
    if(button.hidden)return
    const state=doors[room]
    const text=performance.now()<until?message:state?.open?'Close doors':'Open doors'
    if(label.textContent!==text)label.textContent=text
    button.disabled=controls.rooted || performance.now()-state?.since<650
  }
  function notice(text){
    message=text
    until=performance.now()+1550
    refresh()
  }
  function receive(state){
    doors[state.cabin]={...state,since:performance.now()}
    until=0
    refresh()
  }
  function use(){
    refresh()
    if(button.hidden||button.disabled)return
    const open=!doors[room]?.open
    const {x,z}=rabbit.root.position
    if(doorBlocked(room,x,z,open))return notice(open?'Step away from the hinges':'Step clear of the doorway')
    const event={type:'door',cabin:room,open}
    if(solo)receive(event)
    else send(event)
  }
  button.onclick=use
  return {
    use,receive,notice,
    sync(snapshot){
      online=!!snapshot
      if(snapshot){
        doors.length=0
        for(const state of snapshot)doors[state.cabin]=state
      }
      refresh()
    },
    update(){
      const now=performance.now()
      if(now>=next){refresh();next=now+90}
    }
  }
}
