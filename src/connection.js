// Each tab owns its own token. A short interruption can resume the same rabbit,
// while new tabs and reloads start as new visitors.
export function connect({receive, status}) {
  const hosted = /^https?:$/.test(location.protocol) && 'WebSocket' in window
  let socket, token, selfId, retry, watchdog, seen, attempts = 0, joined = false, suspended = false
  let replacement, rotationTimer
  let finish
  const ready = new Promise(resolve => { finish = resolve })

  function send(packet) {
    if (!joined || socket?.readyState !== WebSocket.OPEN) return false
    if (socket.bufferedAmount > 128 * 1024) {
      drop()
      return false
    }
    socket.send(JSON.stringify(packet))
    return true
  }

  function cancelRotation() {
    clearTimeout(rotationTimer)
    const pending = replacement
    replacement = null
    pending?.close()
  }

  function drop(state='reconnecting') {
    cancelRotation()
    const old = socket
    socket = null
    joined = false
    clearTimeout(retry)
    clearInterval(watchdog)
    old?.close()
    finish()
    status(state)
    if (!suspended && navigator.onLine) {
      const delay = Math.min(16000, 800 * 2 ** attempts++) * (.8 + Math.random() * .4)
      retry = setTimeout(open, delay)
    }
  }

  function newSocket() {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:'
    return new WebSocket(scheme + '//' + location.host + '/meadow')
  }

  // The host has a per-connection time limit. Keep the current transport in
  // service until its successor has authenticated as the same active rabbit.
  function rotate(attempt=0) {
    if (replacement || !joined || socket?.readyState !== WebSocket.OPEN) return
    clearTimeout(rotationTimer)
    const current = socket
    function failed() {
      cancelRotation()
      if (attempt < 2) rotationTimer = setTimeout(()=>rotate(attempt+1),1000*(attempt+1))
    }
    try { replacement = newSocket() } catch { return failed() }
    const next = replacement
    rotationTimer = setTimeout(failed,7500)
    next.onclose = () => { if (next === replacement) failed() }
    next.onopen = () => {
      if (next === replacement) next.send(JSON.stringify({type:'hello',token,rotate:true}))
    }
    next.onmessage = event => {
      if (next !== replacement) return
      if (current.readyState !== WebSocket.OPEN) return drop()
      let packet
      try { packet = JSON.parse(event.data) } catch { return failed() }
      if (packet?.type !== 'welcome' || !packet.resumed || !packet.rotated ||
          packet.self?.id !== selfId || !Array.isArray(packet.players)) return failed()
      clearTimeout(rotationTimer)
      replacement = null
      token = packet.token ?? token
      watch(next)
      current.close()
      receive(packet)
    }
  }

  function open() {
    if (suspended || socket) return
    clearTimeout(retry)
    if (!navigator.onLine) return drop()
    let ws
    try { ws = newSocket() } catch { return drop() }
    watch(ws)
    ws.onopen = () => {
      if (socket === ws) ws.send(JSON.stringify({type:'hello', token}))
    }
    watchdog = setInterval(() => {
      if (Date.now() - seen > (joined ? 24000 : 8000)) drop()
      else if (joined) send({type:'ping'})
    }, 6000)
  }

  function watch(ws) {
    socket = ws
    seen = Date.now()
    ws.onmessage = event => {
      if (socket !== ws) return
      seen = Date.now()
      let packet
      try { packet = JSON.parse(event.data) } catch { return drop() }
      if (packet?.type === 'rotate') return rotate()
      if (!packet?.type) return drop()
      if (packet.type === 'welcome') {
        if (joined) return
        token = packet.token
        selfId = packet.self.id
        joined = true
        attempts = 0
        finish()
      }
      if (joined || packet.type === 'error') receive(packet)
    }
    ws.onclose = e => {
      if(socket !== ws)return
      if([4401,4409,4001].includes(e.code)){
        suspended=true
        return drop(e.code===4401?'expired':'occupied')
      }
      drop(e.code === 1013 ? 'full' : 'reconnecting')
    }
  }

  if (hosted) {
    status('connecting')
    // A cold server may need time to initialize terrain before placing us.
    setTimeout(finish, 5000)
    open()
    window.addEventListener('offline', () => drop())
    window.addEventListener('online', open)
    window.addEventListener('pagehide', () => {
      suspended = true
      send({type:'leave'})
      drop()
    })
    window.addEventListener('pageshow', event => {
      if (event.persisted) {
        suspended = false
        open()
      }
    })
  } else {
    status('solo')
    finish()
  }
  return {ready, send}
}
