import { describe, expect, it } from 'vitest'
import { MAX_ANGLE, stepPendulum } from './rope'

const DT = 1 / 60

function run(
  s: { angle: number; vel: number },
  target: { x: number; y: number },
  seconds: number,
  onStep?: (s: { angle: number; vel: number }) => void,
) {
  for (let t = 0; t < seconds; t += DT) {
    s = stepPendulum(s, target, DT)
    onStep?.(s)
  }
  return s
}

describe('stepPendulum', () => {
  it('converges to target without overshoot beyond 15% after impulse decay', () => {
    // A hit: the star swings out and comes back to rest under the hand.
    let s = stepPendulum({ angle: 0, vel: 0 }, { x: 0, y: 0 }, DT, 2.5)
    let swungOut = 0
    s = run(s, { x: 0, y: 0 }, 4, (q) => (swungOut = Math.max(swungOut, Math.abs(q.angle))))
    expect(swungOut).toBeGreaterThan(0.05)
    expect(Math.abs(s.angle)).toBeLessThan(0.002)
    expect(Math.abs(s.vel)).toBeLessThan(0.01)

    // Then the giver pulls the rope all the way to one side.
    let peak = 0
    s = run(s, { x: 1, y: 0 }, 5, (q) => (peak = Math.max(peak, q.angle)))
    expect(peak).toBeGreaterThan(MAX_ANGLE)
    expect(peak).toBeLessThanOrEqual(MAX_ANGLE * 1.15)
    expect(s.angle).toBeCloseTo(MAX_ANGLE, 3)
  })

  it('swings in the direction of the impulse', () => {
    const rest = { angle: 0, vel: 0 }
    expect(run(stepPendulum(rest, { x: 0, y: 0 }, DT, 1), { x: 0, y: 0 }, 0.2).angle).toBeGreaterThan(0)
    expect(run(stepPendulum(rest, { x: 0, y: 0 }, DT, -1), { x: 0, y: 0 }, 0.2).angle).toBeLessThan(0)
  })

  it('does not depend on the frame rate', () => {
    const target = { x: -0.6, y: 0.4 }
    const fast = run({ angle: 0, vel: 0 }, target, 1)
    let slow = { angle: 0, vel: 0 }
    for (let i = 0; i < 20; i++) slow = stepPendulum(slow, target, 1 / 20)
    expect(slow.angle).toBeCloseTo(fast.angle, 2)
  })

  it('clamps the target and survives a long frame', () => {
    const s = run({ angle: 0, vel: 0 }, { x: 9, y: -9 }, 6)
    expect(s.angle).toBeCloseTo(MAX_ANGLE, 3)
    const hitch = stepPendulum({ angle: 0.1, vel: 3 }, { x: 0, y: 0 }, 5)
    expect(Number.isFinite(hitch.angle)).toBe(true)
    expect(Math.abs(hitch.angle)).toBeLessThan(1)
  })

  it('does not mutate its input and can write into a given object', () => {
    const s = { angle: 0.1, vel: 0 }
    const out = { angle: 0, vel: 0 }
    const next = stepPendulum(s, { x: 0, y: 0 }, DT, 0, out)
    expect(s).toEqual({ angle: 0.1, vel: 0 })
    expect(next).toBe(out)
    expect(out.angle).toBeLessThan(0.1)
  })
})
