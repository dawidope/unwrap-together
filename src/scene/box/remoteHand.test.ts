import { describe, expect, it } from 'vitest'
import { createTrack } from './remoteHand'

const out = { x: 0, y: 0, z: 0 }

/** A hand moving along x at 1 unit a second, reported every `every` ms from t = 1000. */
function stream(every: number, count: number) {
  const track = createTrack()
  for (let i = 0; i < count; i++) track.push(1000 + i * every, (i * every) / 1000, 1, -2)
  return track
}

describe('remote hand', () => {
  it('has nothing to show before the first report, or after a clear', () => {
    const track = createTrack()
    expect(track.sample(1000, out)).toBe(false)
    track.push(1000, 1, 2, 3)
    expect(track.sample(1000, out)).toBe(true)
    expect(out).toEqual({ x: 1, y: 2, z: 3 })
    track.clear()
    expect(track.sample(1001, out)).toBe(false)
  })

  it('plays the hand back a little late, moving evenly between the reports', () => {
    const track = stream(40, 3)
    const delay = track.delay
    expect(delay).toBeGreaterThanOrEqual(80)
    expect(delay).toBeLessThanOrEqual(120)
    // Sampled every frame while the reports keep coming, it moves at the hand's own speed, with no steps at the reports.
    let last = -1
    let sent = 3
    for (let now = 1000 + delay; now <= 1800; now += 8) {
      for (; 1000 + sent * 40 <= now; sent++) track.push(1000 + sent * 40, (sent * 40) / 1000, 1, -2)
      expect(track.sample(now, out)).toBe(true)
      expect(out.x).toBeCloseTo((now - delay - 1000) / 1000, 5)
      expect(out.y).toBe(1)
      expect(out.z).toBe(-2)
      if (last >= 0) expect(out.x - last).toBeCloseTo(0.008, 5)
      last = out.x
    }
  })

  it('waits longer for a slower stream (the elf, ten times a second)', () => {
    const track = stream(100, 8)
    expect(track.delay).toBeGreaterThan(120)
    expect(track.delay).toBeLessThanOrEqual(200)
  })

  it('carries on briefly when a report is late, then waits where it is', () => {
    const track = stream(40, 6) // the last report is at 1200, x = 0.2
    const delay = track.delay
    // 60 ms past the last report: it has gone on at the same speed.
    expect(track.sample(1260 + delay, out)).toBe(true)
    expect(out.x).toBeCloseTo(0.26, 5)
    // Much later (but not yet given up): it has not run away, it waits a short way on.
    expect(track.sample(1400 + delay, out)).toBe(true)
    const waited = out.x
    expect(waited).toBeGreaterThan(0.26)
    expect(waited).toBeLessThan(0.36)
    expect(track.sample(1500 + delay, out)).toBe(true)
    expect(out.x).toBe(waited)
    // The late report arrives: it goes on from there without a jump back of more than the wait was ahead.
    track.push(1520 + delay, 0.5, 1, -2)
    expect(track.sample(1520 + delay, out)).toBe(true)
    expect(out.x).toBeGreaterThanOrEqual(0.2)
    expect(out.x).toBeLessThan(0.5)
  })

  it('gives the hand up when nothing has come for too long', () => {
    const track = stream(40, 6)
    expect(track.sample(1200 + 449, out)).toBe(true)
    expect(track.sample(1200 + 451, out)).toBe(false)
    // A new report after that starts afresh: no line is drawn from where the old hand was.
    track.push(3000, 5, 5, 5)
    expect(track.sample(3000, out)).toBe(true)
    expect(out).toEqual({ x: 5, y: 5, z: 5 })
  })

  it('keeps only the last few reports', () => {
    const track = createTrack()
    for (let i = 0; i < 500; i++) track.push(i * 40, i, 0, 0)
    expect(track.sample(499 * 40, out)).toBe(true)
    expect(out.x).toBeGreaterThan(495)
  })
})
