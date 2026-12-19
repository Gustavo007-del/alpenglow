import './map.css'
import { cabins, clamp, height, lake, mix, noise, random, smooth } from './world.js'
import {launch,landing} from './zipline-path.js'
import {dock} from './dock.js'
import {shop} from './shop-site.js'

// North is -Z. Both the relief plate and the overlays use world metres.
const radius = 310
const span = 2 * radius

// Cache the expensive ink and relief work once, on the first map visit.
function drawTerrain(trees) {
  const plate = document.createElement('canvas')
  const size = plate.width = plate.height = 1024
  const ctx = plate.getContext('2d')
  const img = ctx.createImageData(size, size)
  const rand = random(7349)
  const heights = new Float32Array(size * size)
  const density = new Float32Array(size * size)
  const woods = trees.filter(t => Math.max(Math.abs(t.x), Math.abs(t.z)) < radius + 10)
  const shore = []
  for (const tree of woods) {
    const x = (tree.x + radius) * size / span, z = (tree.z + radius) * size / span
    const r = (5 + tree.h * 1.2) * size / 1240
    for (let j = Math.max(0, Math.floor(z-r)); j < Math.min(size,z+r); ++j) {
      for (let i = Math.max(0, Math.floor(x-r)); i < Math.min(size,x+r); ++i) {
        const w = Math.max(0, 1 - ((x-i)**2 + (z-j)**2) / (r*r))
        density[i + j*size] += w*w
      }
    }
  }
  for (let j = 0; j < size; ++j) for (let i = 0; i < size; ++i) {
    heights[i + j*size] = height(i*span/size - radius, j*span/size - radius)
  }
  for (let j = 0, n = 0; j < size; ++j) for (let i = 0; i < size; ++i, ++n) {
    const h = heights[n]
    const dx = i ? h - heights[n-1] : 0
    const dz = j ? h - heights[n-size] : 0
    const contour = Math.abs(h - 5*Math.round(h/5))
    const ink = clamp(1 - contour/(.025 + (Math.abs(dx) + Math.abs(dz))*.85))
    const grain = (rand()-.5)*14 + noise(i*.08,j*.08)*4
    const relief = clamp((dx + dz)*72, -39, 46)
    let red, green, blue
    if (h < 0) {
      if (h > -.22) shore.push({x:i*span/size-radius, z:j*span/size-radius})
      const depth = smooth(0,12,-h)**.52
      const light = grain + 6*Math.sin(j*1.5 + noise(i*.03,j*.1)*4) - ink*11
      red = mix(178,62,depth) + light
      green = mix(211,128,depth) + light
      blue = mix(203,146,depth) + light
    } else {
      const forest = (1 - 1/(1 + density[n]*1.5)) * smooth(0,1,h)
      const ochre = smooth(30,85,h)
      const light = relief + grain - ink*25 + 24*smooth(1.4,.2,h)
      red = mix(231-ochre*13,81,forest) + light
      green = mix(217-ochre*35,122,forest) + light
      blue = mix(155-ochre*15,89,forest) + light
    }
    img.data[4*n] = red
    img.data[4*n+1] = green
    img.data[4*n+2] = blue
    img.data[4*n+3] = 255
  }
  ctx.putImageData(img,0,0)
  // Small, two-tone engraved conifers, painted from the northern slope forward.
  woods.sort((a,b) => a.z-b.z)
  const highlight = new Path2D('M0 -7.8 L-1.6 -5 H-1 L-2.2 -3 H-1 L-2.7 -1 H0 Z')
  const fir = new Path2D('M0 0 V-1 H-2.7 L-1.1 -3 H-2.2 L-1 -5 H-1.6 L0 -8 L1.6 -5 H1 L2.2 -3 H1.1 L2.7 -1 H0 Z')
  const stamps = ['#194538be','#305446b0','#696f2eb8'].map(color => {
    const stamp = document.createElement('canvas')
    stamp.width = 90
    stamp.height = 110
    const ink = stamp.getContext('2d')
    ink.setTransform(10,0,0,10,40,90)
    ink.fillStyle = '#35381d36'
    ink.beginPath()
    ink.ellipse(1.3,.2,3,1,-.12,0,Math.PI*2)
    ink.fill()
    ink.fillStyle = color
    ink.fill(fir)
    ink.strokeStyle = '#19393199'
    ink.lineWidth = .45
    ink.stroke(fir)
    ink.fillStyle = '#ffefa84d'
    ink.fill(highlight)
    return stamp
  })
  function paintTrees(view,centerX,centerZ,width,scale) {
    const bounds = width/(2*scale)+10
    for (const t of woods) {
      if (Math.abs(t.x-centerX) > bounds || Math.abs(t.z-centerZ) > bounds) continue
      const k = (.42 + t.h*.044)*Math.min(scale,5)
      const x = width/2 + (t.x-centerX)*scale, y = width/2 + (t.z-centerZ)*scale
      view.drawImage(stamps[t.type],x-4*k,y-9*k,9*k,11*k)
    }
  }
  const overview = document.createElement('canvas')
  overview.width = overview.height = size
  const chart = overview.getContext('2d')
  chart.drawImage(plate,0,0)
  paintTrees(chart,0,0,size,size/span)
  const landmarks = [cabins.map(([x,z]) => ({x,z})), woods, shore]
  return {plate, overview, paintTrees, landmarks}
}

function nearest(places,me) {
  let best = Infinity, bearing
  for (const {x,z} of places) {
    const dx = x-me.x, dz = z-me.z
    const d2 = dx*dx+dz*dz
    if (d2 >= best) continue
    best = d2
    bearing = Math.atan2(dx,-dz)
  }
  const direction = ['N','NE','E','SE','S','SW','W','NW'][(Math.round(bearing*4/Math.PI)+8)%8]
  return best < 1 ? 'Here' : Math.round(Math.sqrt(best)) + ' m ' + direction
}

const icons = {
  fold: '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Zm6-2v16m6-14v16"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  face: '<path d="m3 11 18-8-8 18-2-8-8-2Z"/>',
  locate: '<circle cx="12" cy="12" r="7"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/><circle cx="12" cy="12" r="2"/>',
  rabbit: '<path d="M7 11C3 0 10-2 11 10h2c1-12 8-10 4 1 5 4 3 10-5 10S2 15 7 11Z"/><path d="M9 15v.5m6-.5v.5m-3 2v.2"/>',
  cabin: '<path d="M5 11v9h14v-9M2 12 12 3l10 9M10 20v-6h4v6"/>',
  lake: '<path d="M2 9q2.5-3 5 0t5 0 5 0 5 0M2 15q2.5-3 5 0t5 0 5 0 5 0"/>',
  pine: '<path d="m12 2-6 9h3l-5 7h16l-5-7h3ZM12 18v4"/>'
}
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`

function marker(ctx,x,y,p,active) {
  ctx.save()
  ctx.translate(x,y)
  if (p.members) {
    ctx.fillStyle = '#24453a'
    ctx.strokeStyle = '#ffe7af'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(0,0,13,0,Math.PI*2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#fff7df'
    ctx.fillText(String(p.members.length),0,4)
    ctx.restore()
    return
  }
  ctx.rotate(-p.yaw)
  ctx.lineJoin = 'round'
  ctx.fillStyle = p.color
  ctx.strokeStyle = '#fff9e7'
  ctx.lineWidth = 2
  ctx.shadowBlur = 4
  ctx.shadowColor = '#172a25ab'
  if (active) {
    ctx.beginPath()
    ctx.arc(0,0,14,0,2*Math.PI)
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.moveTo(0,-17)
  ctx.lineTo(7,-2)
  ctx.arc(0,0,7,-.3,Math.PI+.3)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.shadowBlur = 0
  ctx.beginPath()
  ctx.arc(0,0,3,0,2*Math.PI)
  ctx.fillStyle = '#23382e'
  ctx.fill()
  ctx.restore()
}

function drawHut(ctx,x,y,scale) {
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(scale,scale)
  ctx.lineWidth = 1
  ctx.lineJoin = 'round'
  ctx.fillStyle = '#fff4ce'
  ctx.strokeStyle = '#5b3e2c'
  ctx.beginPath()
  ctx.rect(-4,-1,8,5)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#ac5832'
  ctx.beginPath()
  ctx.moveTo(-6,0)
  ctx.lineTo(0,-5)
  ctx.lineTo(6,0)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#5b3e2c'
  ctx.fillRect(-1,1,2,3)
  ctx.restore()
}

export function createMap({trees, getPlayers, getBoat, onFace, onOpen}) {
  const dialog = document.createElement('dialog')
  dialog.id = 'valley-map'
  dialog.setAttribute('aria-labelledby', 'vm-title')
  dialog.innerHTML = `
    <div class="vm-heading">
      <h2 id="vm-title">${icon('fold')}Valley map</h2>
      <button class="vm-close" aria-label="Close map" autofocus>${icon('close')}</button>
    </div>
    <div class="vm-content">
      <div class="vm-chart">
        <canvas tabindex="0" aria-label="Valley map. Arrow keys pan, plus and minus zoom, Home resets. Select a rabbit from the list to locate it."></canvas>
        <svg class="vm-north" aria-hidden="true" viewBox="0 0 56 72">
          <text x="28" y="12" text-anchor="middle">N</text>
          <circle cx="28" cy="43" r="18"/>
          <path d="M28 18 33 38 51 43 33 48 28 66 23 48 5 43 23 38Z" fill="#fff7de"/>
          <path d="M28 18V43L23 38ZM51 43H28L33 38ZM28 66V43L33 48ZM5 43H28L23 48Z" fill="currentColor"/>
        </svg>
        <div class="vm-bar" aria-hidden="true"></div>
        <div class="vm-zoom">
          <button class="vm-fit" title="Show entire valley" aria-label="Show entire valley">${icon('fit')}</button>
          <button class="vm-minus" aria-label="Zoom out" title="Zoom out">${icon('minus')}</button>
          <button class="vm-plus" aria-label="Zoom in" title="Zoom in">${icon('plus')}</button>
        </div>
      </div>
      <section class="vm-side" aria-label="Rabbits in the valley">
        <h3>Rabbits <span class="vm-count"></span></h3>
        <div class="vm-roster"></div>
        <button class="vm-go"></button>
        <div class="vm-key">
          <h3>Near you</h3>
          <div>${icon('cabin')}Cabin<span></span></div>
          <div>${icon('pine')}Tree<span></span></div>
          <div>${icon('lake')}Lakeshore<span></span></div>
        </div>
      </section>
    </div>`
  document.body.append(dialog)
  const el = selector => dialog.querySelector(selector)
  const canvas = el('canvas')
  const ctx = canvas.getContext('2d')
  const roster = el('.vm-roster'), go = el('.vm-go')
  const rows = new Map(), pointers = new Map()
  let terrain, timer, selected, follow = false, dirty = true
  let zoom = 1, cx = 0, cz = 0, side = 1
  let marks = [], lastState, down, lastX, lastZ
  const unit = () => side*zoom/span
  const sx = x => (x-cx)*unit() + side/2
  const sz = z => (z-cz)*unit() + side/2

  function constrain() {
    const limit = radius*(1-1/zoom)
    cx = clamp(cx,-limit,limit)
    cz = clamp(cz,-limit,limit)
    dirty = true
  }
  function reset() {
    zoom = 1
    cx = cz = 0
    follow = false
    dirty = true
  }
  function select(id) {
    const p = getPlayers().find(p => p.id === id)
    if (!p) return
    selected = id
    zoom = Math.max(zoom, 2.6)
    follow = true
    dirty = true
    rows.get(id)?.scrollIntoView({block:'nearest',inline:'nearest'})
    refresh()
  }
  function updateRoster(players,me,target) {
    const online = new Set(players.map(p => p.id))
    for (const [id,row] of rows) {
      if (online.has(id)) continue
      row.remove()
      rows.delete(id)
    }
    const count = el('.vm-count')
    if (count.textContent !== String(players.length)) count.textContent = players.length
    for (const p of players) {
      let row = rows.get(p.id)
      if (!row) {
        row = document.createElement('button')
        row.innerHTML = icon('rabbit') + '<span></span><small></small>'
        row.style.setProperty('--pin',p.color)
        row.querySelector('span').textContent = p.name
        row.title = 'Locate ' + p.name
        row.addEventListener('click',() => select(p.id))
        rows.set(p.id,row)
        if (p.self) roster.prepend(row)
        else roster.append(row)
      }
      const small = row.querySelector('small')
      const distance = p.self ? 'You' : Math.round(Math.hypot(p.x-me.x,p.z-me.z)) + ' m'
      if (small.textContent !== distance) small.textContent = distance
      const pressed = String(p.id === selected)
      if (row.getAttribute('aria-pressed') !== pressed) row.setAttribute('aria-pressed',pressed)
    }
    if (go.dataset.target !== target.id) {
      go.dataset.target = target.id
      go.innerHTML = target.self ? icon('locate') + 'Find me' : icon('face') + 'Face rabbit'
      go.title = target.self ? 'Center on your rabbit' : 'Look toward ' + target.name
    }
    if (me.x !== lastX || me.z !== lastZ) {
      lastX = me.x
      lastZ = me.z
      dialog.querySelectorAll('.vm-key span').forEach((span,i) => {
        span.textContent = nearest(terrain.landmarks[i],me)
      })
    }
  }

  function draw(players,target) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const resolution = Math.round(side*dpr)
    if (canvas.width !== resolution) canvas.width = canvas.height = resolution
    ctx.setTransform(resolution/side,0,0,resolution/side,0,0)
    const detail = unit() > 1.8
    ctx.drawImage(detail ? terrain.plate : terrain.overview,sx(-radius),sz(-radius),side*zoom,side*zoom)
    if (detail) terrain.paintTrees(ctx,cx,cz,side,unit())
    const label = (text,x,z,sky=false) => {
      ctx.save()
      ctx.font = 'italic ' + clamp(side/32*zoom**.3,12,24) + 'px Georgia, serif'
      ctx.textAlign = 'center'
      ctx.shadowColor = sky ? '#14404e' : '#ffefc5'
      ctx.shadowBlur = 4
      ctx.strokeStyle = sky ? '#22556950' : '#fff5cf6b'
      ctx.lineWidth = 2.5
      ctx.strokeText(text,sx(x),sz(z))
      ctx.fillStyle = sky ? '#f2fff6' : '#414927'
      ctx.fillText(text,sx(x),sz(z))
      ctx.restore()
    }
    ctx.save()
    ctx.strokeStyle='#603a21'
    ctx.fillStyle='#ffde91'
    ctx.lineWidth=1.6
    ctx.setLineDash([4,3])
    ctx.beginPath()
    ctx.moveTo(sx(launch.x),sz(launch.z))
    ctx.lineTo(sx(landing.x),sz(landing.z))
    ctx.stroke()
    ctx.setLineDash([])
    for(const p of [launch,landing]){
      ctx.beginPath()
      ctx.arc(sx(p.x),sz(p.z),p===launch?5:3.5,0,Math.PI*2)
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
    label('Zipline',launch.x,launch.z+18/unit())
    ctx.save()
    ctx.strokeStyle='#583a26'
    ctx.lineWidth=3
    ctx.beginPath()
    ctx.moveTo(sx(dock.x),sz(dock.z))
    ctx.lineTo(sx(dock.x),sz(dock.z-dock.length))
    ctx.stroke()
    const boat=getBoat()
    ctx.translate(sx(boat.x),sz(boat.z))
    ctx.rotate(-boat.yaw)
    ctx.fillStyle='#ffde91'
    ctx.lineWidth=1.5
    ctx.beginPath()
    ctx.moveTo(0,-7)
    ctx.quadraticCurveTo(-5,-4,-3.5,6)
    ctx.lineTo(3.5,6)
    ctx.quadraticCurveTo(5,-4,0,-7)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
    label('Dock',dock.x-23/unit(),dock.z-5/unit(),true)
    label('Alpine Lake', lake.x,lake.z+3,true)
    label('High Meadow', 6,56)
    label('West Wood', -190,-31)
    if (side > 400 || zoom > 1.2) label('South Ridge', 26,227)
    for (const [x,z] of cabins) drawHut(ctx,sx(x),sz(z),clamp(side*zoom/540,.7,1.5))
    ctx.save()
    ctx.translate(sx(shop.x),sz(shop.z))
    ctx.fillStyle='#244536'
    ctx.strokeStyle='#ffe3a6'
    ctx.lineWidth=1.6
    ctx.beginPath()
    ctx.arc(0,0,9,0,Math.PI*2)
    ctx.fill()
    ctx.stroke()
    ctx.strokeRect(-4,-2,8,6.5)
    ctx.beginPath()
    ctx.arc(0,-2,2.2,Math.PI,2*Math.PI)
    ctx.stroke()
    ctx.restore()
    label('Shop',shop.x+30/unit(),shop.z+4/unit())
    const distance = [100,50,20,10,5,2,1].find(m => m*unit() < side*.2)
    const scale = el('.vm-bar')
    scale.textContent = distance + ' m'
    scale.style.width = (distance * unit()) + 'px'
    el('.vm-plus').disabled = zoom >= 24
    el('.vm-minus').disabled = zoom <= 1
    // Group crowds until the viewer zooms closer. Keep you and your target visible.
    const pins = [target], groups = []
    for (const p of players) {
      if (p === target) continue
      if (p.self) { pins.push(p); continue }
      const group = groups.find(g => Math.hypot(g.x-p.x,g.z-p.z)*unit() < 33)
      if (!group) groups.push({x:p.x,z:p.z,members:[p]})
      else {
        group.members.push(p)
        group.x += (p.x-group.x)/group.members.length
        group.z += (p.z-group.z)/group.members.length
      }
    }
    for (const g of groups) {
      if (g.members.length >= 4) pins.push(g)
      else pins.push(...g.members)
    }
    // Fan out overlapping pins. Fine leader lines still point to the exact positions.
    marks = []
    ctx.font = '600 12px "Segoe UI", sans-serif'
    ctx.textAlign = 'center'
    const text = target.self ? 'You' : target.name
    const w = Math.min(ctx.measureText(text).width + 20,side*.6)
    let left,top
    for (const p of pins) {
      const u = sx(p.x), v = sz(p.z)
      if (u < 0 || v < 0 || u > side || v > side) continue
      let x = u, y = v
      for (let i = 0; i < 36; i++) {
        const blocked = x < 16 || x > side-16 || y < 16 || y > side-16 ||
          (x > side-145 && y > side-65) || (x > side-66 && y < 78) ||
          (x > left-14 && x < left+w+14 && y > top-14 && y < top+36)
        if (!blocked && !marks.some(m => (x-m.x)**2 + (y-m.y)**2 < 28**2)) break
        const r = 31*Math.sqrt(1+.45*i)
        x = u + r*Math.cos(i*2.4)
        y = v + r*Math.sin(i*2.4)
      }
      if (x < 0 || y < 0 || x > side || y > side) { x = u; y = v }
      if (p === target) {
        left = clamp(x-w/2,4,side-4-w)
        top = y > 47 ? y-44 : y+20
      }
      if (x !== u || y !== v) {
        ctx.lineWidth = 1.5
        ctx.strokeStyle = '#28352aa6'
        ctx.beginPath()
        ctx.moveTo(u,v)
        ctx.lineTo(x,y)
        ctx.stroke()
      }
      marks.push({x,y,id:p.id,p})
    }
    for (const m of marks.reverse()) marker(ctx,m.x,m.y,m.p,m.p === target)
    if (left != null) {
      ctx.fillStyle = '#1b302bed'
      ctx.beginPath()
      ctx.roundRect(left,top,w,22,11)
      ctx.fill()
      ctx.fillStyle = '#fff8e8'
      ctx.fillText(text,left+w/2,top+15,w-14)
    }
  }
  function refresh() {
    if (!dialog.open) return
    const players = getPlayers()
    const me = players.find(p => p.self)
    if (!me) return
    const {x,z,yaw}=getBoat()
    const state = JSON.stringify([players,x,z,yaw])
    if (state === lastState && !dirty) return
    lastState = state
    let target = players.find(p => p.id === selected)
    if (!target) {
      target = me
      selected = me.id
      reset()
    }
    if (follow) {
      cx = target.x
      cz = target.z
      constrain()
    }
    updateRoster(players,me,target)
    draw(players,target)
    dirty = false
  }

  function resize() {
    if (!dialog.open) return
    side = canvas.getBoundingClientRect().width
    dirty = true
    refresh()
  }
  function open() {
    if (dialog.open) return
    onOpen()
    terrain ??= drawTerrain(trees)
    reset()
    selected = null
    dialog.showModal()
    resize()
    roster.scrollLeft = roster.scrollTop = 0
    clearInterval(timer)
    timer = setInterval(refresh,100)
  }
  function close() { dialog.close() }
  dialog.addEventListener('close',() => {
    if (dialog.open) return
    clearInterval(timer)
    pointers.clear()
    down = null
  })
  el('.vm-close').onclick = close
  dialog.addEventListener('click',e => {
    if (e.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
  })
  go.onclick = () => {
    const p = getPlayers().find(p => p.id === selected)
    if (!p) return refresh()
    if (p.self) return select(p.id)
    onFace(p.x,p.z)
    close()
  }
  new ResizeObserver(resize).observe(canvas)

  // Anchor the zoom under the cursor or the midpoint of two fingers.
  function zoomBy(ratio,x=side/2,y=side/2) {
    const before = unit()
    zoom = clamp(zoom*ratio,1,24)
    cx += (x-side/2)*(1/before-1/unit())
    cz += (y-side/2)*(1/before-1/unit())
    constrain()
    refresh()
  }
  el('.vm-plus').onclick = () => zoomBy(1.65)
  el('.vm-minus').onclick = () => zoomBy(1/1.65)
  el('.vm-fit').onclick = () => {reset(); refresh()}
  canvas.addEventListener('wheel',e => {
    e.preventDefault()
    follow = false
    zoomBy(Math.exp(-clamp(e.deltaY,-125,125)*.003),e.offsetX,e.offsetY)
  },{passive:false})
  canvas.addEventListener('keydown',e => {
    const step = 48/unit()
    switch (e.key) {
      case 'Home': reset(); break
      case '+': case '=': zoomBy(1.65); break
      case '-': zoomBy(1/1.65); break
      case 'ArrowLeft': cx -= step; break
      case 'ArrowRight': cx += step; break
      case 'ArrowUp': cz -= step; break
      case 'ArrowDown': cz += step; break
      default: return
    }
    e.preventDefault()
    follow = false
    constrain()
    refresh()
  })
  function gesture() {
    const [a,b=a] = pointers.values()
    return {x:(a.x+b.x)/2, y:(a.y+b.y)/2, d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}
  }
  const point = e => ({x:e.offsetX,y:e.offsetY})
  canvas.onpointerdown = e => {
    if (e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,point(e))
    down = pointers.size === 1 ? point(e) : null
  }
  canvas.onpointermove = e => {
    if (!pointers.has(e.pointerId)) return
    const prev = gesture()
    pointers.set(e.pointerId,point(e))
    const next = gesture()
    if (down && Math.hypot(down.x-next.x,down.y-next.y) < 4) return
    down = null
    follow = false
    cx += (prev.x-next.x)/unit()
    cz += (prev.y-next.y)/unit()
    zoomBy(next.d/prev.d,next.x,next.y)
  }
  canvas.onpointerup = e => {
    if (down && pointers.has(e.pointerId)) {
      let hit, nearest = 18
      for (const m of marks) {
        const distance = Math.hypot(m.x-e.offsetX,m.y-e.offsetY)
        if (distance <= nearest) { hit = m; nearest = distance }
      }
      if (hit?.p.members) {
        if (zoom >= 24) select(hit.p.members[0].id)
        else {
          cx = hit.p.x
          cz = hit.p.z
          follow = false
          zoomBy(3)
        }
      } else if (hit) select(hit.id)
    }
    pointers.delete(e.pointerId)
    down = null
  }
  canvas.onlostpointercapture = canvas.onpointercancel = e => {
    pointers.delete(e.pointerId)
    down = null
  }
  return {open,close,dialog}
}

