import { describe, expect, it } from 'vitest'
import { CURL, boxDistance, chainLength, createChain, createSim, feed, kick, place, splineRows, transportFrames, type BoxShape } from './ribbonSim'

const SHAPE: BoxShape = { half: 0.6, top: 1, radius: 0.02 }
const WORLD = { box: SHAPE, skin: 0.01, floor: 0 }
const SEG = 0.05

/** A straight chain of `n` points from `from`, one segment apart along `dir`. Its last point is the anchor. */
function line(n: number, from: [number, number, number], dir: [number, number, number], cap = n) {
  const points: number[] = []
  for (let i = 0; i < n; i++) points.push(from[0] + dir[0] * SEG * i, from[1] + dir[1] * SEG * i, from[2] + dir[2] * SEG * i)
  return createChain(points, cap, SEG)
}

function run(step: (dt: number) => void, seconds: number) {
  for (let i = 0; i < seconds * 60; i++) step(1 / 60)
}

function segments(c: { n: number; p: Float32Array }) {
  const out: number[] = []
  for (let i = 0; i < c.n - 1; i++) out.push(Math.hypot(c.p[i * 3 + 3] - c.p[i * 3], c.p[i * 3 + 4] - c.p[i * 3 + 1], c.p[i * 3 + 5] - c.p[i * 3 + 2]))
  return out
}

describe('chain', () => {
  it('chain keeps segment lengths', () => {
    // Hung by its anchor well clear of the box, and thrown sideways.
    const c = line(22, [3, 2.2, 0], [0, 0.6, 0.8])
    c.pinEnd = true
    const sim = createSim([c], WORLD)
    kick(c, 3, 1, -2, () => 1)
    // In full swing it gives a few per cent at most; hanging still, nothing to speak of.
    let worst = 0
    for (let i = 0; i < 120; i++) {
      sim.step(1 / 60)
      // (The throw itself is a jolt no ribbon gets; it is taken up in the first moments.)
      if (i >= 12) for (const length of segments(c)) worst = Math.max(worst, Math.abs(length - SEG) / SEG)
    }
    expect(worst).toBeLessThan(0.03)
    run(sim.step, 4)
    for (const length of segments(c)) expect(Math.abs(length - SEG) / SEG).toBeLessThan(0.01)

    // Held at both ends and pulled about: it still does not stretch.
    c.pinStart = true
    for (let i = 0; i < 90; i++) {
      const a = i / 12
      place(c, 0, 3 + 0.5 * Math.cos(a), 2.4 + 0.3 * Math.sin(a), 0.6)
      sim.step(1 / 60)
    }
    for (const length of segments(c)) expect(Math.abs(length - SEG) / SEG).toBeLessThan(0.03)
  })

  it('chain rests on the floor', () => {
    const c = line(24, [2, 0.9, -0.5], [0.3, 0.2, 0.93])
    const sim = createSim([c], WORLD)
    kick(c, 1.5, 2, 0.5, (t) => 1 - t)
    run(sim.step, 6)
    let moved = 0
    for (let i = 0; i < c.n; i++) {
      const y = c.p[i * 3 + 1]
      expect(y).toBeGreaterThanOrEqual(WORLD.floor - 1e-6)
      // Flat on the floor: no arches left standing.
      expect(y).toBeLessThan(WORLD.floor + 0.03)
      moved = Math.max(moved, Math.hypot(c.p[i * 3] - c.prev[i * 3], c.p[i * 3 + 1] - c.prev[i * 3 + 1], c.p[i * 3 + 2] - c.prev[i * 3 + 2]))
    }
    // At rest: no point moves more than a hundredth of a millimetre in a step (about a millimetre a second).
    expect(moved).toBeLessThan(1e-5)
    for (const length of segments(c)) expect(Math.abs(length - SEG) / SEG).toBeLessThan(0.02)
  })

  it('chain stays out of the box', () => {
    // Laid across the top from the middle and left to fall over the edge.
    const c = line(26, [-1.15, 1.05, 0.2], [0.92, 0, -0.16])
    c.pinEnd = true
    const sim = createSim([c], WORLD)
    const grad = new Float32Array(3)
    for (let frame = 0; frame < 240; frame++) {
      sim.step(1 / 60)
      for (let i = 0; i < c.n; i++) {
        expect(boxDistance(SHAPE, c.p[i * 3], c.p[i * 3 + 1], c.p[i * 3 + 2], grad)).toBeGreaterThan(WORLD.skin - 1e-4)
      }
    }
    // The loose end hangs down the side.
    expect(c.p[1]).toBeLessThan(0.8)
    expect(Math.abs(c.p[0])).toBeGreaterThan(SHAPE.half)
  })

  it('a loose ribbon let down on one spot does not wind up into a tight coil', () => {
    // Fed down from one point above the floor, the way the ribbon comes off the box.
    const wound = (curl: number) => {
      const c = line(8, [2, 0.75, 0], [0, 1, 0], 70)
      c.pinEnd = true
      c.curl = curl
      // A ribbon in the air: it floats down.
      c.keep = 0.968
      const sim = createSim([c], { ...WORLD, rough: 0.05 })
      for (let i = 0; i < 240; i++) {
        if (i < 150) feed(c, 0.03)
        // The hand that lets it down wanders a little, or it would only stack.
        place(c, c.n - 1, 2 + 0.02 * Math.sin(i / 7), 1.1, 0.02 * Math.cos(i / 9))
        sim.step(1 / 60)
      }
      c.pinEnd = false
      run(sim.step, 4)
      // The tightest turn: the least distance between points CURL segments apart, as a share of the ribbon between them.
      let tightest = 1
      for (let i = 0; i + CURL < c.n; i++) {
        const a = i * 3
        const b = (i + CURL) * 3
        tightest = Math.min(tightest, Math.hypot(c.p[b] - c.p[a], c.p[b + 1] - c.p[a + 1], c.p[b + 2] - c.p[a + 2]) / (CURL * SEG))
      }
      return tightest
    }
    expect(wound(0.8)).toBeGreaterThan(0.75)
    // Without it the same ribbon does wind up: the test would mean nothing otherwise.
    expect(wound(0)).toBeLessThan(0.65)
  })

  it('a segment never crosses the box between two outside points', () => {
    // Long segments (a coarse chain that has just been fed), drawn from the middle of the top to a hand
    // low in front of a face, then carried round the upright edge to the next face and up over the top.
    const seg = 0.11
    const points: number[] = []
    for (let i = 0; i < 15; i++) points.push(-(14 - i) * seg, 1.02, 0.05)
    const c = createChain(points, 15, seg)
    c.pinEnd = c.pinStart = true
    c.grip = 0
    const sim = createSim([c], WORLD)
    const grad = new Float32Array(3)
    const hand = (u: number): [number, number, number] => {
      // Out in front of the -x face, round the corner at (-0.6, 0.6), in front of the +z face, then up and over.
      if (u < 1) return [-0.75, 0.75 - 0.4 * u, 0.2 + 0.45 * u]
      if (u < 2) return [-0.75 + 0.6 * (u - 1), 0.35, 0.65 + 0.12 * (u - 1)]
      return [-0.15 + 0.5 * (u - 2), 0.35 + 0.85 * (u - 2), 0.77 - 2 * Math.max(0, u - 2.8)]
    }
    let lowest = 1
    for (let frame = 0; frame < 420; frame++) {
      const [x, y, z] = hand(frame / 140)
      place(c, 0, x, y, z)
      sim.step(1 / 60)
      if (frame < 20) continue
      for (let i = 0; i < c.n - 1; i++) {
        for (let k = 0; k <= 8; k++) {
          const f = k / 8
          const d = boxDistance(SHAPE, c.p[i * 3] + (c.p[i * 3 + 3] - c.p[i * 3]) * f, c.p[i * 3 + 1] + (c.p[i * 3 + 4] - c.p[i * 3 + 1]) * f, c.p[i * 3 + 2] + (c.p[i * 3 + 5] - c.p[i * 3 + 2]) * f, grad)
          lowest = Math.min(lowest, d)
        }
      }
    }
    // Nowhere along any segment, at any moment, is the ribbon inside the box (or nearer than a third of its skin).
    expect(lowest).toBeGreaterThan(WORLD.skin / 3)
  })

  it('a tail dragged around an edge stays outside the inflated box', () => {
    // The band is `band` wide to either side of the chain. Drawn down along an upright edge of the box it cannot
    // sit astride the edge (a flat band does not bend along its length): it lies on one face, clear of the edge.
    const band = 0.07
    const c = line(24, [-1.15, 1.03, 1.15].map((v, k) => (k === 1 ? v : v * 0.94)) as [number, number, number], [Math.SQRT1_2 * 0.999, 0, -Math.SQRT1_2 * 0.999], 30)
    c.pinEnd = c.pinStart = true
    c.grip = 0
    const sim = createSim([c], { ...WORLD, band })
    // The hand goes down the corner, a little way out from it.
    for (let frame = 0; frame < 300; frame++) {
      const u = Math.min(1, frame / 120)
      place(c, 0, -0.63, 1.0 - 0.75 * u, 0.63)
      sim.step(1 / 60)
      feed(c, Math.max(0, 0.004 * (1 - u)))
    }
    const grad = new Float32Array(3)
    let onFaces = 0
    for (let i = 2; i < c.n - 2; i++) {
      const x = c.p[i * 3]
      const y = c.p[i * 3 + 1]
      const z = c.p[i * 3 + 2]
      const d = boxDistance(SHAPE, x, y, z, grad)
      expect(d).toBeGreaterThan(WORLD.skin - 1e-4)
      // Where it runs down the side of the box, in touch with it...
      const run = Math.abs(c.p[i * 3 + 4] - c.p[i * 3 - 2]) / Math.hypot(c.p[i * 3 + 3] - c.p[i * 3 - 3], c.p[i * 3 + 4] - c.p[i * 3 - 2], c.p[i * 3 + 5] - c.p[i * 3 - 1])
      if (y > SHAPE.top - 0.12 || d > 0.03 || run < 0.9) continue
      onFaces++
      // ...the whole width of the band is on one face: the chain is at least half a band from the upright edge.
      const fromEdge = Math.max(SHAPE.half - Math.abs(x), SHAPE.half - Math.abs(z))
      expect(fromEdge).toBeGreaterThan(band - 0.012)
    }
    expect(onFaces).toBeGreaterThan(3)
  })

  it('feed pays ribbon out and reels it in at the anchor', () => {
    const c = line(10, [0, 2, 0], [1, 0, 0], 40)
    c.pinEnd = true
    const before = chainLength(c)
    const end = [c.p[0], c.p[1], c.p[2]]
    for (let i = 0; i < 50; i++) feed(c, 0.011)
    expect(chainLength(c)).toBeCloseTo(before + 0.55, 5)
    expect(c.n).toBeGreaterThan(18)
    for (let i = 0; i < c.n - 1; i++) expect(c.rest[i]).toBeLessThanOrEqual(SEG * 1.5 + 1e-6)
    // The loose end is not disturbed: ribbon comes out at the knot.
    expect([c.p[0], c.p[1], c.p[2]]).toEqual(end)

    for (let i = 0; i < 50; i++) feed(c, -0.011)
    expect(chainLength(c)).toBeCloseTo(before, 5)
    expect(c.n).toBe(10)

    // It never grows past its capacity, and never reels in to nothing.
    feed(c, 100)
    expect(c.n).toBe(40)
    feed(c, -1000)
    expect(c.n).toBeGreaterThanOrEqual(3)
    expect(chainLength(c)).toBeGreaterThan(0)
  })

  it('welded chains stay joined at their anchors', () => {
    const a = line(12, [2.55, 1.5, 0], [-1, 0, 0])
    const b = line(12, [1.45, 1.5, 0], [1, 0, 0])
    a.pinEnd = b.pinEnd = false
    const sim = createSim([a, b], WORLD)
    sim.weld(0, 1)
    kick(a, 2, 1, 0, () => 1)
    kick(b, -2, 1.5, 1, () => 1)
    run(sim.step, 1)
    const ea = (a.n - 1) * 3
    const eb = (b.n - 1) * 3
    expect(Math.hypot(a.p[ea] - b.p[eb], a.p[ea + 1] - b.p[eb + 1], a.p[ea + 2] - b.p[eb + 2])).toBeLessThan(1e-4)
    for (const length of [...segments(a), ...segments(b)]) expect(Math.abs(length - SEG) / SEG).toBeLessThan(0.03)
  })
})

describe('frames', () => {
  /** Unit tangents by differences, as the band is swept. */
  function check(p: Float32Array, count: number, normals: Float32Array, minDot: number) {
    for (let i = 0; i < count; i++) {
      const a = Math.max(0, i - 1) * 3
      const b = Math.min(count - 1, i + 1) * 3
      const t = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
      const tl = Math.hypot(t[0], t[1], t[2])
      const n = [normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]]
      expect(Math.hypot(n[0], n[1], n[2])).toBeCloseTo(1, 4)
      // Square to the ribbon's run.
      expect(Math.abs(n[0] * t[0] + n[1] * t[1] + n[2] * t[2]) / tl).toBeLessThan(1e-3)
      if (i > 0) {
        const dot = n[0] * normals[i * 3 - 3] + n[1] * normals[i * 3 - 2] + n[2] * normals[i * 3 - 1]
        expect(dot).toBeGreaterThan(minDot)
      }
    }
  }

  it('frame does not flip along a twisted curve', () => {
    // An S in a plane: the Frenet normal jumps to the other side at the turn of the S.
    const count = 81
    const s = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const x = (i / (count - 1)) * 4 * Math.PI
      s.set([x * 0.2, 0.5 * Math.sin(x), 0], i * 3)
    }
    const normals = new Float32Array(count * 3)
    transportFrames(s, count, 0, 0, 1, normals)
    check(s, count, normals, 0.99)
    // In a plane the frame does not turn at all.
    for (let i = 0; i < count; i++) expect(normals[i * 3 + 2]).toBeCloseTo(1, 4)

    // A helix that reverses its hand half way, with a straight run in the middle (no Frenet frame there at all).
    const h = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1) - 0.5
      const a = Math.sign(u) * Math.max(0, Math.abs(u) - 0.1) ** 2 * 20
      h.set([0.3 * Math.sin(a), u * 2, 0.3 * (1 - Math.cos(a)) * Math.sign(u)], i * 3)
    }
    transportFrames(h, count, 1, 0, 0, normals)
    check(h, count, normals, 0.9)
  })

  it('carried from the far end it is the same frame, run the other way', () => {
    // A curve with a turn out of its plane, so the frame has something to carry.
    const count = 41
    const p = new Float32Array(count * 3)
    const reversed = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      const a = (i / (count - 1)) * 3
      const point = [Math.cos(a), 0.4 * a + 0.1 * Math.sin(3 * a), Math.sin(a)]
      p.set(point, i * 3)
      reversed.set(point, (count - 1 - i) * 3)
    }
    const fromEnd = new Float32Array(count * 3)
    transportFrames(p, count, 0, 1, 0, fromEnd, true)
    check(p, count, fromEnd, 0.9)
    // The seed is the normal at the last point.
    const forward = new Float32Array(count * 3)
    transportFrames(reversed, count, 0, 1, 0, forward)
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) expect(fromEnd[i * 3 + k]).toBeCloseTo(forward[(count - 1 - i) * 3 + k], 5)
    }
    expect(Math.abs(fromEnd[(count - 1) * 3 + 1])).toBeGreaterThan(0.5)
  })

  it('a start normal that lies along the curve still gives a frame', () => {
    const count = 12
    for (const dir of [[1, 0, 0], [0, 1, 0], [0, 0, -1], [0.6, 0, 0.8]]) {
      const p = new Float32Array(count * 3)
      for (let i = 0; i < count; i++) p.set([dir[0] * i * 0.1, dir[1] * i * 0.1 + 0.002 * i * i, dir[2] * i * 0.1], i * 3)
      const normals = new Float32Array(count * 3)
      // The seed is the run of the curve itself (and, once, nothing at all): squared to the curve it is no direction.
      transportFrames(p, count, dir[0], dir[1], dir[2], normals)
      check(p, count, normals, 0.99)
      transportFrames(p, count, 0, 0, 0, normals, true)
      check(p, count, normals, 0.99)
    }
  })

  it('a sharp fold turns the frame over the fold, not round the ribbon', () => {
    // Over the edge of a box: along the top, then straight down.
    const p = new Float32Array([0, 1, 0, 0.5, 1, 0, 1, 1, 0, 1, 0.5, 0, 1, 0, 0])
    const normals = new Float32Array(15)
    transportFrames(p, 5, 0, 1, 0, normals)
    // On the top the ribbon faces up; down the side it faces out.
    expect([normals[0], normals[1], normals[2]]).toEqual([0, 1, 0])
    expect(normals[12]).toBeCloseTo(1, 4)
    expect(normals[13]).toBeCloseTo(0, 4)
  })

  it('splineRows passes through the points, smoothly', () => {
    const p = new Float32Array([0, 0, 0, 1, 0, 0, 2, 1, 0, 3, 1, 0])
    const out = new Float32Array(10 * 3)
    const rows = splineRows(p, 4, 3, out)
    expect(rows).toBe(10)
    for (let i = 0; i < 4; i++) {
      expect(out[i * 9]).toBeCloseTo(p[i * 3], 5)
      expect(out[i * 9 + 1]).toBeCloseTo(p[i * 3 + 1], 5)
    }
    // No row jumps: each step is about a third of a segment.
    for (let r = 1; r < rows; r++) {
      const step = Math.hypot(out[r * 3] - out[r * 3 - 3], out[r * 3 + 1] - out[r * 3 - 2], out[r * 3 + 2] - out[r * 3 - 1])
      expect(step).toBeGreaterThan(0.2)
      expect(step).toBeLessThan(0.6)
    }
  })
})

describe('boxDistance', () => {
  it('measures to the rounded box and points away from it', () => {
    const g = new Float32Array(3)
    expect(boxDistance(SHAPE, 0, 1.25, 0, g)).toBeCloseTo(0.25, 5)
    expect([g[0], g[1], g[2]]).toEqual([0, 1, 0])
    expect(boxDistance(SHAPE, -0.9, 0.5, 0.1, g)).toBeCloseTo(0.3, 5)
    expect([g[0], g[1], g[2]]).toEqual([-1, 0, 0])
    // Inside: negative, and the way out is through the nearest face.
    expect(boxDistance(SHAPE, 0.1, 0.9, 0.55, g)).toBeCloseTo(-0.05, 5)
    expect([g[0], g[1], g[2]]).toEqual([0, 0, 1])
    // Off an edge the way out is diagonal; the edge itself is rounded, so its corner line is just outside.
    const d = boxDistance(SHAPE, 0.7, 1.1, 0, g)
    expect(g[0]).toBeCloseTo(Math.SQRT1_2, 5)
    expect(g[1]).toBeCloseTo(Math.SQRT1_2, 5)
    expect(d).toBeCloseTo(Math.hypot(0.12, 0.12) - 0.02, 5)
  })
})
