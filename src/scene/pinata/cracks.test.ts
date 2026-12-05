import { describe, expect, it } from 'vitest'
import { crackPaths, restoredCracks } from './cracks'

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

describe('restoredCracks', () => {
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
