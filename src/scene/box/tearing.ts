import { TILE_GRID } from '../../../shared/rules'
import { FACES } from './layout'
import type { Paper } from './peelMaterial'
import { mirrorTile } from './tiles'

const PER_FACE = TILE_GRID * TILE_GRID
const column = (id: number) => (id % TILE_GRID) + 0.5
const row = (id: number) => (Math.floor(id / TILE_GRID) % TILE_GRID) + 0.5

/** Which tiles come off, when, and rolling which way: for your own finger and for the other person's. */
export function createTearing(paper: Paper) {
  /** Your own new tiles, waiting to be sent to the room. */
  const pending: number[] = []
  /** Where the other person last tore on each face (in tiles), and when. */
  const last = FACES.map(() => ({ x: 0, y: 0, at: -1e9 }))

  /**
   * Takes tiles of one face off around the point (x, y), in tiles, rolling
   * along (dx, dy). `time` is the paper's clock. Your own tiles are queued for
   * the room, and take the far side of the box with them.
   */
  const tear = (tiles: number[], x: number, y: number, dx: number, dy: number, time: number, mine: boolean) => {
    const length = Math.hypot(dx, dy) || 1
    for (const id of tiles) {
      if (paper.isPeeled(id)) continue
      // The tear travels: tiles further along the stroke start a moment later.
      const ahead = ((column(id) - x) * dx + (row(id) - y) * dy) / length
      const at = time + Math.min(0.14, Math.max(0, (ahead + 1) * 0.06))
      if (!paper.peel(id, dx, dy, at) || !mine) continue
      pending.push(id)
      const behind = mirrorTile(id)
      if (behind >= 0 && paper.peel(behind, -dx, dy, at)) pending.push(behind)
    }
  }

  return {
    pending,
    tear,
    /**
     * A batch from the room. The direction of their stroke is not sent; it is
     * where this batch lies from their last one. Calls `torn` for each face
     * that lost tiles, with the middle of the batch in tiles.
     */
    theirs(tiles: number[], now: number, time: number, torn: (face: number, x: number, y: number) => void) {
      for (let face = 0; face < FACES.length; face++) {
        const fresh = tiles.filter((id) => Math.floor(id / PER_FACE) === face && !paper.isPeeled(id))
        if (!fresh.length) continue
        let x = 0
        let y = 0
        for (const id of fresh) {
          x += column(id) / fresh.length
          y += row(id) / fresh.length
        }
        const before = last[face]
        const moved = now - before.at < 500 && Math.hypot(x - before.x, y - before.y) > 0.3
        tear(fresh, x, y, moved ? x - before.x : 0.5, moved ? y - before.y : 0.86, time, false)
        before.x = x
        before.y = y
        before.at = now
        torn(face, x, y)
      }
    },
    /** Blows off whatever paper is left, outwards from the middle of each face. */
    blowOff(time: number) {
      for (let id = 0; id < FACES.length * PER_FACE; id++) {
        paper.peel(id, column(id) - TILE_GRID / 2, row(id) - TILE_GRID / 2, time + 0.05 + 0.3 * Math.abs(Math.sin(id * 12.9898)))
      }
    },
  }
}
