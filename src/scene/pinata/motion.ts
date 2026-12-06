import type { Vector3 } from 'three'
import { stepPendulum } from './rope'
import { CONE_DIRS, POINTS, TIP_D } from './star'

/** How far the giver can raise or lower the star, in world units. */
export const LIFT = 0.24
/** Length of the string a tassel's weight swings on, in world units. */
const TASSEL_REACH = 0.3

type Spring = { x: number; v: number }

/** A damped spring towards `to`, one semi-implicit step. */
function spring(s: Spring, to: number, omega: number, zeta: number, dt: number): void {
  s.v += (-omega * omega * (s.x - to) - 2 * zeta * omega * s.v) * dt
  s.x += s.v * dt
}

/**
 * How the star moves, as plain numbers: the rope is a pendulum under the
 * giver's hand, and the star hangs from it by a knot, free to rock, nod and
 * spin. Nothing in here is allocated after it is created.
 */
export function createMotion() {
  return {
    time: 0,
    /** The shared wind, 0..1. */
    wind: 0.5,
    /** Where the rope is held, each axis in [-1, 1]. */
    target: { x: 0, y: 0 },
    goal: { x: 0, y: 0 },
    /** The swing of the rope: side to side, and to and fro. */
    side: { angle: 0, vel: 0 },
    depth: { angle: 0, vel: 0 },
    /** How far the star is lifted, in world units. */
    lift: 0,
    /** The star on its knot: tilt in the plane, tilt in depth, spin about the rope. */
    rock: { x: 0, v: 0 },
    nod: { x: 0, v: 0 },
    twist: { x: 0, v: 0 },
    /** The shell giving under a blow: 0 at rest. */
    squash: { x: 0, v: 0 },
    /** Seconds the motion stays frozen at the moment of impact. */
    freeze: 0,
    /**
     * How broken the star is, 0..1 (the room's damage over `PINATA_HP`). A
     * tired star takes a blow harder, is slower to find its shape again and
     * hangs a little crooked.
     */
    wear: 0,
    /** Which way it hangs crooked, -1 or 1. */
    crook: 1,
    /** The weight at the end of each tassel: position and velocity, in world space. */
    bobs: new Float32Array(POINTS * 3),
    bobVel: new Float32Array(POINTS * 3),
    settled: false,
  }
}
export type Motion = ReturnType<typeof createMotion>

/**
 * A blow from the stick. `side` is -1 or 1, the way the stick was going;
 * `force` is about 1; `spin` in [-1, 1] picks how the star winds up.
 */
export function strike(m: Motion, side: number, force: number, spin: number): void {
  // The same blow moves a broken star further: there is less holding it together.
  const f = force * (1 + 0.45 * m.wear)
  m.side.vel += side * 1.15 * f
  m.depth.vel += 0.9 * f
  m.rock.v += side * 1.8 * f
  m.nod.v += 1.4 * f
  m.twist.v += (Math.sign(spin) || 1) * (0.5 + 0.6 * Math.abs(spin)) * f
  m.squash.x = (0.085 + 0.05 * m.wear) * force
  m.squash.v = 0
  // Everything holds still for two to four frames: the harder the blow, the longer. That is the weight.
  m.freeze = 0.032 + 0.018 * force
}

/** Advances the rope and the star by `dt` seconds. */
export function stepMotion(m: Motion, dt: number): void {
  m.time += dt
  const t = m.time
  m.wind = 0.5 + 0.3 * Math.sin(t * 0.61) + 0.2 * Math.sin(t * 1.73 + 1.3)

  let step = dt
  if (m.freeze > 0) {
    m.freeze -= dt
    step = 0
  }

  // The rope follows the hand, and is never quite still.
  m.goal.x = m.target.x + 0.2 * Math.sin(t * 1.85) + 0.08 * Math.sin(t * 0.83 + 2)
  m.goal.y = m.target.y
  stepPendulum(m.side, m.goal, step, 0, m.side)
  m.goal.x = 0.1 * Math.sin(t * 1.1 + 0.7)
  stepPendulum(m.depth, m.goal, step, 0, m.depth)
  m.lift += (m.target.y * LIFT - m.lift) * (1 - Math.exp(-dt * 7))

  // The star lags behind the rope, rocks after a blow and winds slowly about the rope.
  const h = step / 2
  for (let i = 0; i < 2 && h > 0; i++) {
    const w = m.wear
    spring(m.rock, -0.45 * m.side.angle - 0.1 * m.side.vel + 0.16 * m.crook * w * w, 8.2 - 1.6 * w, 0.17 - 0.07 * w, h)
    spring(m.nod, -0.45 * m.depth.angle - 0.1 * m.depth.vel + 0.07 * w * w, 7.4 - 1.4 * w, 0.2 - 0.08 * w, h)
    spring(m.twist, 0.13 * Math.sin(t * 0.47) + 0.05 * Math.sin(t * 1.21), 2.7, 0.13, h)
    // A fresh shell springs straight back; a broken one sags back slowly and keeps a dent.
    spring(m.squash, 0.03 * w, 27 - 15 * w, 0.3 + 0.25 * w, h)
  }
}

/**
 * The tassels: under the tip of each cone a weight swings on a short string,
 * pulled along by the star and by the wind. Writes the direction each one
 * hangs in, in world space, to `hang`. `star` is the star's world matrix.
 * A cone that is `loose` has left the star; its tassel is not ours any more.
 */
export function stepTassels(m: Motion, star: ArrayLike<number>, dt: number, hang: Vector3[], loose?: ArrayLike<number>): void {
  const { bobs, bobVel, time: t } = m
  const gust = m.wind - 0.5
  const h = dt / 2
  const drag = Math.exp(-2.4 * h)

  for (let i = 0; i < POINTS; i++) {
    if (loose?.[i]) continue
    const lx = CONE_DIRS[i].x * TIP_D
    const ly = CONE_DIRS[i].y * TIP_D
    const ax = star[0] * lx + star[4] * ly + star[12]
    const ay = star[1] * lx + star[5] * ly + star[13]
    const az = star[2] * lx + star[6] * ly + star[14]
    const o = i * 3
    if (!m.settled) {
      bobs[o] = ax
      bobs[o + 1] = ay - TASSEL_REACH
      bobs[o + 2] = az
    }

    for (let k = 0; k < 2; k++) {
      bobVel[o] = (bobVel[o] + gust * 2.2 * Math.sin(t * 1.3 + i * 1.9) * h) * drag
      bobVel[o + 1] = (bobVel[o + 1] - 9.8 * h) * drag
      bobVel[o + 2] = (bobVel[o + 2] + gust * 1.4 * Math.cos(t * 0.9 + i * 2.3) * h) * drag
      // Move, then put the weight back on its string and take the pull into its velocity.
      const dx = bobs[o] + bobVel[o] * h - ax
      const dy = bobs[o + 1] + bobVel[o + 1] * h - ay
      const dz = bobs[o + 2] + bobVel[o + 2] * h - az
      const s = TASSEL_REACH / (Math.hypot(dx, dy, dz) || 1)
      const nx = ax + dx * s
      const ny = ay + dy * s
      const nz = az + dz * s
      bobVel[o] = (nx - bobs[o]) / h
      bobVel[o + 1] = (ny - bobs[o + 1]) / h
      bobVel[o + 2] = (nz - bobs[o + 2]) / h
      bobs[o] = nx
      bobs[o + 1] = ny
      bobs[o + 2] = nz
    }
    hang[i].set(bobs[o] - ax, bobs[o + 1] - ay, bobs[o + 2] - az).divideScalar(TASSEL_REACH)
  }
  m.settled = true
}
