import { describe, expect, it } from 'vitest'
import { SwipeTracker, pathCrossesCircle, swipeToSwing } from './swing'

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

describe('SwipeTracker', () => {
  it('hesitant swipe still swings', () => {
    const tracker = new SwipeTracker()
    tracker.begin({ x: 100, y: 400, t: 0 })
    // The finger rests, trembling, for 600 ms: longer than a whole swipe may take.
    for (let t = 16; t <= 600; t += 16) {
      expect(tracker.add({ x: 100 + Math.sin(t) * 3, y: 400 + Math.cos(t) * 3, t })).toBe(false)
    }
    // Then it whips across: 300 px in 100 ms.
    for (let i = 1; i <= 12; i++) {
      expect(tracker.add({ x: 100 + i * 25, y: 400 - i * 5, t: 600 + i * 8.3 })).toBe(false)
    }
    const swing = tracker.end()
    expect(swing?.power).toBe(1)
    expect(swing?.dir[0]).toBeGreaterThan(0.9)
  })

  it('asks to be read 450 ms after the finger gets going', () => {
    const tracker = new SwipeTracker()
    tracker.begin({ x: 0, y: 0, t: 0 })
    let readAt = -1
    for (let t = 10; t <= 800 && readAt < 0; t += 10) {
      if (tracker.add({ x: t * 0.5, y: 0, t })) readAt = t
    }
    expect(readAt).toBeGreaterThan(450)
    expect(readAt).toBeLessThan(520)
    expect(tracker.end()).not.toBeNull()
    // Nothing is left over for a second reading.
    expect(tracker.end()).toBeNull()
  })

  it('starts over when a slow start went nowhere', () => {
    const tracker = new SwipeTracker()
    tracker.begin({ x: 0, y: 0, t: 0 })
    // 25 px in 600 ms: past the slop, but not a swing.
    for (let t = 20; t <= 600; t += 20) expect(tracker.add({ x: t / 24, y: 0, t })).toBe(false)
    for (let i = 1; i <= 12; i++) tracker.add({ x: 25 + i * 25, y: 0, t: 600 + i * 8.3 })
    expect(tracker.end()?.power).toBe(1)
  })
})

describe('pathCrossesCircle', () => {
  const at = (x: number, y: number) => ({ x, y, t: 0 })

  it('catches a fast flick whose samples land on either side', () => {
    expect(pathCrossesCircle([at(0, 100), at(400, 100)], 200, 100, 30)).toBe(true)
    expect(pathCrossesCircle([at(0, 100), at(400, 125)], 200, 100, 30)).toBe(true)
  })

  it('misses a path that passes beside the circle or stops short of it', () => {
    expect(pathCrossesCircle([at(0, 140), at(400, 140)], 200, 100, 30)).toBe(false)
    expect(pathCrossesCircle([at(0, 100), at(150, 100)], 200, 100, 30)).toBe(false)
  })

  it('counts a single sample inside', () => {
    expect(pathCrossesCircle([at(210, 110)], 200, 100, 30)).toBe(true)
    expect(pathCrossesCircle([], 200, 100, 30)).toBe(false)
  })
})
