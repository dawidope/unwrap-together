import { describe, expect, it } from 'vitest'
import { BURST_SLOWMO, scaleAt } from './slowmo'

describe('scaleAt', () => {
  it('follows the burst curve: 1, a tenth within 120 ms, held 2.4 s, back over 600 ms', () => {
    expect(scaleAt(BURST_SLOWMO, -5)).toBe(1)
    expect(scaleAt(BURST_SLOWMO, 0)).toBe(1)
    expect(scaleAt(BURST_SLOWMO, 60)).toBeCloseTo(0.55, 5)
    expect(scaleAt(BURST_SLOWMO, 120)).toBeCloseTo(0.1, 5)
    expect(scaleAt(BURST_SLOWMO, 1500)).toBeCloseTo(0.1, 5)
    expect(scaleAt(BURST_SLOWMO, 2520)).toBeCloseTo(0.1, 5)
    expect(scaleAt(BURST_SLOWMO, 2820)).toBeCloseTo(0.55, 5)
    expect(scaleAt(BURST_SLOWMO, 3120)).toBe(1)
    expect(scaleAt(BURST_SLOWMO, 9999)).toBe(1)
  })

  it('an empty timeline is real time', () => {
    expect(scaleAt([], 100)).toBe(1)
  })
})
