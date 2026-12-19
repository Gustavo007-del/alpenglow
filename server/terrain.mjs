import { buildWorld, cabins, collisions, forest, generateTrees, height, shore } from '../src/world.js'
import {platformAt} from '../src/zipline-path.js'
import {shop} from '../src/shop-site.js'

export let walkable
let trees
const spacing = 12

export function prepareTerrain() {
  if (walkable) return
  buildWorld()
  trees = generateTrees().filter(t => Math.abs(t.x) < 288 && Math.abs(t.z) < 288)
  walkable = collisions(trees).clear
}

// Keep open grass underfoot and room behind the rabbit for the 5.1 m camera.
// Leave the original ridge clear for players who explicitly choose to reset.
function meadow(x, z) {
  if(platformAt(x,z) || (x-shop.x)**2+(z-shop.z)**2<11**2)return false
  if (x*x + z*z < spacing**2 || forest(x, z) > .23 || shore(x, z) < 8 || !walkable(x, z)) return false
  const y = height(x, z)
  if (Math.abs(height(x, z + 5) - y) > 1.5 || Math.abs(height(x, z - 5) - y) > 1.75 ||
      Math.abs(height(x + 5, z) - y) > 1.75 || Math.abs(height(x - 5, z) - y) > 1.75) return false
  if (cabins.some(([cx, cz]) => (x - cx)**2 + (z - cz)**2 < 11**2)) return false
  return !trees.some(t => (x - t.x)**2 + (z - t.z)**2 < 8**2)
}

export function spawn(online, preferred, self) {
  const players = [...online.values()].map(p => p.player).filter(p => p !== self)
  const apart = (x, z, radius) => players.every(p => (p.x - x)**2 + (p.z - z)**2 >= radius**2)
  if (preferred) {
    // Preserve the original reset view or the last position after a disconnect.
    // If someone took that spot, try the same contour on either side first.
    const { x, z } = preferred
    for (const dx of [0, 1.4, -1.4, 2.8, -2.8, 4.2, -4.2]) {
      if (walkable(x + dx, z) && apart(x + dx, z, 1.25)) return { x: x + dx, z }
    }
  }
  // Every new arrival, including the first, samples the full playable valley
  // with a margin at the outer boundary.
  const available = (x, z) => apart(x, z, spacing) && meadow(x, z)
  for (let i = 0; i < 96; i++) {
    const x = Math.random() * 540 - 270, z = Math.random() * 540 - 270
    if (available(x, z)) return { x, z }
  }
  // Even if every random pick misses, the current terrain has more than 64
  // valid grid points. Each existing rabbit can exclude at most one.
  for (let z = -270; z <= 270; z += 2 * spacing) {
    for (let x = -270; x <= 270; x += 2 * spacing) if (available(x, z)) return { x, z }
  }
  throw new Error('No free meadow spawn. Check terrain against room capacity.')
}
