import { describe, expect, it } from 'vitest'
import { swipeToSwing } from './swing'

/** A straight swipe from (x0, y0), `px` long along `angle`, lasting `ms`, sampled every 8 ms. */
function swipe(px: number, ms: number, angle = 0, x0 = 100, y0 = 400) {
  const points = []
  const n = Math.max(1, Math.round(ms / 8))
  for (let i = 0; i <= n; i++) {
    const k = i / n
    points.push({ x: x0 + Math.cos(angle) * px * k, y: y0 + Math.sin(angle) * px * k, t: 1000 + ms * k })
  }
  return points
}

describe('swipeToSwing', () => {
  it('returns null for short swipes and power 1 for fast swipes', () => {
    expect(swipeToSwing([])).toBeNull()
    expect(swipeToSwing([{ x: 5, y: 5, t: 0 }])).toBeNull()
    expect(swipeToSwing(swipe(39, 30))).toBeNull()
    expect(swipeToSwing(swipe(41, 30))).not.toBeNull()

    // 300 px in 100 ms is 3 px/ms, above the 2.2 px/ms that counts as full power.
    expect(swipeToSwing(swipe(300, 100))?.power).toBe(1)
  })

  it('scales power with speed', () => {
    // 1.1 px/ms is half of full power.
    expect(swipeToSwing(swipe(220, 200))?.power).toBeCloseTo(0.5, 1)
    const slow = swipeToSwing(swipe(100, 500))
    expect(slow?.power).toBeGreaterThan(0)
    expect(slow?.power).toBeLessThan(0.15)
  })

  it('uses the fastest part of the swipe, not the average', () => {
    // A finger that rests for 400 ms and then whips across.
    const rest = [{ x: 100, y: 400, t: 600 }]
    expect(swipeToSwing([...rest, ...swipe(300, 100)])?.power).toBe(1)
  })

  it('reports the direction from start to end as a unit vector', () => {
    const right = swipeToSwing(swipe(200, 100))!
    expect(right.dir[0]).toBeCloseTo(1)
    expect(right.dir[1]).toBeCloseTo(0)

    const upLeft = swipeToSwing(swipe(200, 100, (-3 * Math.PI) / 4))!
    expect(upLeft.dir[0]).toBeCloseTo(-Math.SQRT1_2)
    expect(upLeft.dir[1]).toBeCloseTo(-Math.SQRT1_2)
    expect(Math.hypot(...upLeft.dir)).toBeCloseTo(1)
  })

  it('is not fooled by two samples with the same timestamp', () => {
    const points = swipe(100, 500)
    points.splice(3, 0, { ...points[3] })
    const s = swipeToSwing(points)!
    expect(Number.isFinite(s.power)).toBe(true)
    expect(s.power).toBeLessThan(0.2)
  })
})
