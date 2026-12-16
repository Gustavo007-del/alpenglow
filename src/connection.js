// Each tab owns its own token. A short interruption can resume the same rabbit,
// while new tabs and reloads start as new visitors.
export function connect({receive, status}) {
  const hosted = /^https?:$/.test(location.protocol) && 'WebSocket' in window
  let socket, token, retry, watchdog, attempts = 0, joined = false, suspended = false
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

  function drop(state='reconnecting') {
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

  function open() {
    if (suspended || socket) return
    clearTimeout(retry)
    if (!navigator.onLine) return drop()
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:'
    try {
      socket = new WebSocket(scheme + '//' + location.host + '/meadow')
    } catch {
      return drop()
    }
    const ws = socket
    let seen = Date.now()
    ws.onopen = () => {
      if (socket === ws) ws.send(JSON.stringify({type:'hello', token}))
    }
    ws.onmessage = event => {
      if (socket !== ws) return
      seen = Date.now()
      let packet
      try { packet = JSON.parse(event.data) } catch { return drop() }
      if (packet.type === 'welcome') {
        token = packet.token
        joined = true
        attempts = 0
        finish()
      }
      if (joined || packet.type === 'error') receive(packet)
    }
    ws.onclose = e => { if (socket === ws) drop(e.code === 1013 ? 'full' : 'reconnecting') }
    watchdog = setInterval(() => {
      if (Date.now() - seen > (joined ? 24000 : 8000)) drop()
      else if (joined) send({type:'ping'})
    }, 6000)
  }

  if (hosted) {
    status('connecting')
    setTimeout(finish, 1300)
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
