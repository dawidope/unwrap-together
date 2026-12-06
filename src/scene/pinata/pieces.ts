import { Matrix4, Quaternion, Vector3 } from 'three'
import { mulberry32 } from '../../../shared/rng'
import { BASE_D, CONE_DIRS, CONE_R, POINTS, TIP_D } from './star'

/**
 * The cones of the star as rigid bodies. While the star is whole they are
 * part of it; a cone that has come off (one near the end, all of them at the
 * burst) flies, tumbles, lands and lies down here, carrying its fringe and
 * its tassel with it. The star's own meshes draw it: every part of the star
 * is placed by one matrix (`uPiece`), and this writes the matrices of the
 * parts that are loose.
 *
 * Like the burst, it only ever advances in fixed steps, so the same start
 * gives the same flight on every device.
 */

/** The simulation's step; the same as the burst's. */
const STEP = 1 / 120
/** A cone is held, and turns, about the point this far from the centre of the star along its axis. */
export const GRIP = 0.42
/** Half the opening angle of a cone. */
const HALF = Math.atan2(CONE_R, TIP_D - BASE_D)
/** The body the floor sees: a ball of this radius about the grip. */
const RADIUS = 0.1
/** Height of the grip above the floor when the cone lies on its side, tip down. */
const LIE = (TIP_D - GRIP) * Math.sin(HALF) + 0.03
const GRAVITY = 9.8 * 0.85
const KEEP = Math.exp(-0.55 * STEP)
const SLIDE = Math.exp(-6 * STEP)
/** Seconds a cone takes to roll onto its side once it stays down. */
const LIE_DOWN = 0.3
/** How quickly a tassel comes round to where the air puts it. */
const TRAIL = 1 - Math.exp(-11 * STEP)

/** Floats kept per piece for drawing between steps: position, rotation, the way its tassel hangs. */
const KEPT = 10

export type V3 = [number, number, number]

/** How one cone leaves: velocity in world units a second, the axis it tumbles about, and how fast, in radians a second. */
export interface ChunkLaunch {
  vel: V3
  axis: V3
  rate: number
}

/**
 * How the seven cones fly when the star bursts: each one out along its own
 * axis, a little up and to or from the camera, tumbling end over end. A pure
 * function of the seed.
 */
export function burstChunks(seed: number): ChunkLaunch[] {
  const rnd = mulberry32((seed ^ 0x3c6ef372) >>> 0)
  return CONE_DIRS.map((dir) => {
    const speed = 1.9 + 1.7 * rnd()
    const depth = (rnd() * 2 - 1) * 1.1 + 0.35
    const up = 1.2 + 0.9 * rnd()
    // End over end: about an axis across the cone, leaning any way.
    const lean = rnd() * Math.PI * 2
    const ax = -dir.y * Math.cos(lean)
    const ay = dir.x * Math.cos(lean)
    const az = Math.sin(lean)
    const rate = (3.2 + 4.8 * rnd()) * (rnd() < 0.5 ? -1 : 1)
    // The gift lands under the star and to its left (see `clearOf`). The cones on the right, and the
    // one that points straight down, go out to the right; the ones on the left fly back, behind it.
    const right = dir.x > -1e-6
    const across = right ? Math.max(dir.x * speed * 0.8, CLEAR_SPEED - 0.5 * Math.max(0, dir.y)) : dir.x * speed * 0.8
    return {
      vel: [across, dir.y * speed + up, right ? depth : -(1.3 + 0.45 * Math.abs(depth))],
      axis: [ax, ay, az],
      rate,
    }
  })
}

/**
 * The floor under the star is the gift's: the print stands there, and its
 * note stands to its left or lies in front of it. Nothing as large as a cone
 * may come to rest between them and the camera. A cone is clear of the gift
 * to the right of it (x from `CLEAR_X`) or behind it (z up to `CLEAR_Z`).
 */
export const CLEAR_X = 0.9
export const CLEAR_Z = -0.55
export const clearOf = (x: number, z: number): boolean => x >= CLEAR_X || z <= CLEAR_Z
/** Below this height a cone that is not clear is eased out, at this many units a second squared. */
const CLEAR_BELOW = 1.1
const CLEAR_PUSH = 7
/** The least sideways speed a cone on the right leaves with. */
const CLEAR_SPEED = 1.5

export interface PieceRig {
  floor: number
  /** 1 for a cone that has left the star. */
  loose: Uint8Array
  asleep: Uint8Array
  /** Cones still moving. */
  awake: number
  /** Simulated seconds. */
  time: number
  pos: Float32Array
  vel: Float32Array
  quat: Float32Array
  axis: Float32Array
  rate: Float32Array
  /** 0 in the air, 1 lying on its side. */
  rest: Float32Array
  /** The rotation it had when it stayed down, and the one it rolls to. */
  from: Float32Array
  lie: Float32Array
  hang: Float32Array
  /** The state one step ago. */
  before: Float32Array
}

export function createPieceRig(floor = 0): PieceRig {
  const rig: PieceRig = {
    floor,
    loose: new Uint8Array(POINTS),
    asleep: new Uint8Array(POINTS),
    awake: 0,
    time: 0,
    pos: new Float32Array(POINTS * 3),
    vel: new Float32Array(POINTS * 3),
    quat: new Float32Array(POINTS * 4),
    axis: new Float32Array(POINTS * 3),
    rate: new Float32Array(POINTS),
    rest: new Float32Array(POINTS),
    from: new Float32Array(POINTS * 4),
    lie: new Float32Array(POINTS * 4),
    hang: new Float32Array(POINTS * 3),
    before: new Float32Array(POINTS * KEPT),
  }
  for (let i = 0; i < POINTS; i++) rig.quat[i * 4 + 3] = 1
  return rig
}

const m = new Matrix4()
const p = new Vector3()
const s = new Vector3()
const v = new Vector3()
const w = new Vector3()
const q = new Quaternion()
const q2 = new Quaternion()
const DOWN: V3 = [0, -1, 0]

function remember(rig: PieceRig, i: number): void {
  const b = i * KEPT
  rig.before[b] = rig.pos[i * 3]
  rig.before[b + 1] = rig.pos[i * 3 + 1]
  rig.before[b + 2] = rig.pos[i * 3 + 2]
  for (let k = 0; k < 4; k++) rig.before[b + 3 + k] = rig.quat[i * 4 + k]
  for (let k = 0; k < 3; k++) rig.before[b + 7 + k] = rig.hang[i * 3 + k]
}

/**
 * Cone `i` comes off. `star` is the star's world matrix at that moment (16
 * numbers, column by column); `hang` is the way its tassel hangs just then.
 */
export function launchPiece(
  rig: PieceRig,
  i: number,
  star: ArrayLike<number>,
  launch: ChunkLaunch,
  hang: ArrayLike<number> = DOWN,
): void {
  const dir = CONE_DIRS[i]
  m.fromArray(star)
  p.set(dir.x * GRIP, dir.y * GRIP, 0).applyMatrix4(m)
  // The star may be squashed; a loose cone is not.
  m.decompose(v, q, s)
  rig.pos.set([p.x, p.y, p.z], i * 3)
  rig.vel.set(launch.vel, i * 3)
  rig.quat.set([q.x, q.y, q.z, q.w], i * 4)
  const length = Math.hypot(launch.axis[0], launch.axis[1], launch.axis[2]) || 1
  rig.axis.set([launch.axis[0] / length, launch.axis[1] / length, launch.axis[2] / length], i * 3)
  rig.rate[i] = launch.rate
  rig.rest[i] = 0
  rig.hang.set([hang[0], hang[1], hang[2]], i * 3)
  if (!rig.loose[i] || rig.asleep[i]) rig.awake++
  rig.loose[i] = 1
  rig.asleep[i] = 0
  remember(rig, i)
}

/** Cone `i` is simply there, lying on the floor at (x, z), pointing along `heading` (radians about the vertical). */
export function layPiece(rig: PieceRig, i: number, x: number, z: number, heading: number): void {
  const dir = CONE_DIRS[i]
  // The cone's axis goes to: along the heading, tip a little down.
  v.set(Math.cos(heading) * Math.cos(HALF), -Math.sin(HALF), Math.sin(heading) * Math.cos(HALF))
  q.setFromUnitVectors(p.set(dir.x, dir.y, 0), v)
  rig.pos.set([x, rig.floor + LIE, z], i * 3)
  rig.vel.set([0, 0, 0], i * 3)
  rig.quat.set([q.x, q.y, q.z, q.w], i * 4)
  rig.rate[i] = 0
  rig.rest[i] = 1
  rig.hang.set([v.x, 0.1, v.z], i * 3)
  if (rig.loose[i] && !rig.asleep[i]) rig.awake--
  rig.loose[i] = 1
  rig.asleep[i] = 1
  remember(rig, i)
}

const smooth = (t: number) => t * t * (3 - 2 * t)

/** One fixed step for every cone that is loose and still moving. */
export function stepPieces(rig: PieceRig): void {
  const h = STEP
  const { pos, vel, quat, axis, rate, rest, from, lie, hang } = rig
  rig.time += h

  for (let i = 0; i < POINTS; i++) {
    if (!rig.loose[i] || rig.asleep[i]) continue
    remember(rig, i)
    const o = i * 3
    const dir = CONE_DIRS[i]
    let vx = vel[o] * KEEP
    let vy = (vel[o + 1] - GRAVITY * h) * KEEP
    let vz = vel[o + 2] * KEEP
    // Out of the gift's way (see `clearOf`): to the right if that is near, else back. Harder the nearer the floor.
    const low = 1 - (pos[o + 1] - rig.floor) / CLEAR_BELOW
    if (low > 0 && rest[i] < 1 && !clearOf(pos[o], pos[o + 2])) {
      const push = CLEAR_PUSH * Math.min(1, low * 2) * h
      if (pos[o] > 0.3) vx += push * Math.min(1, (CLEAR_X - pos[o]) * 4 + 0.25)
      else vz -= push * Math.min(1, (pos[o + 2] - CLEAR_Z) * 4 + 0.25)
    }
    pos[o] += vx * h
    pos[o + 1] += vy * h
    pos[o + 2] += vz * h

    q.fromArray(quat, i * 4)
    if (rest[i] === 0 && rate[i] !== 0) {
      q.premultiply(q2.setFromAxisAngle(v.fromArray(axis, o), rate[i] * h)).normalize()
    }

    if (rest[i] > 0 || pos[o + 1] <= rig.floor + RADIUS) {
      if (rest[i] === 0 && vy < -0.7) {
        // It lands on a corner and goes on, slower, tumbling another way.
        pos[o + 1] = rig.floor + RADIUS
        vy = -vy * 0.3
        vx *= 0.62
        vz *= 0.62
        rate[i] *= -0.55
      } else {
        vy = 0
        vx *= SLIDE
        vz *= SLIDE
        if (rest[i] === 0) {
          // It stays down: from here it rolls onto its side, tip to the floor.
          q.toArray(from, i * 4)
          v.set(dir.x, dir.y, 0).applyQuaternion(q)
          const flat = Math.hypot(v.x, v.z)
          if (flat > 1e-3) w.set((v.x / flat) * Math.cos(HALF), -Math.sin(HALF), (v.z / flat) * Math.cos(HALF))
          else w.set(Math.cos(HALF), -Math.sin(HALF), 0)
          q2.setFromUnitVectors(v, w).multiply(q).normalize().toArray(lie, i * 4)
          rate[i] = 0
        }
        rest[i] = Math.min(1, rest[i] + h / LIE_DOWN)
        const k = smooth(rest[i])
        q.fromArray(from, i * 4).slerp(q2.fromArray(lie, i * 4), k)
        pos[o + 1] = rig.floor + RADIUS + (LIE - RADIUS) * k
      }
    }

    vel[o] = vx
    vel[o + 1] = vy
    vel[o + 2] = vz
    q.toArray(quat, i * 4)

    // The tassel: it trails behind the tip, and lies along the floor once the cone does.
    v.set(dir.x, dir.y, 0).applyQuaternion(q)
    const reach = TIP_D - GRIP
    const wx = axis[o] * rate[i]
    const wy = axis[o + 1] * rate[i]
    const wz = axis[o + 2] * rate[i]
    // Velocity of the tip: v + w x r.
    const tx = vx + (wy * v.z - wz * v.y) * reach
    const ty = vy + (wz * v.x - wx * v.z) * reach
    const tz = vz + (wx * v.y - wy * v.x) * reach
    let gx = -0.3 * tx
    let gy = -1 - 0.3 * ty
    let gz = -0.3 * tz
    const down = smooth(rest[i])
    gx += (v.x * 1.2 - gx) * down
    gy += (0.1 - gy) * down
    gz += (v.z * 1.2 - gz) * down
    const gl = Math.hypot(gx, gy, gz) || 1
    let hx = hang[o] + (gx / gl - hang[o]) * TRAIL
    let hy = hang[o + 1] + (gy / gl - hang[o + 1]) * TRAIL
    let hz = hang[o + 2] + (gz / gl - hang[o + 2]) * TRAIL
    const hl = Math.hypot(hx, hy, hz) || 1
    hang[o] = hx /= hl
    hang[o + 1] = hy /= hl
    hang[o + 2] = hz /= hl

    // Asleep once it lies still and its tassel has come to rest beside it.
    if (rest[i] === 1 && vx * vx + vz * vz < 4e-4 && (hx * gx + hy * gy + hz * gz) / gl > 0.9995) {
      vel[o] = 0
      vel[o + 2] = 0
      rig.asleep[i] = 1
      rig.awake--
    }
  }
}

/**
 * Writes the matrix of every loose cone (`alpha` of the way from the last
 * step to this one) to `out[i]`, and the way its tassel hangs to `hang[i]`.
 * Cones still on the star are left alone.
 */
export function writePieces(rig: PieceRig, alpha: number, out: Matrix4[], hang: Vector3[]): void {
  const { pos, quat, before } = rig
  for (let i = 0; i < POINTS; i++) {
    if (!rig.loose[i]) continue
    const o = i * 3
    const b = i * KEPT
    const a = rig.asleep[i] ? 1 : alpha
    const dir = CONE_DIRS[i]
    q.fromArray(before, b + 3).slerp(q2.fromArray(quat, i * 4), a)
    p.set(
      before[b] + (pos[o] - before[b]) * a,
      before[b + 1] + (pos[o + 1] - before[b + 1]) * a,
      before[b + 2] + (pos[o + 2] - before[b + 2]) * a,
    )
    // The grip goes to p: M = T(p) R(q) T(-grip).
    v.set(dir.x * GRIP, dir.y * GRIP, 0).applyQuaternion(q)
    out[i].makeRotationFromQuaternion(q).setPosition(p.x - v.x, p.y - v.y, p.z - v.z)
    hang[i]
      .set(
        before[b + 7] + (rig.hang[o] - before[b + 7]) * a,
        before[b + 8] + (rig.hang[o + 1] - before[b + 8]) * a,
        before[b + 9] + (rig.hang[o + 2] - before[b + 9]) * a,
      )
      .normalize()
  }
}
