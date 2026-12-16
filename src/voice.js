function iceConfig() {
  const value = import.meta.env?.VITE_ICE_SERVERS
  const iceServers = value ? JSON.parse(value) : [{ urls: 'stun:stun.l.google.com:19302' }]
  if (!Array.isArray(iceServers)) throw new Error('Expected an array of ICE servers')
  if (value) new RTCPeerConnection({ iceServers }).close()
  return { iceServers }
}

export function createVoice({ send, onChange, notify }) {
  const peers = new Map(), levels = new Map(), silenced = new Set()
  let self, participants = new Set(), state = 'off', generation = 0
  let config, stream, context, meter, admissionTimer, muted = false
  let speaking = new Set()

  function report() {
    let connected = 0
    for (const peer of peers.values()) if (peer.pc.connectionState === 'connected') connected++
    onChange({ state, muted, speaking: new Set(speaking), connected })
  }

  // Meters have no output route. Only remote audio elements play through the speakers.
  function measure(id, media) {
    if (!context) return
    try {
      const source = context.createMediaStreamSource(media), analyser = context.createAnalyser()
      analyser.fftSize = 512
      source.connect(analyser)
      levels.set(id, { source, analyser, samples: new Float32Array(analyser.fftSize), until: 0 })
    } catch { /* Voice still works without activity indicators. */ }
  }

  function sample() {
    const now = performance.now(), active = new Set()
    for (const [id, level] of levels) {
      if (id === self ? muted : silenced.has(id)) continue
      level.analyser.getFloatTimeDomainData(level.samples)
      let power = 0
      for (const s of level.samples) power += s * s
      if (power > level.samples.length * 0.0003) level.until = now + 250
      if (level.until > now) active.add(id)
    }
    if (speaking.size === active.size && [...active].every(id => speaking.has(id))) return
    speaking = active
    report()
  }

  function drop(id) {
    const peer = peers.get(id)
    if (!peer) return
    peers.delete(id)
    clearTimeout(peer.timer)
    levels.get(id)?.source.disconnect()
    levels.delete(id)
    speaking.delete(id)
    if (peer.audio) {
      if (peer.playback) window.removeEventListener('click', peer.playback)
      peer.audio.pause()
      peer.audio.srcObject = null
    }
    for (const receiver of peer.pc.getReceivers()) receiver.track?.stop()
    peer.pc.close()
  }

  function shutdown(announce) {
    if (state === 'off') return
    generation++
    const wasPresent = !!stream
    state = 'off'
    muted = false
    clearTimeout(admissionTimer)
    clearInterval(meter)
    for (const id of peers.keys()) drop(id)
    stream?.getTracks().forEach(track => track.stop())
    stream = null
    levels.get(self)?.source.disconnect()
    levels.clear()
    speaking.clear()
    context?.close().catch(() => {})
    context = null
    if (announce && wasPresent) send({ type: 'voice', enabled: false })
    report()
  }

  function leave() { shutdown(true) }
  function disconnect() { shutdown(false) }

  async function join() {
    if (state !== 'off') return
    if (!self) return notify('Connect to the valley before joining voice.')
    if (!window.isSecureContext) return notify('Voice needs HTTPS or localhost for microphone access.')
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection)
      return notify('This browser does not support voice chat.')
    try { config = iceConfig() } catch { return notify('Check the voice server configuration.') }

    const attempt = ++generation
    state = 'joining'
    report()
    try {
      context = new AudioContext()
      context.resume().catch(() => {})
    } catch { /* AudioContext is optional. */ }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false
      })
      if (attempt !== generation) return media.getTracks().forEach(track => track.stop())
      stream = media
      const track = stream.getAudioTracks()[0]
      if (!track || track.readyState === 'ended') throw new Error('Microphone unavailable')
      track.onended = () => {
        if (attempt !== generation) return
        leave()
        notify('Your microphone disconnected. Voice chat ended.')
      }
    } catch (error) {
      if (attempt !== generation) return
      disconnect()
      return notify(error.name === 'NotAllowedError'
        ? 'Allow microphone access in your browser to join voice.'
        : 'Could not open your microphone. Check your input device.')
    }
    admissionTimer = setTimeout(() => {
      leave()
      notify('Voice chat took too long to connect. Try again.')
    }, 10000)
    if (!send({ type: 'voice', enabled: true })) {
      disconnect()
      notify('Reconnect to the valley to use voice.')
    }
  }

  function toggleMute() {
    if (state !== 'live') return
    muted = !muted
    stream.getAudioTracks().forEach(track => { track.enabled = !muted })
    if (muted) speaking.delete(self)
    report()
  }

  function mutePeer(id, muted) {
    if (muted) silenced.add(id)
    else silenced.delete(id)
    const audio = peers.get(id)?.audio
    if (audio) audio.muted = muted
    if (muted && speaking.delete(id)) report()
  }

  // Each pair has one caller, even after a network interruption. A fresh offer
  // replaces the old connection on the answerer's side, without offer collisions.
  const calls = id => String(self) < String(id)
  function open(id, retry = 0) {
    drop(id)
    const pc = new RTCPeerConnection(config)
    const peer = { pc, retry, pending: [], queue: Promise.resolve(), outgoing: [] }
    peers.set(id, peer)
    const current = () => peers.get(id) === peer
    function transmit(data) {
      if (current()) send({ type: 'signal', to: id, data })
    }
    function reconnect() {
      if (!current() || !calls(id)) return
      if (peer.retry < 2) open(id, peer.retry + 1)
      else {
        clearTimeout(peer.timer)
        notify('Could not reach every rabbit. Rejoin voice to try again.')
      }
    }
    pc.onconnectionstatechange = () => {
      if (!current()) return
      if (pc.connectionState === 'connected') {
        clearTimeout(peer.timer)
        peer.retry = 0
      } else if (['disconnected', 'failed'].includes(pc.connectionState)) {
        clearTimeout(peer.timer)
        peer.timer = setTimeout(reconnect, pc.connectionState === 'failed' ? 1000 : 5000)
      }
      report()
    }
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return
      const data = { candidate: candidate.toJSON() }
      if (peer.outgoing) peer.outgoing.push(data)
      else transmit(data)
    }
    pc.ontrack = ({ track, streams }) => {
      if (!current() || track.kind !== 'audio' || peer.audio) return
      const audio = peer.audio = new Audio()
      audio.muted = silenced.has(id)
      audio.srcObject = streams[0] || new MediaStream([track])
      measure(id, audio.srcObject)
      audio.play().catch(error => {
        if (current() && error.name === 'NotAllowedError') {
          notify('Tap the valley to enable voice playback.')
          peer.playback = () => audio.play().catch(() => {})
          window.addEventListener('click', peer.playback, { once: true })
        }
      })
    }
    pc.addTrack(stream.getAudioTracks()[0], stream)
    async function describe() {
      await pc.setLocalDescription()
      if (!current()) return
      const { type, sdp } = pc.localDescription
      transmit({ description: { type, sdp } })
      // The answerer creates its connection on receipt of the offer.
      peer.outgoing.forEach(transmit)
      peer.outgoing = null
    }
    async function receive({ description, candidate }) {
      if (!current()) return
      if (description) {
        await pc.setRemoteDescription(description)
        if (!current()) return
        if (description.type === 'offer') await describe()
        for (const ice of peer.pending) await pc.addIceCandidate(ice)
        peer.pending.length = 0
      } else if (candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(candidate)
        else if (peer.pending.length < 64) peer.pending.push(candidate)
      }
    }
    peer.receive = data => {
      peer.queue = peer.queue.then(() => receive(data)).catch(() => {})
    }
    if (calls(id)) {
      peer.timer = setTimeout(reconnect, 15000)
      peer.queue = describe().catch(() => {})
    }
    return peer
  }

  function signal(from, data) {
    if (state !== 'live' || !participants.has(from) || from === self) return
    let peer = peers.get(from)
    if (data?.description) {
      if (data.description.type !== (calls(from) ? 'answer' : 'offer')) return
      if (!calls(from)) peer = open(from)
    } else if (!data?.candidate) return
    peer?.receive(data)
  }

  function sync(selfId, players) {
    if (self !== selfId) disconnect()
    self = selfId
    participants = new Set(players.filter(player => player.voice).map(player => player.id))
    for (const id of silenced) if (!players.some(player => player.id === id)) silenced.delete(id)
    if (state === 'joining' && stream && participants.has(self)) {
      clearTimeout(admissionTimer)
      state = 'live'
      measure(self, stream)
      if (context) meter = setInterval(sample, 100)
    }
    if (state !== 'live') return
    if (!participants.has(self)) return disconnect()
    for (const id of peers.keys()) if (!participants.has(id)) drop(id)
    for (const id of participants) {
      if (id !== self && calls(id) && !peers.has(id)) open(id)
    }
    report()
  }

  window.addEventListener('pagehide', leave)
  return { join, leave, toggleMute, sync, signal, disconnect, mutePeer }
}
