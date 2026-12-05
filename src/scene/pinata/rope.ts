/** The rope angle, in radians, when the giver's hand is all the way to one side. */
export const MAX_ANGLE = 0.2

/** Natural frequency of the swing in rad/s: a period of about 1.5 s. */
const OMEGA = 4.2
/** Damping ratio. At 0.55 a pull overshoots by about 13% and settles in one swing. */
const ZETA = 0.55
/** Raising the hand shortens the rope, and a shorter rope swings faster. */
const SHORTEN = 0.3

const STEP = 1 / 240
/** A stalled tab must not turn into one huge step. */
const MAX_DT = 0.1

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/**
 * One step of the piñata on its rope: a damped pendulum that follows the hand.
 *
 * `target` is where the giver holds the rope, each axis in [-1, 1]: `x` is the
 * side the star is pulled to, `y` is how far it is lifted. `impulse` is added
 * to the angular velocity before the step (a hit). The result is a new state;
 * pass `out` to have it written there instead (it may be `s` itself).
 */
export function stepPendulum(
  s: { angle: number; vel: number },
  target: { x: number; y: number },
  dt: number,
  impulse = 0,
  out: { angle: number; vel: number } = { angle: 0, vel: 0 },
): { angle: number; vel: number } {
  const goal = clamp(target.x, -1, 1) * MAX_ANGLE
  const w = OMEGA / Math.sqrt(1 - SHORTEN * clamp(target.y, -1, 1))

  let angle = s.angle
  let vel = s.vel + impulse
  // Fixed small steps (semi-implicit Euler), so the motion is the same at any frame rate.
  let left = clamp(dt, 0, MAX_DT)
  while (left > 1e-9) {
    const h = Math.min(left, STEP)
    vel += (-w * w * (angle - goal) - 2 * ZETA * w * vel) * h
    angle += vel * h
    left -= h
  }

  out.angle = angle
  out.vel = vel
  return out
}
