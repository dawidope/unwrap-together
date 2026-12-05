import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Matrix4,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** A repeatable source of numbers 0..1, so every screen lays out the same sprig. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Collects triangles with a normal and a colour at every corner. */
class Soup {
  readonly position: number[] = []
  readonly normal: number[] = []
  readonly color: number[] = []

  corner(p: Vector3, n: Vector3, c: Color, shade = 1): void {
    this.position.push(p.x, p.y, p.z)
    this.normal.push(n.x, n.y, n.z)
    this.color.push(c.r * shade, c.g * shade, c.b * shade)
  }

  build(): BufferGeometry {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3))
    g.setAttribute('color', new Float32BufferAttribute(this.color, 3))
    return g
  }
}

/** Gives every corner of a stock geometry one colour, and drops what the merge does not need. */
function painted(g: BufferGeometry, c: Color): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g
  if (flat !== g) g.dispose()
  const n = flat.attributes.position.count
  const colors = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3)
  flat.setAttribute('color', new Float32BufferAttribute(colors, 3))
  flat.deleteAttribute('uv')
  return flat
}

const UP = new Vector3(0, 1, 0)
const a = new Vector3()
const b = new Vector3()
const c = new Vector3()
const d = new Vector3()
const n = new Vector3()
const side = new Vector3()
const lift = new Vector3()

/** A thin tapering twig from `from` to `to`, three-sided: enough at this size. */
function twig(soup: Soup, from: Vector3, to: Vector3, r0: number, r1: number, bark: Color): void {
  const axis = b.subVectors(to, from).normalize()
  const u = new Vector3().crossVectors(axis, UP)
  if (u.lengthSq() < 1e-6) u.set(1, 0, 0)
  u.normalize()
  const v = new Vector3().crossVectors(u, axis)
  const ring = (centre: Vector3, r: number, k: number, out: Vector3, normal: Vector3) => {
    const angle = (k / 3) * Math.PI * 2
    normal.copy(u).multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle))
    out.copy(centre).addScaledVector(normal, r)
  }
  const p0 = new Vector3()
  const p1 = new Vector3()
  const q0 = new Vector3()
  const q1 = new Vector3()
  const n0 = new Vector3()
  const n1 = new Vector3()
  for (let k = 0; k < 3; k++) {
    ring(from, r0, k, p0, n0)
    ring(from, r0, k + 1, p1, n1)
    ring(to, r1, k, q0, n0)
    ring(to, r1, k + 1, q1, n1)
    ring(from, r0, k, p0, n0)
    soup.corner(p0, n0, bark)
    soup.corner(p1, n1, bark)
    soup.corner(q1, n1, bark)
    soup.corner(p0, n0, bark)
    soup.corner(q1, n1, bark)
    soup.corner(q0, n0, bark)
  }
}

/**
 * The needles of one twig: two flat rows, swept forward, and a sparser row standing up between
 * them, as on a fir. Each needle is one small blade with its own tilt, so the light breaks on them.
 */
function needles(
  soup: Soup,
  from: Vector3,
  to: Vector3,
  o: { length: number; spacing: number; green: Color; random: () => number },
): void {
  const axis = new Vector3().subVectors(to, from)
  const span = axis.length()
  axis.normalize()
  const across = new Vector3().crossVectors(UP, axis).normalize()
  const count = Math.max(2, Math.floor(span / o.spacing))
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count
    // Shorter towards the tip, so the twig ends in a point.
    const len = o.length * (1 - 0.55 * t * t) * (0.85 + 0.3 * o.random())
    for (let row = -1; row <= 1; row++) {
      if (row === 0 && i % 2) continue
      a.copy(from).addScaledVector(axis, span * t + (o.random() - 0.5) * o.spacing)
      const sweep = 0.75 + 0.3 * o.random()
      const rise = row === 0 ? 0.75 + 0.3 * o.random() : 0.12 + 0.3 * o.random()
      // Which way the needle points: out to its side, forward along the twig and a little up.
      n.copy(across).multiplyScalar(row * (row === 0 ? 0 : 1)).addScaledVector(axis, sweep * 0.8).addScaledVector(UP, rise)
      if (row === 0) n.addScaledVector(across, (o.random() - 0.5) * 0.5)
      n.normalize()
      b.copy(a).addScaledVector(n, len * (row === 0 ? 0.7 : 1))
      // The blade lies across the needle, roughly flat, turned a little about it.
      side.crossVectors(n, UP)
      if (side.lengthSq() < 1e-6) side.copy(across)
      side.normalize().addScaledVector(UP, (o.random() - 0.5) * 0.9).normalize()
      lift.crossVectors(side, n).normalize()
      if (lift.y < 0) lift.negate()
      const w = 0.009
      c.copy(a).addScaledVector(side, w)
      d.copy(a).addScaledVector(side, -w)
      const shade = 0.72 + 0.5 * o.random()
      soup.corner(c, lift, o.green, shade * 0.8)
      soup.corner(d, lift, o.green, shade * 0.8)
      // Young growth at the tip is lighter.
      soup.corner(b, lift, o.green, shade * 1.25)
    }
  }
}

/**
 * A cut sprig of fir lying on the floor: its stem runs from the origin along +x for `length`,
 * rising a little off the paper, with side twigs fanning out flat to both sides.
 */
export function firSprig(o: { length: number; seed: number; green: Color; bark: Color }): BufferGeometry {
  const random = seeded(o.seed)
  const soup = new Soup()
  const L = o.length
  const bend = (random() - 0.5) * 0.16 * L
  // The stem: a shallow arc, lifted off the floor by its own twigs.
  const stem = (t: number, out: Vector3) =>
    out.set(L * t, 0.014 + 0.05 * L * Math.sin(Math.PI * Math.min(1, t * 1.1)) * 0.6 + 0.02 * t, bend * Math.sin(Math.PI * t))
  const p0 = new Vector3()
  const p1 = new Vector3()
  const steps = 6
  for (let i = 0; i < steps; i++) {
    stem(i / steps, p0)
    stem((i + 1) / steps, p1)
    twig(soup, p0, p1, 0.011 * (1 - (0.7 * i) / steps), 0.011 * (1 - (0.7 * (i + 1)) / steps), o.bark)
  }
  // The leader: needles along the outer half of the stem itself.
  stem(0.5, p0)
  stem(1, p1)
  needles(soup, p0, p1, { length: 0.075, spacing: 0.0105, green: o.green, random })

  const pairs = 6
  const tip = new Vector3()
  for (let i = 0; i < pairs; i++) {
    const t = 0.16 + (0.74 * i) / (pairs - 1)
    for (const hand of [-1, 1]) {
      stem(t + (random() - 0.5) * 0.04, p0)
      // Lower twigs are longer and stand further out; the upper ones hug the leader.
      const reach = L * (0.2 + 0.3 * (1 - t) ** 0.8) * (0.85 + 0.3 * random())
      const angle = (0.95 - 0.45 * t) * (0.9 + 0.2 * random())
      tip.set(
        p0.x + Math.cos(angle) * reach,
        Math.max(0.012, p0.y + (random() - 0.6) * 0.035),
        p0.z + hand * Math.sin(angle) * reach,
      )
      twig(soup, p0, tip, 0.006, 0.003, o.bark)
      needles(soup, p0, tip, { length: 0.07, spacing: 0.0105, green: o.green, random })
    }
  }
  return soup.build()
}

/**
 * A pine cone lying on its side: its axis runs along +x from the origin (the stalk end) for
 * `length`, resting on the floor. Woody scales in a spiral, each one lifted open.
 */
export function pineCone(o: { length: number; seed: number; wood: Color; tip: Color }): BufferGeometry {
  const random = seeded(o.seed)
  const soup = new Soup()
  const L = o.length
  const R = L * 0.3
  // The outline: blunt at the stalk, widest a third of the way along, tapering to the tip.
  const profile = (t: number) => R * Math.sin(Math.PI * t ** 0.62) ** 0.75
  const centre = new Vector3()
  const out = new Vector3()
  const forward = new Vector3(1, 0, 0)
  const tangent = new Vector3()
  const dir = new Vector3()
  const count = 84
  for (let i = 0; i < count; i++) {
    const t = 0.03 + (0.94 * (i + 0.5)) / count
    const angle = i * 2.39996 + random() * 0.15
    const r = profile(t)
    out.set(0, Math.cos(angle), Math.sin(angle))
    centre.set(L * t, R * 1.3, 0)
    tangent.crossVectors(forward, out).normalize()
    // The scale grows from under the one before it and opens towards the tip of the cone.
    const size = (0.3 + 0.9 * (r / R)) * R * 0.62
    dir.copy(forward).multiplyScalar(0.72).addScaledVector(out, 0.69).normalize()
    a.copy(centre).addScaledVector(out, r * 0.55).addScaledVector(tangent, -size * 0.42)
    b.copy(centre).addScaledVector(out, r * 0.55).addScaledVector(tangent, size * 0.42)
    c.copy(centre).addScaledVector(out, r * 0.62).addScaledVector(dir, size).addScaledVector(tangent, size * 0.5)
    d.copy(centre).addScaledVector(out, r * 0.62).addScaledVector(dir, size).addScaledVector(tangent, -size * 0.5)
    n.crossVectors(tangent, dir).normalize()
    if (n.dot(out) < 0) n.negate()
    const shade = 0.75 + 0.45 * random()
    soup.corner(a, n, o.wood, shade * 0.55)
    soup.corner(b, n, o.wood, shade * 0.55)
    soup.corner(c, n, o.tip, shade)
    soup.corner(a, n, o.wood, shade * 0.55)
    soup.corner(c, n, o.tip, shade)
    soup.corner(d, n, o.tip, shade)
  }
  // The dark core that shows between the scales.
  const core = new SphereGeometry(1, 10, 7)
  core.applyMatrix4(new Matrix4().makeScale(L * 0.47, R * 0.74, R * 0.74).setPosition(L * 0.5, R * 1.3, 0))
  const dark = o.wood.clone().multiplyScalar(0.32)
  return mergeGeometries([soup.build(), painted(core, dark)])
}

/**
 * A glass bauble resting on the floor at the origin: a sphere of `radius`, its brass cap and
 * hanging loop tipped over to one side (`lean`, radians from upright, towards `turn`).
 */
export function bauble(o: {
  radius: number
  lean: number
  turn: number
  glass: Color
  brass: Color
  detail: number
}): BufferGeometry {
  const r = o.radius
  const tilt = new Matrix4().makeRotationY(o.turn).multiply(new Matrix4().makeRotationZ(-o.lean))
  const place = new Matrix4().makeTranslation(0, r, 0).multiply(tilt)

  const glass = painted(new SphereGeometry(r, o.detail, Math.round(o.detail * 0.65)), o.glass)
  const cap = painted(new CylinderGeometry(r * 0.2, r * 0.23, r * 0.2, 12, 1), o.brass)
  cap.applyMatrix4(new Matrix4().makeTranslation(0, r * 1.05, 0))
  const loop = painted(new TorusGeometry(r * 0.11, r * 0.024, 5, 12), o.brass)
  loop.applyMatrix4(new Matrix4().makeTranslation(0, r * 1.22, 0))

  const merged = mergeGeometries([glass, cap, loop])
  merged.applyMatrix4(place)
  return merged
}

/**
 * A loose length of ribbon dropped on the floor: it runs through `points` (x, z on the floor),
 * rippling a little off the paper, and its far end curls up and over.
 */
export function looseRibbon(o: { points: readonly (readonly [number, number])[]; width: number; satin: Color }): BufferGeometry {
  const soup = new Soup()
  const path = o.points.map(([x, z], i) => new Vector3(x, 0.006 + (i % 2 ? 0.028 : 0.004), z))
  // The curl at the end: up, back over itself and down again.
  const last = path[path.length - 1]
  const before = path[path.length - 2]
  const run = new Vector3().subVectors(last, before).setY(0).normalize()
  const curl = 0.055
  for (let k = 1; k <= 5; k++) {
    const angle = (k / 5) * Math.PI * 1.5
    path.push(
      new Vector3()
        .copy(last)
        .addScaledVector(run, Math.sin(angle) * curl * (1 - k * 0.06))
        .setY(last.y + (1 - Math.cos(angle)) * curl * (1 - k * 0.06)),
    )
  }
  const curve = new CatmullRomCurve3(path, false, 'centripetal')
  const segments = 56
  const at = new Vector3()
  const tangent = new Vector3()
  const rows: { l: Vector3; r: Vector3; n: Vector3 }[] = []
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    curve.getPoint(t, at)
    curve.getTangent(t, tangent)
    // The ribbon lies flat: its width runs level, across the way it is going.
    side.crossVectors(tangent, UP)
    if (side.lengthSq() < 1e-6) side.set(0, 0, 1)
    side.normalize()
    const normal = new Vector3().crossVectors(side, tangent).normalize()
    rows.push({
      l: new Vector3().copy(at).addScaledVector(side, o.width / 2),
      r: new Vector3().copy(at).addScaledVector(side, -o.width / 2),
      n: normal,
    })
  }
  for (let i = 0; i < segments; i++) {
    const p = rows[i]
    const q = rows[i + 1]
    soup.corner(p.l, p.n, o.satin)
    soup.corner(p.r, p.n, o.satin)
    soup.corner(q.r, q.n, o.satin)
    soup.corner(p.l, p.n, o.satin)
    soup.corner(q.r, q.n, o.satin)
    soup.corner(q.l, q.n, o.satin)
  }
  return soup.build()
}

/** Moves a piece to its place on the floor: turned by `yaw` about the vertical, then set down at (x, z). */
export function placed(g: BufferGeometry, x: number, z: number, yaw: number, y = 0): BufferGeometry {
  g.applyMatrix4(new Matrix4().makeRotationY(yaw).setPosition(x, y, z))
  return g
}

/** One geometry from many; the pieces are disposed of. */
export function fused(pieces: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(pieces)
  for (const p of pieces) p.dispose()
  return merged
}
