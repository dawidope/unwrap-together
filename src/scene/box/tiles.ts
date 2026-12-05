import { BOX_FACES, TILE_COUNT, TILE_GRID } from '../../../shared/rules'

const PER_FACE = TILE_GRID * TILE_GRID

/**
 * The wrapping paper is cut into tiles: five faces (four sides, then the top),
 * each a grid of TILE_GRID x TILE_GRID. On a face, `u` runs along the columns
 * and `v` along the rows, both 0..1. Faces 0..3 go round the box (0 and 2 are
 * opposite, 1 and 3 are opposite); face 4 is the top.
 */
export function tileId(face: number, row: number, col: number): number {
  return face * PER_FACE + row * TILE_GRID + col
}

const cell = (x: number) => Math.min(TILE_GRID - 1, Math.max(0, Math.floor(x * TILE_GRID)))

/** The tile under a point of a face. Points off the face count as its nearest edge. */
export function tileFromUV(face: number, u: number, v: number): number {
  return tileId(face, cell(v), cell(u))
}

/**
 * The tiles a finger takes off as it runs through `uvs` on one face: every
 * tile it crosses, and every tile whose centre is within `radius` (in tiles)
 * of its path. Unique and sorted.
 */
export function tilesAlongStroke(face: number, uvs: [number, number][], radius: number): number[] {
  const found = new Set<number>()
  for (let i = 0; i < uvs.length; i++) {
    const [bu, bv] = uvs[i]
    const [au, av] = uvs[Math.max(0, i - 1)]
    // In tile units from here on.
    const ax = au * TILE_GRID
    const ay = av * TILE_GRID
    const dx = bu * TILE_GRID - ax
    const dy = bv * TILE_GRID - ay
    const length2 = dx * dx + dy * dy

    // Under the finger, at every half tile along the way.
    const steps = Math.max(1, Math.ceil(Math.sqrt(length2) * 2))
    for (let s = 0; s <= steps; s++) {
      found.add(tileFromUV(face, (ax + (dx * s) / steps) / TILE_GRID, (ay + (dy * s) / steps) / TILE_GRID))
    }
    if (radius <= 0) continue

    for (let row = 0; row < TILE_GRID; row++) {
      for (let col = 0; col < TILE_GRID; col++) {
        const px = col + 0.5 - ax
        const py = row + 0.5 - ay
        const t = length2 > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / length2)) : 0
        const ex = px - dx * t
        const ey = py - dy * t
        if (ex * ex + ey * ey <= radius * radius + 1e-9) found.add(tileId(face, row, col))
      }
    }
  }
  return [...found].sort((a, b) => a - b)
}

/**
 * The tile straight behind this one, on the opposite side of the box, or -1
 * for the top. Nobody can reach the far sides, so the paper there comes away
 * with the paper in front of it.
 */
export function mirrorTile(id: number): number {
  const face = Math.floor(id / PER_FACE)
  if (face >= BOX_FACES - 1) return -1
  const row = Math.floor((id % PER_FACE) / TILE_GRID)
  const col = id % TILE_GRID
  return tileId((face + 2) % 4, row, TILE_GRID - 1 - col)
}

/**
 * Tiles this screen has taken off that the room's list does not have: torn
 * while the line was down or the room was paused, or still on their way.
 * Sorted. The room ignores tiles it already has, so sending them again is safe.
 */
export function missingTiles(isOff: (id: number) => boolean, room: readonly number[]): number[] {
  const known = new Set(room)
  const missing: number[] = []
  for (let id = 0; id < TILE_COUNT; id++) if (isOff(id) && !known.has(id)) missing.push(id)
  return missing
}
