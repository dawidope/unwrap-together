import { HULL } from './layout'

/** How far off the paper the ribbon lies. */
export const SKIN = 0.006
const GRAVITY = 7.5
const STEP = 1 / 120
const HALF = HULL.w / 2 + SKIN
const TOP = HULL.h + SKIN
const FLOOR = 0.005
/** How strongly the ribbon straightens itself, 0..1. */
const BODY = 0.08

/**
 * A length of ribbon as a chain of points (Verlet), in the box's own space.
 * It hangs from pinned ends, lies on the box and on the floor, and keeps its
 * length. `side` is the direction of the ribbon's width; it does not twist.
 */
export type Chain = {
  n: number
  p: Float32Array
  prev: Float32Array
  /** Rest length of each segment. */
  rest: Float32Array
  side: Float32Array
  pinStart: boolean
  pinEnd: boolean
  /** Scales every rest length: a held ribbon gives a little. */
  stretch: number
  /** Not simulated until woken (the bands tied round the box). */
  asleep: boolean
}

/** A chain through the given points (x, y, z, ...), with its width along `side`. */
export function createChain(points: number[], side: [number, number, number]): Chain {
  const n = points.length / 3
  const p = new Float32Array(points)
  const rest = new Float32Array(n - 1)
  for (let i = 0; i < n - 1; i++) {
    rest[i] = Math.hypot(p[i * 3 + 3] - p[i * 3], p[i * 3 + 4] - p[i * 3 + 1], p[i * 3 + 5] - p[i * 3 + 2])
  }
  const sides = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) sides.set(side, i * 3)
  return { n, p, prev: new Float32Array(p), rest, side: sides, pinStart: true, pinEnd: false, stretch: 1, asleep: false }
}

/** Gives every point a velocity; `weight(i / (n - 1))` scales it along the chain. */
export function fling(c: Chain, vx: number, vy: number, vz: number, weight: (t: number) => number): void {
  for (let i = 0; i < c.n; i++) {
    const w = weight(i / (c.n - 1)) * STEP
    c.prev[i * 3] = c.p[i * 3] - vx * w
    c.prev[i * 3 + 1] = c.p[i * 3 + 1] - vy * w
    c.prev[i * 3 + 2] = c.p[i * 3 + 2] - vz * w
  }
}

/** Moves a pinned point; the chain follows on the next step. */
export function place(c: Chain, i: number, x: number, y: number, z: number): void {
  c.p[i * 3] = c.prev[i * 3] = x
  c.p[i * 3 + 1] = c.prev[i * 3 + 1] = y
  c.p[i * 3 + 2] = c.prev[i * 3 + 2] = z
}

/** Advances the chains in fixed steps; returns the function that takes the frame time. */
export function createSim(chains: Chain[]): (dt: number) => void {
  let carry = 0
  return (dt) => {
    carry = Math.min(carry + dt, STEP * 5)
    while (carry >= STEP) {
      carry -= STEP
      for (let c = 0; c < chains.length; c++) if (!chains[c].asleep) step(chains[c])
    }
  }
}

function step(c: Chain): void {
  const { n, p, prev, rest } = c
  const first = c.pinStart ? 1 : 0
  const last = c.pinEnd ? n - 2 : n - 1

  for (let i = first; i <= last; i++) {
    const k = i * 3
    for (let a = 0; a < 3; a++) {
      const now = p[k + a]
      p[k + a] = now + (now - prev[k + a]) * 0.985 - (a === 1 ? GRAVITY * STEP * STEP : 0)
      prev[k + a] = now
    }
  }

  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < n - 1; i++) {
      const a = i * 3
      const b = a + 3
      const dx = p[b] - p[a]
      const dy = p[b + 1] - p[a + 1]
      const dz = p[b + 2] - p[a + 2]
      const length = Math.hypot(dx, dy, dz) || 1e-6
      const fixedA = i < first
      const fixedB = i + 1 > last
      if (fixedA && fixedB) continue
      const error = (length - rest[i] * c.stretch) / length
      const shareA = fixedA ? 0 : fixedB ? 1 : 0.5
      const shareB = fixedB ? 0 : fixedA ? 1 : 0.5
      p[a] += dx * error * shareA
      p[a + 1] += dy * error * shareA
      p[a + 2] += dz * error * shareA
      p[b] -= dx * error * shareB
      p[b + 1] -= dy * error * shareB
      p[b + 2] -= dz * error * shareB
    }

    // Satin has some body: it resists folding back on itself.
    for (let i = 0; i < n - 2; i++) {
      const a = i * 3
      const b = a + 6
      const dx = p[b] - p[a]
      const dy = p[b + 1] - p[a + 1]
      const dz = p[b + 2] - p[a + 2]
      const length = Math.hypot(dx, dy, dz) || 1e-6
      const full = (rest[i] + rest[i + 1]) * c.stretch
      if (length >= full) continue
      const push = (BODY * (length - full)) / length
      const shareA = i < first ? 0 : i + 2 > last ? 1 : 0.5
      const shareB = i + 2 > last ? 0 : i < first ? 1 : 0.5
      p[a] += dx * push * shareA
      p[a + 1] += dy * push * shareA
      p[a + 2] += dz * push * shareA
      p[b] -= dx * push * shareB
      p[b + 1] -= dy * push * shareB
      p[b + 2] -= dz * push * shareB
    }

    for (let i = first; i <= last; i++) {
      const k = i * 3
      const x = p[k]
      const y = p[k + 1]
      const z = p[k + 2]
      // Out of the box, by the shortest way.
      if (y < TOP && Math.abs(x) < HALF && Math.abs(z) < HALF) {
        const up = TOP - y
        const outX = HALF - Math.abs(x)
        const outZ = HALF - Math.abs(z)
        if (up <= outX && up <= outZ) p[k + 1] = TOP
        else if (outX <= outZ) p[k] = x < 0 ? -HALF : HALF
        else p[k + 2] = z < 0 ? -HALF : HALF
        // Paper is not slippery.
        prev[k] += (p[k] - prev[k]) * 0.08
        prev[k + 2] += (p[k + 2] - prev[k + 2]) * 0.08
      }
      if (p[k + 1] < FLOOR) {
        p[k + 1] = FLOOR
        prev[k] += (p[k] - prev[k]) * 0.35
        prev[k + 2] += (p[k + 2] - prev[k + 2]) * 0.35
      }
    }
  }
}
