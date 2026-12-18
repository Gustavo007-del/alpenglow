const maxSpeakers = 8

// Rebuild the signaling message from known WebRTC fields. Never forward arbitrary
// client objects or trust a sender ID supplied by the client.
function signalingData(data) {
  if (!data || typeof data !== 'object') return
  if (data.description) {
    const { type, sdp } = data.description
    if (type !== 'offer' && type !== 'answer') return
    if (typeof sdp !== 'string' || !sdp || Buffer.byteLength(sdp) > 16384) return
    return { description: { type, sdp } }
  }
  if (data.candidate === null) return { candidate: null }
  if (!data.candidate) return
  const { candidate, sdpMid, sdpMLineIndex, usernameFragment } = data.candidate
  if (typeof candidate !== 'string' || candidate.length > 2048) return
  if (sdpMid != null && (typeof sdpMid !== 'string' || sdpMid.length > 256)) return
  if (usernameFragment != null && (typeof usernameFragment !== 'string' || usernameFragment.length > 256)) return
  if (sdpMLineIndex != null && !(Number.isInteger(sdpMLineIndex) && sdpMLineIndex >= 0 && sdpMLineIndex <= 65535)) return
  return { candidate: { candidate, sdpMid, sdpMLineIndex, usernameFragment } }
}

export const sameCall=(a,b)=>!!a && !!b && (a===b || (Array.isArray(a) && Array.isArray(b) && a.join(',')===b.join(',')))

export function voiceEvent(id,enabled,scope) {
  return {type:'voice',id,enabled,...(Array.isArray(scope)?{members:scope}:{})}
}

export function setVoice(peer, enabled, online, broadcast, reply,scope) {
  const { id } = peer.player
  const state = voiceEvent(id,enabled,scope)
  if (!!peer.player.voice === enabled) return reply(state)
  if (enabled) {
    const full = [...online.values()].filter(p => sameCall(p.player.voice,scope)).length >= maxSpeakers
    if (full || !peer.allowVoice()) {
      reply({ type: 'voice', id, enabled: false })
      return reply({
        type: 'error',
        message: full ? 'Voice is full. Up to 8 rabbits can talk at once.' : 'Wait a moment before rejoining voice.'
      })
    }
  }
  peer.player.voice = enabled && scope
  broadcast(state)
}

export function signal(peer, message, online, send, relay) {
  if (!peer.player.voice || !peer.allowSignal()) return
  const target = online.get(message.to)
  if (target === peer || typeof message.to !== 'string' || message.to.length > 36) return
  const data = signalingData(message.data)
  if (!data) return
  const event = { type: 'signal', from: peer.player.id, data }
  const scope=peer.player.voice
  if(Array.isArray(scope) && !scope.includes(message.to)) return
  if (sameCall(target?.player.voice,scope)) send(target.socket,event)
  else if (!target) relay?.({...event,to:message.to,scope})
}
