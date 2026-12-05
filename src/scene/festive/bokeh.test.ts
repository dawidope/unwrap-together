import { describe, expect, it } from 'vitest'
import { bokehDrive, bokehLevel, bulbGain, layoutBokeh } from './bokeh'

const reserved = { top: 150, bottom: 230 }

describe('layoutBokeh', () => {
  it('hangs the same string every time', () => {
    expect(layoutBokeh(412, 915, 10, reserved)).toEqual(layoutBokeh(412, 915, 10, reserved))
  })

  it('keeps every light off the caption bands of a phone', () => {
    const short = 412
    for (const b of layoutBokeh(412, 915, 14, reserved)) {
      expect((b.y - b.r) * short).toBeGreaterThanOrEqual(reserved.top - 1e-6)
      expect((b.y + b.r) * short).toBeLessThanOrEqual(915 - reserved.bottom)
    }
  })

  it('keeps the lights inside the canvas on a wide screen', () => {
    const lights = layoutBokeh(1719, 1202, 14, reserved)
    expect(lights).toHaveLength(14)
    for (const b of lights) {
      expect(b.x * 1202).toBeGreaterThan(0)
      expect(b.x * 1202).toBeLessThan(1719)
      expect(b.y * 1202).toBeGreaterThan(0)
      expect(b.y * 1202).toBeLessThan(1202 * 0.7)
    }
  })

  it('is a string of warm lights: no bulb is bluer than it is red', () => {
    for (const b of layoutBokeh(412, 915, 14, reserved)) {
      expect(b.tint[0]).toBeGreaterThan(b.tint[2])
      expect(b.warm[0]).toBeGreaterThan(b.warm[2])
    }
  })
})

describe('the level of the string', () => {
  it('is fully on with the lights down, whatever came before', () => {
    expect(bokehLevel(1, 0, false)).toBe(1)
    expect(bokehLevel(1, 1, true)).toBe(1)
  })

  it('keeps a few bulbs on with the lights up, and a few more after the reveal', () => {
    const before = bokehLevel(0, 0, false)
    const after = bokehLevel(0, 1, false)
    expect(before).toBeGreaterThan(0)
    expect(after).toBeGreaterThan(before)
    expect(after).toBeLessThan(1)
    const lit = (level: number) => layoutBokeh(412, 915, 14, reserved).filter((b) => bulbGain(b.rank, level) > 0.5).length
    expect(lit(before)).toBeGreaterThan(0)
    expect(lit(before)).toBeLessThan(lit(1))
    expect(lit(1)).toBe(14)
  })

  it('brings each bulb on smoothly, the low ranks first', () => {
    expect(bulbGain(0, 0)).toBe(0)
    expect(bulbGain(0, 0.28)).toBe(1)
    expect(bulbGain(1, 0.7)).toBe(0)
    expect(bulbGain(1, 1)).toBe(1)
    expect(bulbGain(0.5, 0.5)).toBeGreaterThan(0)
    expect(bulbGain(0.5, 0.5)).toBeLessThan(1)
  })

  it('drives the bulbs harder on lit paper and plainly with the lights down', () => {
    expect(bokehDrive('day', 0)).toBeGreaterThan(bokehDrive('evening', 0))
    expect(bokehDrive('day', 1)).toBe(1)
    expect(bokehDrive('evening', 1)).toBe(1)
  })
})
