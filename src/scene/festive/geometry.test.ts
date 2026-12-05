import { Color } from 'three'
import { describe, expect, it } from 'vitest'
import { bauble, firSprig, looseRibbon, pineCone, placed } from './geometry'

const grey = new Color(0.5, 0.5, 0.5)

/** The box of a geometry, and whether every number in it is a number. */
function measure(g: ReturnType<typeof firSprig>) {
  g.computeBoundingBox()
  const position = g.attributes.position.array as Float32Array
  return { box: g.boundingBox!, finite: position.every(Number.isFinite), corners: position.length / 3 }
}

describe('floor dressing', () => {
  it('builds a sprig that lies on the floor along +x, the same every time', () => {
    const a = measure(firSprig({ length: 0.7, seed: 3, green: grey, bark: grey }))
    const b = measure(firSprig({ length: 0.7, seed: 3, green: grey, bark: grey }))
    expect(a.finite).toBe(true)
    expect(a.box).toEqual(b.box)
    expect(a.box.min.y).toBeGreaterThanOrEqual(0)
    expect(a.box.max.y).toBeLessThan(0.2)
    expect(a.box.max.x).toBeGreaterThan(0.7)
    expect(a.box.max.x).toBeLessThan(0.85)
    // Cheap enough for a phone: a few thousand corners.
    expect(a.corners).toBeLessThan(6000)
  })

  it('builds a pine cone that rests on the floor', () => {
    const c = measure(pineCone({ length: 0.24, seed: 5, wood: grey, tip: grey }))
    expect(c.finite).toBe(true)
    expect(c.box.min.y).toBeGreaterThan(-0.02)
    expect(c.box.max.y).toBeLessThan(0.24)
  })

  it('builds a bauble that sits on the floor, cap and all', () => {
    const b = measure(bauble({ radius: 0.12, lean: 1, turn: 0.4, glass: grey, brass: grey, detail: 20 }))
    expect(b.finite).toBe(true)
    expect(b.box.min.y).toBeCloseTo(0, 3)
    expect(b.box.max.y).toBeLessThan(0.3)
  })

  it('lays a ribbon through its points, low on the floor', () => {
    const r = measure(looseRibbon({ points: [[0, 0], [0.3, 0.1], [0.6, 0], [0.9, 0.1]], width: 0.1, satin: grey }))
    expect(r.finite).toBe(true)
    expect(r.box.min.y).toBeGreaterThanOrEqual(0)
    expect(r.box.max.y).toBeLessThan(0.2)
    expect(r.box.min.x).toBeLessThan(0.05)
    expect(r.box.max.x).toBeGreaterThan(0.9)
  })

  it('sets a piece down where it is told', () => {
    const b = measure(placed(bauble({ radius: 0.1, lean: 0, turn: 0, glass: grey, brass: grey, detail: 12 }), 2, -1, 0.5))
    expect((b.box.min.x + b.box.max.x) / 2).toBeCloseTo(2, 2)
    expect((b.box.min.z + b.box.max.z) / 2).toBeCloseTo(-1, 2)
  })
})
