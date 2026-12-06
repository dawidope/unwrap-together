/**
 * The loose ribbon as plain numbers: chains of points that keep their length
 * (Verlet), a box and a floor for them to lie on, and the frames a flat band
 * is swept with. No scene objects, so all of it can be tested.
 */

const GRAVITY = 7.5
const STEP = 1 / 120
/** Passes of the constraints in one step. */
const PASSES = 12
/** A point this near a surface is touching it. */
const TOUCH = 1e-5
/** The stretch of ribbon, in segments, that `Chain.curl` is about. */
export const CURL = 7
/** Two segments may not fold closer than this share of their length: satin does not crease. */
const FOLD = 0.8

/** The wrapped box: a square `2 * half` wide standing on the floor, `top` high, its edges rounded by `radius`. */
export type BoxShape = { half: number; top: number; radius: number }

/** What the chains lie on. `skin` is how far off the box they stay. */
export type World = {
  box: BoxShape
  skin: number
  floor: number
  /** How well the floor holds a ribbon that lies on it, 0..1 (1 if left out). It may be changed between steps. */
  rough?: number
  /**
   * Half the width of the band the chains stand for (0 if left out: a thread). A flat band does not bend
   * along its length, so one that runs along an edge of the box cannot sit astride it: it is moved on to
   * one of the two faces, clear of the edge by this much.
   */
  band?: number
}

/**
 * A length of ribbon as a chain of points. Point 0 is its loose end; the last
 * point is the anchor, where it comes out of the knot and where ribbon is
 * paid out or reeled in (`feed`).
 */
export type Chain = {
  /** Points in use. */
  n: number
  /** Points there is room for. */
  cap: number
  p: Float32Array
  prev: Float32Array
  /** Rest length of each segment; `rest[i]` joins points i and i + 1. */
  rest: Float32Array
  /** The length of a segment; only the one at the anchor differs while ribbon is fed. */
  seg: number
  /** The loose end is held (by a hand). */
  pinStart: boolean
  /** The anchor is held (by the knot). */
  pinEnd: boolean
  /** Share of its speed a point keeps from one step to the next. */
  keep: number
  /**
   * Point i rests `base + i * lift` above the floor: a ribbon lying across
   * itself then does not share a plane with itself.
   */
  base: number
  lift: number
  /**
   * How well the paper holds it where it lies on the box, 0..1. At 1 a tail
   * stays where it was draped; a ribbon that is being pulled wants 0, or the
   * paper would hold it back and it would have to stretch.
   */
  grip: number
  /** How strongly it straightens itself, 0..1: satin has some body. */
  body: number
  /**
   * The tightest curl it takes, as the least share of a stretch of `CURL`
   * segments that its two ends keep between them (0: any). A loose ribbon
   * with some curl in it falls into open curves instead of winding up.
   */
  curl: number
}

/** A chain through the given points (x, y, z, ...), with room for `cap` points. */
export function createChain(points: number[], cap = points.length / 3, seg = 0): Chain {
  const n = points.length / 3
  const p = new Float32Array(cap * 3)
  p.set(points)
  const rest = new Float32Array(cap)
  let total = 0
  for (let i = 0; i < n - 1; i++) {
    rest[i] = Math.hypot(p[i * 3 + 3] - p[i * 3], p[i * 3 + 4] - p[i * 3 + 1], p[i * 3 + 5] - p[i * 3 + 2])
    total += rest[i]
  }
  return { n, cap, p, prev: new Float32Array(p), rest, seg: seg || total / (n - 1), pinStart: false, pinEnd: false, keep: 0.985, base: 0, lift: 0, grip: 1, body: 0.1, curl: 0 }
}

/** The length of ribbon in a chain. */
export function chainLength(c: Chain): number {
  let total = 0
  for (let i = 0; i < c.n - 1; i++) total += c.rest[i]
  return total
}

/** How far the chain is drawn out between its points, as it lies now: more than its length if it has been pulled too tight. */
export function chainSpan(c: Chain): number {
  const p = c.p
  let total = 0
  for (let i = 0; i < c.n - 1; i++) {
    const dx = p[i * 3 + 3] - p[i * 3]
    const dy = p[i * 3 + 4] - p[i * 3 + 1]
    const dz = p[i * 3 + 5] - p[i * 3 + 2]
    total += Math.sqrt(dx * dx + dy * dy + dz * dz)
  }
  return total
}

/**
 * Pays `amount` of ribbon out at the anchor, or reels it in if negative. The
 * segment at the anchor takes it; it splits when it gets long and joins its
 * neighbour when it gets short, so the rest of the chain is not disturbed.
 */
export function feed(c: Chain, amount: number): void {
  const { p, prev, rest, seg } = c
  let r = rest[c.n - 2] + amount
  while (r > seg * 1.5 && c.n < c.cap) {
    const a = (c.n - 2) * 3
    const b = a + 3
    // The anchor moves up one place; the new point lies one segment from its neighbour, on the way to the anchor.
    const f = seg / r
    for (let k = 0; k < 3; k++) {
      p[b + 3 + k] = p[b + k]
      prev[b + 3 + k] = prev[b + k]
      p[b + k] = p[a + k] + (p[b + k] - p[a + k]) * f
      prev[b + k] = prev[a + k] + (prev[b + k] - prev[a + k]) * f
    }
    rest[c.n - 2] = seg
    r -= seg
    c.n++
  }
  while (r < seg * 0.5 && c.n > 3) {
    const a = (c.n - 2) * 3
    for (let k = 0; k < 3; k++) {
      p[a + k] = p[a + 3 + k]
      prev[a + k] = prev[a + 3 + k]
    }
    r += rest[c.n - 3]
    c.n--
  }
  rest[c.n - 2] = Math.min(Math.max(r, seg * 0.05), seg * 1.5)
}

/** Gives every point a velocity; `weight(i / (n - 1))` scales it along the chain, from the loose end. */
export function kick(c: Chain, vx: number, vy: number, vz: number, weight: (t: number) => number): void {
  for (let i = 0; i < c.n; i++) {
    const w = weight(i / (c.n - 1)) * STEP
    c.prev[i * 3] -= vx * w
    c.prev[i * 3 + 1] -= vy * w
    c.prev[i * 3 + 2] -= vz * w
  }
}

/** Accelerates one point by (ax, ay, az) for `dt` seconds. */
export function push(c: Chain, i: number, ax: number, ay: number, az: number, dt: number): void {
  c.prev[i * 3] -= ax * dt * STEP
  c.prev[i * 3 + 1] -= ay * dt * STEP
  c.prev[i * 3 + 2] -= az * dt * STEP
}

/** Moves a held point; the chain follows on the next step. */
export function place(c: Chain, i: number, x: number, y: number, z: number): void {
  c.p[i * 3] = c.prev[i * 3] = x
  c.p[i * 3 + 1] = c.prev[i * 3 + 1] = y
  c.p[i * 3 + 2] = c.prev[i * 3 + 2] = z
}

/**
 * Distance from a point to the box (negative inside it). `grad` gets the unit
 * direction that leads away from the box the fastest.
 */
export function boxDistance(b: BoxShape, x: number, y: number, z: number, grad: Float32Array): number {
  const qx = Math.abs(x) - (b.half - b.radius)
  const qy = y - (b.top - b.radius)
  const qz = Math.abs(z) - (b.half - b.radius)
  const ox = qx > 0 ? qx : 0
  const oy = qy > 0 ? qy : 0
  const oz = qz > 0 ? qz : 0
  const outside = Math.sqrt(ox * ox + oy * oy + oz * oz)
  grad[0] = grad[1] = grad[2] = 0
  if (outside > 0) {
    grad[0] = x < 0 ? -ox / outside : ox / outside
    grad[1] = oy / outside
    grad[2] = z < 0 ? -oz / outside : oz / outside
    return outside - b.radius
  }
  if (qy >= qx && qy >= qz) {
    grad[1] = 1
    return qy - b.radius
  }
  if (qx >= qz) {
    grad[0] = x < 0 ? -1 : 1
    return qx - b.radius
  }
  grad[2] = z < 0 ? -1 : 1
  return qz - b.radius
}

export type Sim = {
  /** Advances the chains by the frame time, in fixed steps. */
  step(dt: number): void
  /** Joins the anchors of two chains: from now on they are one ribbon. */
  weld(a: number, b: number): void
  /** A steady pull on every point, as an acceleration (the hands drawing the ribbon off the box). */
  readonly pull: Float32Array
  /** Moving air, as an acceleration that swings to and fro and runs along the ribbon as a wave: a falling ribbon flutters. */
  readonly gust: Float32Array
}

/**
 * Friction on a point that lies on a surface with unit normal (nx, ny, nz): it
 * does not bounce, it stays put if it moves less than `stick` in a step, and
 * loses the share `slide` of its speed along the surface otherwise.
 */
function rub(prev: Float32Array, p: Float32Array, k: number, nx: number, ny: number, nz: number, stick: number, slide: number): void {
  const vx = p[k] - prev[k]
  const vy = p[k + 1] - prev[k + 1]
  const vz = p[k + 2] - prev[k + 2]
  // Only what goes into the surface is stopped: a point may lift off.
  const into = Math.min(0, vx * nx + vy * ny + vz * nz)
  const across = vx * nx + vy * ny + vz * nz
  const sx = vx - across * nx
  const sy = vy - across * ny
  const sz = vz - across * nz
  if (sx * sx + sy * sy + sz * sz < stick * stick) {
    // Held: it goes back to where it lay, so the pull of the rest of the ribbon cannot creep it along.
    p[k] -= sx
    p[k + 1] -= sy
    p[k + 2] -= sz
    prev[k] += into * nx
    prev[k + 1] += into * ny
    prev[k + 2] += into * nz
    return
  }
  prev[k] += into * nx + sx * slide
  prev[k + 1] += into * ny + sy * slide
  prev[k + 2] += into * nz + sz * slide
}

/** The same curve as `smooth` in the scene: 0 below `from`, 1 above `to`. */
function ramp(from: number, to: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/**
 * Keeps a band that runs along an edge of the box off that edge. `a` and `b`
 * are how far the point is past the two faces that meet in the edge (as
 * `boxDistance` measures: 0 where the rounding starts), `inset` how far from
 * the edge the band's middle must stay. Returns which to change (0: neither,
 * 1: `a`, 2: `b`): the point goes along the face it is more on, away from the edge.
 */
function astride(a: number, b: number, inset: number, reach: number): number {
  if (inset <= 0 || a > reach || b > reach || a <= -inset || b <= -inset) return 0
  return a < b ? 1 : 2
}

/**
 * How much a point is on its way over an edge of the box, 0..1: `a` and `b` are how far it is past the two
 * faces that meet in the edge (as for `astride`). 1 where it is past both and in touch; fading out over two
 * centimetres before either face ends, and over two more beyond `reach` from the box.
 */
function over(a: number, b: number, reach: number): number {
  return ramp(-0.025, -0.005, Math.min(a, b)) * (1 - ramp(reach - 0.02, reach, Math.max(a, b)))
}

/**
 * A correction by one of the band's rules. Only the point is moved, as by every other constraint here: its
 * last place stays, so that where a rule and the ribbon's length hold each other the point's speed comes out
 * as nothing. (Moving the last place along was tried: the two then never agree, and the point trembles.)
 */
function slide(p: Float32Array, at: number, by: number): void {
  p[at] += by
}

/** The chains in their world. */
export function createSim(chains: Chain[], world: World): Sim {
  let carry = 0
  let weldA = -1
  let weldB = -1
  const pull = new Float32Array(3)
  const gust = new Float32Array(3)
  const grad = new Float32Array(3)
  let clock = 0

  const move = (c: Chain) => {
    const { n, p, prev } = c
    const first = c.pinStart ? 1 : 0
    const last = c.pinEnd ? n - 2 : n - 1
    const windy = gust[0] !== 0 || gust[1] !== 0 || gust[2] !== 0
    for (let i = first; i <= last; i++) {
      const k = i * 3
      const wave = windy ? Math.sin(clock * 4 + i * 0.22) + 0.5 * Math.sin(clock * 6.3 - i * 0.37) : 0
      for (let a = 0; a < 3; a++) {
        const now = p[k + a]
        p[k + a] = now + (now - prev[k + a]) * c.keep + (pull[a] + gust[a] * wave - (a === 1 ? GRAVITY : 0)) * STEP * STEP
        prev[k + a] = now
      }
    }
  }

  const tether = (c: Chain, from: number, dir: number, first: number, last: number) => {
    const { p, rest } = c
    const a = from * 3
    let reach = 0
    for (let i = from + dir; i >= first && i <= last; i += dir) {
      reach += rest[dir > 0 ? i - 1 : i]
      const k = i * 3
      const dx = p[k] - p[a]
      const dy = p[k + 1] - p[a + 1]
      const dz = p[k + 2] - p[a + 2]
      const far = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (far <= reach) continue
      const f = reach / far
      p[k] = p[a] + dx * f
      p[k + 1] = p[a + 1] + dy * f
      p[k + 2] = p[a + 2] + dz * f
    }
  }

  const relax = (c: Chain, pass: number) => {
    const { n, p, prev, rest } = c
    const first = c.pinStart ? 1 : 0
    const last = c.pinEnd ? n - 2 : n - 1
    const { box, skin, floor } = world
    const grip = c.grip
    const band = world.band ?? 0
    const rough = world.rough ?? 1
    {
      // Satin has some body: it resists bending a little, and does not fold back on itself at all.
      for (let i = 0; i < n - 2; i++) {
        const a = i * 3
        const b = a + 6
        const dx = p[b] - p[a]
        const dy = p[b + 1] - p[a + 1]
        const dz = p[b + 2] - p[a + 2]
        const length = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6
        const full = rest[i] + rest[i + 1]
        if (length >= full) continue
        const stiff = length < full * FOLD ? 0.5 : c.body
        const push = (stiff * (length - (length < full * FOLD ? full * FOLD : full))) / length
        const fixedA = i < first
        const fixedB = i + 2 > last
        if (fixedA && fixedB) continue
        const shareA = fixedA ? 0 : fixedB ? 1 : 0.5
        const shareB = fixedB ? 0 : fixedA ? 1 : 0.5
        p[a] += dx * push * shareA
        p[a + 1] += dy * push * shareA
        p[a + 2] += dz * push * shareA
        p[b] -= dx * push * shareB
        p[b + 1] -= dy * push * shareB
        p[b + 2] -= dz * push * shareB
      }

      if (c.curl > 0) {
        for (let i = 0; i + CURL < n; i++) {
          const a = i * 3
          const b = a + CURL * 3
          const dx = p[b] - p[a]
          const dy = p[b + 1] - p[a + 1]
          const dz = p[b + 2] - p[a + 2]
          const length = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6
          let least = 0
          for (let j = i; j < i + CURL; j++) least += rest[j]
          least *= c.curl
          if (length >= least) continue
          const fixedA = i < first
          const fixedB = i + CURL > last
          if (fixedA && fixedB) continue
          const push = (0.25 * (length - least)) / length
          const shareA = fixedA ? 0 : fixedB ? 1 : 0.5
          const shareB = fixedB ? 0 : fixedA ? 1 : 0.5
          p[a] += dx * push * shareA
          p[a + 1] += dy * push * shareA
          p[a + 2] += dz * push * shareA
          p[b] -= dx * push * shareB
          p[b + 1] -= dy * push * shareB
          p[b + 2] -= dz * push * shareB
        }
      }

      // The ribbon does not stretch. Alternate passes run from the other end, so a held end is felt along the whole chain.
      for (let j = 0; j < n - 1; j++) {
        const i = pass & 1 ? j : n - 2 - j
        const a = i * 3
        const b = a + 3
        const fixedA = i < first
        const fixedB = i + 1 > last
        if (fixedA && fixedB) continue
        const dx = p[b] - p[a]
        const dy = p[b + 1] - p[a + 1]
        const dz = p[b + 2] - p[a + 2]
        const length = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6
        const error = (length - rest[i]) / length
        const shareA = fixedA ? 0 : fixedB ? 1 : 0.5
        const shareB = fixedB ? 0 : fixedA ? 1 : 0.5
        p[a] += dx * error * shareA
        p[a + 1] += dy * error * shareA
        p[a + 2] += dz * error * shareA
        p[b] -= dx * error * shareB
        p[b + 1] -= dy * error * shareB
        p[b + 2] -= dz * error * shareB
      }

      // No point is further from a held end than the ribbon between them is long: a hanging or pulled ribbon is a rope, not rubber.
      if (c.pinEnd) tether(c, n - 1, -1, first, last)
      if (c.pinStart) tether(c, 0, 1, first, last)

      // A band is not a thread. Where it runs along an edge of the box, in touch with it, its middle keeps
      // half its width from the edge: the whole of it lies on one face.
      if (band > 0) {
        const inner = box.half - box.radius
        const reach = box.radius + skin + 0.02
        for (let i = first; i <= last; i++) {
          const k = i * 3
          const before = (i > 0 ? i - 1 : 0) * 3
          const after = (i < n - 1 ? i + 1 : n - 1) * 3
          const tx = p[after] - p[before]
          const ty = p[after + 1] - p[before + 1]
          const tz = p[after + 2] - p[before + 2]
          const tl = Math.sqrt(tx * tx + ty * ty + tz * tz)
          if (tl < 1e-9) continue
          const qx = Math.abs(p[k]) - inner
          const qy = p[k + 1] - (box.top - box.radius)
          const qz = Math.abs(p[k + 2]) - inner
          // Nor can it lie over a corner of the box, where three faces meet. Where it goes over an edge it does
          // so clear of the corners at that edge's ends: it is slid along the edge, away from the nearer one.
          // How much it is "going over" an edge fades in and out with where it is (no rule that is all at once
          // on or off: such a rule and the ribbon's length would push a point to and fro for ever). At a corner
          // itself the edge it is most on takes it.
          const overZ = over(qx, qy, reach)
          const overX = over(qz, qy, reach)
          const overY = over(qx, qz, reach)
          if (overZ > 0 && overZ >= overX && overZ >= overY) {
            const past = Math.abs(p[k + 2]) - (inner - band)
            if (past > 0) slide(p, k + 2, (p[k + 2] < 0 ? 1 : -1) * past * 0.5 * overZ)
          } else if (overX > 0 && overX >= overY) {
            const past = Math.abs(p[k]) - (inner - band)
            if (past > 0) slide(p, k, (p[k] < 0 ? 1 : -1) * past * 0.5 * overX)
          } else if (overY > 0) {
            const past = p[k + 1] - (box.top - box.radius - band)
            if (past > 0) slide(p, k + 1, -past * 0.5 * overY)
          }
          // And along an edge: the upright edges (below the top), then the edges of the top, along z and along x.
          if (qy <= 0) {
            const inset = band * ramp(0.8, 0.95, Math.abs(ty) / tl)
            const which = astride(qx, qz, inset, reach)
            const fade = 1 - ramp(reach - 0.02, reach, Math.max(qx, qz))
            if (which === 1) slide(p, k, ((p[k] < 0 ? -1 : 1) * (inner - inset) - p[k]) * 0.5 * fade)
            else if (which === 2) slide(p, k + 2, ((p[k + 2] < 0 ? -1 : 1) * (inner - inset) - p[k + 2]) * 0.5 * fade)
          }
          for (let side = 0; side < 2; side++) {
            const o = side === 0 ? k : k + 2
            const q = side === 0 ? qx : qz
            const along = Math.abs(side === 0 ? tz : tx) / tl
            const inset = band * ramp(0.8, 0.95, along)
            const which = astride(q, qy, inset, reach)
            const fade = 1 - ramp(reach - 0.02, reach, Math.max(q, qy))
            if (which === 1) slide(p, o, ((p[o] < 0 ? -1 : 1) * (inner - inset) - p[o]) * 0.5 * fade)
            else if (which === 2) slide(p, k + 1, (box.top - box.radius - inset - p[k + 1]) * 0.5 * fade)
          }
        }
      }

      // Nor may the ribbon between two points cut through the box where both are outside it (across an edge):
      // each segment is tried at three places along it, and its ends are moved until those are outside too.
      for (let i = 0; i < n - 1; i++) {
        const a = i * 3
        const b = a + 3
        const fixedA = i < first
        const fixedB = i + 1 > last
        if (fixedA && fixedB) continue
        for (let part = 1; part <= 3; part++) {
          const f = part / 4
          if (band > 0) {
            // Where the ribbon goes over an edge between two of its points, it does so clear of the corners at
            // the edge's ends, as its points do (above): both ends of the segment are slid along the edge.
            const inner = box.half - box.radius
            const reach = box.radius + skin + 0.02
            const mx = p[a] + (p[b] - p[a]) * f
            const my = p[a + 1] + (p[b + 1] - p[a + 1]) * f
            const mz = p[a + 2] + (p[b + 2] - p[a + 2]) * f
            const qx = Math.abs(mx) - inner
            const qy = my - (box.top - box.radius)
            const qz = Math.abs(mz) - inner
            let o = -1
            let move = 0
            const overZ = over(qx, qy, reach)
            const overX = over(qz, qy, reach)
            const overY = over(qx, qz, reach)
            if (overZ > 0 && overZ >= overX && overZ >= overY) {
              const past = Math.abs(mz) - (inner - band)
              if (past > 0) {
                o = 2
                move = (mz < 0 ? 1 : -1) * past * overZ
              }
            } else if (overX > 0 && overX >= overY) {
              const past = Math.abs(mx) - (inner - band)
              if (past > 0) {
                o = 0
                move = (mx < 0 ? 1 : -1) * past * overX
              }
            } else if (overY > 0) {
              const past = my - (box.top - box.radius - band)
              if (past > 0) {
                o = 1
                move = -past * overY
              }
            }
            if (o >= 0) {
              if (!fixedA) slide(p, a + o, move * 0.5)
              if (!fixedB) slide(p, b + o, move * 0.5)
            }
          }
          const d = boxDistance(box, p[a] + (p[b] - p[a]) * f, p[a + 1] + (p[b + 1] - p[a + 1]) * f, p[a + 2] + (p[b + 2] - p[a + 2]) * f, grad) - skin
          if (d >= 1e-4) continue
          // It rests on the box here, between its points (over an edge): the box holds it here as it holds a point.
          if (pass === PASSES - 1) {
            const gx = grad[0]
            const gy = grad[1]
            const gz = grad[2]
            if (!fixedA) rub(prev, p, a, gx, gy, gz, 0.0012 * grip, 0.12 * grip)
            if (!fixedB) rub(prev, p, b, gx, gy, gz, 0.0012 * grip, 0.12 * grip)
            boxDistance(box, p[a] + (p[b] - p[a]) * f, p[a + 1] + (p[b + 1] - p[a + 1]) * f, p[a + 2] + (p[b + 2] - p[a + 2]) * f, grad)
          }
          // (A segment that lies on a face is not in it: only a real cut is undone, or its points would be
          // lifted off the face a hair at a time.)
          if (d >= -1e-4) continue
          // The least the two ends can move for that place to come out by `d`.
          const wa = fixedA ? 0 : 1 - f
          const wb = fixedB ? 0 : f
          const share = -d / (wa * (1 - f) + wb * f)
          p[a] += grad[0] * share * wa
          p[a + 1] += grad[1] * share * wa
          p[a + 2] += grad[2] * share * wa
          p[b] += grad[0] * share * wb
          p[b + 1] += grad[1] * share * wb
          p[b + 2] += grad[2] * share * wb
        }
      }

      // Last of all the points themselves, and what the surfaces hold of them: nothing moves a point after that.
      for (let i = first; i <= last; i++) {
        const k = i * 3
        const d = boxDistance(box, p[k], p[k + 1], p[k + 2], grad) - skin
        // (A point an earlier pass has already put on a surface lies on it, not in it: it is still in touch.)
        if (d < TOUCH) {
          if (d < 0) {
            p[k] -= grad[0] * d
            p[k + 1] -= grad[1] * d
            p[k + 2] -= grad[2] * d
          }
          if (pass === PASSES - 1) rub(prev, p, k, grad[0], grad[1], grad[2], 0.0012 * grip, 0.12 * grip)
        }
        const ground = floor + c.base + i * c.lift
        if (p[k + 1] < ground + TOUCH) {
          if (p[k + 1] < ground) p[k + 1] = ground
          if (pass === PASSES - 1) rub(prev, p, k, 0, 1, 0, 0.0005 * rough, 0.1 * rough)
        }
      }

    }
  }

  const join = () => {
    const a = chains[weldA]
    const b = chains[weldB]
    const ka = (a.n - 1) * 3
    const kb = (b.n - 1) * 3
    for (let k = 0; k < 3; k++) {
      const mid = (a.p[ka + k] + b.p[kb + k]) / 2
      a.p[ka + k] = b.p[kb + k] = mid
    }
  }

  return {
    pull,
    gust,
    step(dt) {
      carry = Math.min(carry + dt, STEP * 5)
      while (carry >= STEP) {
        carry -= STEP
        clock += STEP
        for (let c = 0; c < chains.length; c++) move(chains[c])
        for (let pass = 0; pass < PASSES; pass++) {
          if (weldA >= 0) join()
          for (let c = 0; c < chains.length; c++) relax(chains[c], pass)
        }
        if (weldA >= 0) join()
      }
    },
    weld(a, b) {
      weldA = a
      weldB = b
      const ka = (chains[a].n - 1) * 3
      const kb = (chains[b].n - 1) * 3
      // One speed for the joint as well.
      for (let k = 0; k < 3; k++) {
        const speed = (chains[a].p[ka + k] - chains[a].prev[ka + k] + chains[b].p[kb + k] - chains[b].prev[kb + k]) / 2
        const mid = (chains[a].p[ka + k] + chains[b].p[kb + k]) / 2
        chains[a].p[ka + k] = chains[b].p[kb + k] = mid
        chains[a].prev[ka + k] = chains[b].prev[kb + k] = mid - speed
      }
    },
  }
}

/**
 * A smooth curve through the first `n` points of `p` (Catmull-Rom), `sub`
 * rows to a segment, written to `out` in the order of the points. Returns
 * the number of rows. `after` is the point the curve runs on to past the
 * last one (the other half of a welded ribbon), if there is one.
 */
export function splineRows(p: Float32Array, n: number, sub: number, out: Float32Array, after?: Float32Array, afterAt = 0): number {
  let row = 0
  for (let i = 0; i < n - 1; i++) {
    const b = i * 3
    const c = b + 3
    for (let k = 0; k < 3; k++) {
      const p1 = p[b + k]
      const p2 = p[c + k]
      // Past either end the curve carries straight on.
      const p0 = i > 0 ? p[b - 3 + k] : 2 * p1 - p2
      const p3 = i < n - 2 ? p[c + 3 + k] : after ? after[afterAt + k] : 2 * p2 - p1
      const m1 = (p2 - p0) / 2
      const m2 = (p3 - p1) / 2
      for (let s = 0; s < sub; s++) {
        const u = s / sub
        const u2 = u * u
        const u3 = u2 * u
        out[(row + s) * 3 + k] = (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2 + (u3 - u2) * m2
      }
    }
    row += sub
  }
  const e = (n - 1) * 3
  out[row * 3] = p[e]
  out[row * 3 + 1] = p[e + 1]
  out[row * 3 + 2] = p[e + 2]
  return row + 1
}

/**
 * Carries a normal along a curve without twisting it (a rotation-minimising
 * frame, by double reflection). Unlike the Frenet frame it needs no
 * curvature, so it neither flips where the curve turns the other way nor is
 * lost on a straight run. `(nx, ny, nz)` is the normal at the start; with
 * `fromEnd` the start is the last point. Writes one unit normal per point,
 * square to the curve there.
 */
export function transportFrames(
  p: Float32Array,
  count: number,
  nx: number,
  ny: number,
  nz: number,
  out: Float32Array,
  fromEnd = false,
): void {
  let tx = 0
  let ty = 0
  let tz = 0
  let at = fromEnd ? count - 1 : 0
  const dir = fromEnd ? -1 : 1
  let px = 0
  let py = 0
  let pz = 0
  for (let k = 0; k < count; k++, at += dir) {
    const o = at * 3
    const hadTangent = px !== 0 || py !== 0 || pz !== 0
    // The tangent at a point: the chord between its neighbours.
    const a = (at > 0 ? at - 1 : 0) * 3
    const b = (at < count - 1 ? at + 1 : count - 1) * 3
    const cx = p[b] - p[a]
    const cy = p[b + 1] - p[a + 1]
    const cz = p[b + 2] - p[a + 2]
    const cl = Math.sqrt(cx * cx + cy * cy + cz * cz)
    const ok = cl > 1e-9
    if (ok) {
      tx = cx / cl
      ty = cy / cl
      tz = cz / cl
    }
    if (k > 0 && ok && hadTangent) {
      const from = o - dir * 3
      // Reflect the frame in the plane half way along the chord...
      const vx = p[o] - p[from]
      const vy = p[o + 1] - p[from + 1]
      const vz = p[o + 2] - p[from + 2]
      const c1 = vx * vx + vy * vy + vz * vz
      if (c1 > 1e-18) {
        const dn = (2 * (vx * nx + vy * ny + vz * nz)) / c1
        nx -= dn * vx
        ny -= dn * vy
        nz -= dn * vz
        const dt = (2 * (vx * px + vy * py + vz * pz)) / c1
        // ...and again in the plane that takes the reflected tangent to the new one.
        const wx = tx - (px - dt * vx)
        const wy = ty - (py - dt * vy)
        const wz = tz - (pz - dt * vz)
        const c2 = wx * wx + wy * wy + wz * wz
        if (c2 > 1e-18) {
          const d2 = (2 * (wx * nx + wy * ny + wz * nz)) / c2
          nx -= d2 * wx
          ny -= d2 * wy
          nz -= d2 * wz
        }
      }
    }
    if (ok) {
      // Keep it square and of unit length against the drift of many small steps.
      const along = nx * tx + ny * ty + nz * tz
      nx -= along * tx
      ny -= along * ty
      nz -= along * tz
      px = tx
      py = ty
      pz = tz
    }
    let l = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (l < 1e-6 && ok) {
      // The normal lay along the curve (or there was none): squared to it, it is no direction at all.
      // Start again from the axis the curve runs along the least.
      const ax = Math.abs(tx)
      const ay = Math.abs(ty)
      const az = Math.abs(tz)
      nx = ax <= ay && ax <= az ? 1 : 0
      ny = nx === 0 && ay <= az ? 1 : 0
      nz = nx === 0 && ny === 0 ? 1 : 0
      const along = nx * tx + ny * ty + nz * tz
      nx -= along * tx
      ny -= along * ty
      nz -= along * tz
      l = Math.sqrt(nx * nx + ny * ny + nz * nz)
    }
    if (l > 1e-9) {
      nx /= l
      ny /= l
      nz /= l
    }
    out[o] = nx
    out[o + 1] = ny
    out[o + 2] = nz
  }
}
