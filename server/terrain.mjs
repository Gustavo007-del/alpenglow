import { buildWorld, collisions, generateTrees } from '../src/world.js'

export let walkable
export function prepareTerrain() {
  if (walkable) return
  buildWorld()
  walkable = collisions(generateTrees()).clear
}

export function spawn(online, preferred, self) {
  const players = [...online.values()].map(p => p.player).filter(p => p !== self)
  const available = (x, z) => walkable(x, z) && players.every(p => Math.hypot(p.x - x, p.z - z) > 1.25)
  if (preferred) {
    // Preserve the original reset view or the last position after a disconnect.
    // If someone took that spot, try the same contour on either side first.
    const { x, z } = preferred
    if (available(x, z)) return { x, z }
    for (const dx of [1.4, -1.4, 2.8, -2.8, 4.2, -4.2]) {
      if (available(x + dx, z)) return { x: x + dx, z }
    }
  }
  if (!players.length) return { x: 0, z: 0 }
  // Place the first few arrivals within sight from the starting camera.
  // Widen the area as the group grows, avoiding trunks, water and cabins.
  for (let i = 0; i < 80; i++) {
    const width = i < 12 ? 1.3 : Math.min(14, 2 + i * .2)
    const x = (Math.random() < .5 ? -1 : 1) * (.9 + Math.random() * width)
    const z = -2.6 - Math.random() * (width + 1.7)
    if (available(x, z)) return { x, z }
  }
  // Deterministic overflow positions, spaced so each player can occupy at most one.
  for (let z = -3; z >= -27; z -= 3) {
    for (let x = -15; x <= 15; x += 3) if (available(x, z)) return { x, z }
  }
  return { x: 0, z: 0 }
}
