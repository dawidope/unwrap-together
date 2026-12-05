import { describe, expect, it } from 'vitest'
import { TILE_COUNT } from '../../../shared/rules'
import { mirrorTile, missingTiles, tileFromUV, tileId, tilesAlongStroke } from './tiles'

describe('tileId', () => {
  it('tileId bounds', () => {
    expect(tileId(0, 0, 0)).toBe(0)
    expect(tileId(0, 0, 7)).toBe(7)
    expect(tileId(0, 1, 0)).toBe(8)
    expect(tileId(1, 0, 0)).toBe(64)
    expect(tileId(4, 7, 7)).toBe(319)
    expect(tileId(4, 7, 7)).toBe(TILE_COUNT - 1)
  })
})

describe('tileFromUV', () => {
  it('tileFromUV corners', () => {
    expect(tileFromUV(0, 0, 0)).toBe(tileId(0, 0, 0))
    expect(tileFromUV(0, 0.999, 0)).toBe(tileId(0, 0, 7))
    expect(tileFromUV(0, 0, 0.999)).toBe(tileId(0, 7, 0))
    expect(tileFromUV(4, 0.999, 0.999)).toBe(319)
    // The far edge belongs to the last tile, and stray values stay on the face.
    expect(tileFromUV(2, 1, 1)).toBe(tileId(2, 7, 7))
    expect(tileFromUV(2, -0.2, 1.3)).toBe(tileId(2, 7, 0))
    // u picks the column, v the row.
    expect(tileFromUV(3, 0.3, 0.6)).toBe(tileId(3, 4, 2))
  })
})

describe('tilesAlongStroke', () => {
  const centre = (i: number) => (i + 0.5) / 8

  it('tilesAlongStroke is unique and sorted and includes radius neighbours', () => {
    // Two samples in the same tile, then one in the next: no duplicates.
    const uvs: [number, number][] = [
      [centre(3), centre(3)],
      [centre(3) + 0.01, centre(3)],
      [centre(4), centre(3)],
    ]
    const tiles = tilesAlongStroke(1, uvs, 1)
    expect(new Set(tiles).size).toBe(tiles.length)
    expect(tiles).toEqual([...tiles].sort((a, b) => a - b))
    // The tiles under the finger, and those one tile above, below and beside them.
    for (const [row, col] of [[3, 3], [3, 4], [2, 3], [4, 3], [2, 4], [4, 4], [3, 2], [3, 5]]) {
      expect(tiles).toContain(tileId(1, row, col))
    }
    // Nothing two tiles away, and nothing on another face.
    expect(tiles).not.toContain(tileId(1, 5, 3))
    expect(tiles).not.toContain(tileId(1, 3, 6))
    expect(tiles.every((t) => t >= 64 && t < 128)).toBe(true)
  })

  it('a radius of zero takes only the tiles under the finger', () => {
    expect(tilesAlongStroke(0, [[centre(2), centre(5)]], 0)).toEqual([tileId(0, 5, 2)])
  })

  it('a fast stroke takes the tiles between its samples', () => {
    const tiles = tilesAlongStroke(0, [[centre(0), centre(0)], [centre(7), centre(0)]], 0.4)
    expect(tiles).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })

  it('stays inside the face at its edge and is empty without samples', () => {
    const tiles = tilesAlongStroke(4, [[0, 0]], 1)
    expect(tiles.every((t) => t >= 256 && t < 320)).toBe(true)
    expect(tiles).toContain(tileId(4, 0, 0))
    expect(tilesAlongStroke(4, [], 1)).toEqual([])
  })
})

describe('mirrorTile', () => {
  it('finds the tile straight behind on the opposite side', () => {
    expect(mirrorTile(tileId(0, 2, 1))).toBe(tileId(2, 2, 6))
    expect(mirrorTile(tileId(3, 7, 0))).toBe(tileId(1, 7, 7))
    expect(mirrorTile(mirrorTile(tileId(1, 4, 3)))).toBe(tileId(1, 4, 3))
    expect(mirrorTile(tileId(4, 3, 3))).toBe(-1)
  })
})

describe('missingTiles', () => {
  it('lists the tiles off here that the room does not have, sorted', () => {
    const off = new Set([7, 3, 300, 12])
    expect(missingTiles((id) => off.has(id), [3, 12, 40])).toEqual([7, 300])
  })

  it('is empty when the room has everything, and ignores ids out of range', () => {
    const off = new Set([1, 2])
    expect(missingTiles((id) => off.has(id), [2, 1])).toEqual([])
    expect(missingTiles((id) => id === -1 || id === TILE_COUNT, [])).toEqual([])
  })
})
