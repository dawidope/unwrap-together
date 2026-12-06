import { describe, expect, it } from 'vitest'
import { crackOrigin, crackPaths, mapToBall, restoredCracks } from './cracks'

describe('crackPaths', () => {
  it('same seed same paths', () => {
    expect(crackPaths(12345, 2)).toEqual(crackPaths(12345, 2))
    expect(crackPaths(12345, 2)).not.toEqual(crackPaths(12346, 2))
  })

  it('stays on the front of the ball', () => {
    for (const seed of [1, 99, 0xdeadbeef, 4242]) {
      const { hole, branches } = crackPaths(seed, 3)
      expect(hole.length).toBeGreaterThanOrEqual(8)
      expect(branches.length).toBeGreaterThanOrEqual(4)
      for (const line of [hole, ...branches]) {
        expect(line.length % 2).toBe(0)
        for (let i = 0; i < line.length; i += 2) expect(Math.hypot(line[i], line[i + 1])).toBeLessThan(1)
      }
    }
  })
})

describe('the crack grows with the star\'s wear', () => {
  const extent = (seed: number, wear: number) => {
    const [ox, oy] = crackOrigin(seed)
    let far = 0
    for (const line of crackPaths(seed, 2, wear).branches) {
      for (let i = 0; i < line.length; i += 2) far = Math.max(far, Math.hypot(line[i] - ox, line[i + 1] - oy))
    }
    return far
  }

  it('same seed, damage and wear: same crack', () => {
    expect(crackPaths(77, 2, 0.3)).toEqual(crackPaths(77, 2, 0.3))
    expect(crackPaths(77, 2, 0.3)).not.toEqual(crackPaths(77, 2, 0.9))
  })

  it('fine and short on a fresh shell, long on a tired one', () => {
    for (const seed of [3, 77, 9001, 0xabcdef]) {
      expect(extent(seed, 0.1)).toBeLessThan(extent(seed, 1) * 0.75)
      expect(extent(seed, 0.1)).toBeLessThan(0.3)
    }
  })

  it('a fresh shell cracks into more, finer branches', () => {
    let fresh = 0
    let tired = 0
    for (let seed = 1; seed <= 60; seed++) {
      fresh += crackPaths(seed, 2, 0).branches.length
      tired += crackPaths(seed, 2, 1).branches.length
    }
    expect(fresh).toBeGreaterThan(tired)
  })

  it('starts where crackOrigin says, on the front of the ball', () => {
    for (const seed of [1, 99, 0xdeadbeef, 4242]) {
      const [ox, oy] = crackOrigin(seed)
      const { hole } = crackPaths(seed, 3, 1)
      expect(Math.hypot(hole[0] - ox, hole[1] - oy)).toBeLessThan(0.06)
      const [x, y, z] = mapToBall(ox, oy)
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 6)
      expect(z).toBeGreaterThan(0.5)
      // The shader's projection takes it back to the same place on the map.
      expect(x / (1 + z)).toBeCloseTo(ox, 6)
      expect(y / (1 + z)).toBeCloseTo(oy, 6)
    }
  })
})

describe('restoredCracks', () => {
  it('works out the wear of each crack from the damage before it', () => {
    const cracks = restoredCracks('gift-abc', 21, 9, 30)
    expect(cracks).toHaveLength(9)
    expect(cracks.reduce((sum, c) => sum + c.damage, 0)).toBe(21)
    for (let i = 1; i < cracks.length; i++) expect(cracks[i].wear).toBeGreaterThan(cracks[i - 1].wear)
    expect(cracks[0].wear).toBeCloseTo(cracks[0].damage / 30, 6)
    expect(cracks[8].wear).toBeCloseTo(0.7, 6)
  })

  it('gives a rejoining screen the same cracks every time', () => {
    expect(restoredCracks('gift-abc', 7, 4)).toEqual(restoredCracks('gift-abc', 7, 4))
    expect(restoredCracks('gift-abc', 7, 4)).not.toEqual(restoredCracks('gift-xyz', 7, 4))
  })

  it('makes one crack per hit, with damages that add up', () => {
    const cracks = restoredCracks('gift-abc', 7, 4)
    expect(cracks).toHaveLength(4)
    expect(cracks.reduce((sum, c) => sum + c.damage, 0)).toBe(7)
    for (const c of cracks) {
      expect(c.damage).toBeGreaterThanOrEqual(1)
      expect(c.damage).toBeLessThanOrEqual(3)
    }
  })

  it('shows a damaged star as cracked even when the hit count is missing or impossible', () => {
    expect(restoredCracks('g', 0, 0)).toHaveLength(0)
    expect(restoredCracks('g', 5, 0).length).toBeGreaterThanOrEqual(2)
    expect(restoredCracks('g', 12, 1).length).toBeGreaterThanOrEqual(4)
    expect(restoredCracks('g', 2, 9)).toHaveLength(2)
  })
})
