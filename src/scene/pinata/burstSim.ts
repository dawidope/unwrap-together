import { BURST_KINDS, type BurstParticle } from './burst'

/** The simulation only ever advances in steps of this size, so it is the same on every device. */
export const FIXED_STEP = 1 / 120
/** Floats per piece in `BurstSim.out`: x, y, z, angle of the tumble, rest (0 in the air, 1 lying on the floor). */
export const OUT_STRIDE = 5

const GRAVITY = 9.8

/** How each kind moves through the air and meets the floor, in the order of `BURST_KINDS`. */
const BODY = [
  // shard: stiff paper shell, falls fast, clatters once
  { drag: 1.9, weight: 0.62, bounce: 0.28, grip: 0.6, sway: 0.5, lift: 0.012 },
  // candy: heavy, bounces and rolls
  { drag: 0.55, weight: 1, bounce: 0.46, grip: 0.72, sway: 0, lift: 0.034 },
  // confetti: all air, drifts down
  { drag: 3.6, weight: 0.3, bounce: 0, grip: 0, sway: 2.6, lift: 0.003 },
  // tissue: slower still
  { drag: 3.1, weight: 0.23, bounce: 0, grip: 0, sway: 1.9, lift: 0.005 },
].map((b) => ({ ...b, keep: Math.exp(-b.drag * FIXED_STEP) }))

/** Speed lost per step by something sliding on the floor, and by its tumble. */
const SLIDE = Math.exp(-7 * FIXED_STEP)
const SETTLE = Math.exp(-12 * FIXED_STEP)
/** Seconds a piece takes to lie down once it stays on the floor. */
const LIE_DOWN = 0.22

/** The flying pieces as plain numbers. Nothing in here is allocated after it is created. */
export interface BurstSim {
  capacity: number
  count: number
  /** Pieces still moving. */
  awake: number
  /** Simulated seconds since the burst. */
  time: number
  kind: Uint8Array
  asleep: Uint8Array
  pos: Float32Array
  vel: Float32Array
  angle: Float32Array
  /** Rate of the tumble, radians per second. */
  omega: Float32Array
  rest: Float32Array
  /** Height at which the piece lies on the floor. */
  lift: Float32Array
  phase: Float32Array
  /** The state one step ago, for drawing between steps. */
  before: Float32Array
  /** What is drawn: `OUT_STRIDE` floats per piece. */
  out: Float32Array
}

export function createBurstSim(capacity: number): BurstSim {
  return {
    capacity,
    count: 0,
    awake: 0,
    time: 0,
    kind: new Uint8Array(capacity),
    asleep: new Uint8Array(capacity),
    pos: new Float32Array(capacity * 3),
    vel: new Float32Array(capacity * 3),
    angle: new Float32Array(capacity),
    omega: new Float32Array(capacity),
    rest: new Float32Array(capacity),
    lift: new Float32Array(capacity),
    phase: new Float32Array(capacity),
    before: new Float32Array(capacity * OUT_STRIDE),
    out: new Float32Array(capacity * OUT_STRIDE),
  }
}

/**
 * Puts the pieces where the star was. `star` is the star's world matrix (16
 * numbers, column-major): positions and velocities turn with it.
 */
export function loadBurstSim(s: BurstSim, particles: readonly BurstParticle[], star: ArrayLike<number>): void {
  const n = Math.min(particles.length, s.capacity)
  s.count = n
  s.awake = n
  s.time = 0
  for (let i = 0; i < n; i++) {
    const p = particles[i]
    const k = BURST_KINDS.indexOf(p.kind)
    const o = i * 3
    const [x, y, z] = p.pos
    const [vx, vy, vz] = p.vel
    s.pos[o] = star[0] * x + star[4] * y + star[8] * z + star[12]
    s.pos[o + 1] = Math.max(BODY[k].lift, star[1] * x + star[5] * y + star[9] * z + star[13])
    s.pos[o + 2] = star[2] * x + star[6] * y + star[10] * z + star[14]
    s.vel[o] = star[0] * vx + star[4] * vy + star[8] * vz
    s.vel[o + 1] = star[1] * vx + star[5] * vy + star[9] * vz
    s.vel[o + 2] = star[2] * vx + star[6] * vy + star[10] * vz
    s.kind[i] = k
    s.asleep[i] = 0
    s.angle[i] = 0
    s.omega[i] = Math.hypot(p.spin[0], p.spin[1], p.spin[2])
    s.rest[i] = 0
    // Flat pieces lie at slightly different heights, so they do not fight for the same depth.
    s.lift[i] = BODY[k].lift * (k === 1 ? p.scale / 0.1 : 1 + 2 * ((i * 0.618034) % 1))
    s.phase[i] = (i * 2.399963) % (Math.PI * 2)
  }
  remember(s)
  writeBurstSim(s, 1)
}

function remember(s: BurstSim): void {
  const { pos, angle, rest, before } = s
  for (let i = 0; i < s.count; i++) {
    const o = i * 3
    const b = i * OUT_STRIDE
    before[b] = pos[o]
    before[b + 1] = pos[o + 1]
    before[b + 2] = pos[o + 2]
    before[b + 3] = angle[i]
    before[b + 4] = rest[i]
  }
}

/** One fixed step: ballistic flight with drag, a bounce on the floor, and rest. */
export function stepBurstSim(s: BurstSim): void {
  const h = FIXED_STEP
  const { pos, vel, angle, omega, rest, lift, phase, kind, asleep } = s
  remember(s)
  s.time += h
  const t = s.time

  for (let i = 0; i < s.count; i++) {
    if (asleep[i]) continue
    const body = BODY[kind[i]]
    const o = i * 3
    let vx = vel[o]
    let vy = vel[o + 1] - GRAVITY * body.weight * h
    let vz = vel[o + 2]

    // Paper does not fall straight: it slips from side to side.
    if (body.sway > 0 && rest[i] === 0) {
      vx += body.sway * Math.sin(phase[i] + t * 5.3) * h
      vz += body.sway * Math.cos(phase[i] * 1.7 + t * 4.1) * h
    }
    vx *= body.keep
    vy *= body.keep
    vz *= body.keep

    pos[o] += vx * h
    pos[o + 1] += vy * h
    pos[o + 2] += vz * h
    angle[i] += omega[i] * h

    if (pos[o + 1] <= lift[i]) {
      pos[o + 1] = lift[i]
      if (vy < -0.5 && body.bounce > 0) {
        vy = -vy * body.bounce
        vx *= body.grip
        vz *= body.grip
        omega[i] *= 0.6
      } else {
        // It stays down: it slides to a stop and lies flat.
        vy = 0
        vx *= SLIDE
        vz *= SLIDE
        omega[i] *= SETTLE
        rest[i] = Math.min(1, rest[i] + h / LIE_DOWN)
        if (rest[i] === 1 && vx * vx + vz * vz < 4e-4) {
          vx = 0
          vz = 0
          omega[i] = 0
          asleep[i] = 1
          s.awake--
        }
      }
    }

    vel[o] = vx
    vel[o + 1] = vy
    vel[o + 2] = vz
  }
}

/** Fills `out` with the state `alpha` of the way from the last step to this one. */
export function writeBurstSim(s: BurstSim, alpha: number): void {
  const { pos, angle, rest, before, out } = s
  for (let i = 0; i < s.count; i++) {
    const o = i * 3
    const b = i * OUT_STRIDE
    out[b] = before[b] + (pos[o] - before[b]) * alpha
    out[b + 1] = before[b + 1] + (pos[o + 1] - before[b + 1]) * alpha
    out[b + 2] = before[b + 2] + (pos[o + 2] - before[b + 2]) * alpha
    out[b + 3] = before[b + 3] + (angle[i] - before[b + 3]) * alpha
    out[b + 4] = before[b + 4] + (rest[i] - before[b + 4]) * alpha
  }
}
