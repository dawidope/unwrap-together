import { describe, expect, it } from 'vitest'
import { hang } from './catenary'

const points = (span: number, rise: number, length: number, count = 64) => {
  const out = new Float32Array((count + 1) * 2)
  const drawn = hang(span, rise, length, count, out)
  return { out, drawn, y: (i: number) => out[i * 2 + 1], x: (i: number) => out[i * 2] }
}

describe('a hanging string', () => {
  it('starts at the first point and ends at the second', () => {
    const p = points(3.2, 1, 3.45)
    expect(p.x(0)).toBe(0)
    expect(p.y(0)).toBeCloseTo(0, 6)
    expect(p.x(64)).toBeCloseTo(3.2, 6)
    expect(p.y(64)).toBeCloseTo(1, 4)
  })

  it('is as long as it was cut', () => {
    expect(points(3.2, 1, 3.45, 256).drawn).toBeCloseTo(3.45, 2)
    expect(points(2, -0.5, 2.6, 256).drawn).toBeCloseTo(2.6, 2)
  })

  it('sags: between level ends it hangs below both, lowest in the middle', () => {
    const p = points(2, 0, 2.3)
    for (let i = 1; i < 64; i++) expect(p.y(i)).toBeLessThan(0)
    expect(p.y(32)).toBeLessThan(p.y(10))
    expect(p.y(32)).toBeCloseTo(p.y(32), 6)
    expect(p.y(10)).toBeCloseTo(p.y(54), 5)
  })

  it('never rises above the straight line between its ends', () => {
    const p = points(3.2, 1, 3.5)
    for (let i = 1; i < 64; i++) expect(p.y(i)).toBeLessThan((1 * i) / 64 + 1e-6)
  })

  it('is the straight line when there is no slack to hang', () => {
    const p = points(3, 4, 5)
    expect(p.y(32)).toBeCloseTo(2, 6)
    expect(p.drawn).toBeCloseTo(5, 5)
    const short = points(3, 4, 4)
    expect(short.y(64)).toBeCloseTo(4, 6)
  })

  it('gives numbers for a string that hangs straight down', () => {
    const p = points(0, -1, 1.2)
    expect(Array.from(p.out).every(Number.isFinite)).toBe(true)
  })
})
