import type { JSX } from 'react'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Vector3,
} from 'three'
import type { Look } from '../../looks'
import { FLOOR_Y } from '../GroundShadow'
import { noiseGlsl, patchStandard } from '../pinata/glsl'
import { studioAlbedo } from '../theme'
import { BOX_YAW, HULL } from './layout'
import {
  boxDistance,
  chainLength,
  chainSpan,
  createChain,
  createSim,
  feed,
  kick,
  place,
  push,
  splineRows,
  transportFrames,
  type BoxShape,
  type Chain,
} from './ribbonSim'

const WIDTH = 0.15
const HALF = HULL.w / 2
/** The paper, as the ribbon feels it: its edges are a little round, so the band wraps them instead of creasing. */
const SHAPE: BoxShape = { half: HALF, top: HULL.h, radius: 0.02 }
/** How far off the paper the loose ribbon's points stay, and the least any part of its band does. */
const SKIN = 0.014
const SKIN_BAND = 0.011
/** Half the width of a tail: what the simulation keeps clear of an edge the tail runs along. */
const BAND = (WIDTH / 2) * 0.94
/** The two bands tied round the box lie closer, one over the other where they cross. */
const WRAP_SKIN = [0.006, 0.006, 0.009, 0.009]
/** The radius the tied bands take the edges of the box with. */
const WRAP_RADIUS = 0.018
/** Where the loose ribbon comes to rest on the floor, and the least height of any part of its band. */
const FLOOR = FLOOR_Y + 0.007
const FLOOR_BAND = FLOOR_Y + 0.003
/** Each point of the fallen ribbon rests this much higher than the last, so it can lie across itself. */
const FLOOR_LIFT = 0.00022

/** Height of the middle of the knot, in the box's own space. */
export const KNOT_Y = HULL.h + 0.052
/** Height at which the tails come out from under the knot. */
const ANCHOR_Y = HULL.h + 0.034
/** A tail, from the knot to its end, while nobody pulls. */
const TAIL_LENGTH = 1.2
/** Ribbon a full pull draws out of a loop; a pull of 1 moves the hand as far (`PULL_REACH` in hands). */
const PAYOUT = 0.5
/** Ribbon each half gets when the knot gives: what was left in its loop and round the box. */
const RELEASE_FEED = 0.8
/**
 * A loop of the bow: how far out it reaches and how high it stands; how far it lies back from the camera,
 * rises away from the knot, and swings round towards the camera, so that one looks into it.
 */
const LOOP = { out: 0.37, up: 0.26, lean: 0.72, rise: 0.2, yaw: 0.36 }
/** A loop is this much smaller when its end is pulled hard. */
const TIGHTEN = 0.45
/** The swallowtail cut at the end of a tail is this deep. */
const NOTCH = 0.085

/** After the release: the hands let go, the bands have slid off, the two halves fall as one, all is still. */
const FLING_AT = 0.1
const WRAP_GONE = 0.5
const WELD_AT = 0.42
const CALM_AFTER = 3
const REST_AFTER = 6.5

const Y = new Vector3(0, 1, 0)
const UP = new Float32Array([0, 1, 0])
const edge = new Float32Array(3)
/** A ribbon folded over an edge of the box keeps the face that fold gave it for this far past the edge. */
const FOLD_REACH = 0.4
const grad = new Float32Array(3)
const a3 = new Vector3()
const b3 = new Vector3()
const c3 = new Vector3()

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

export type RibbonRig = {
  mesh: Mesh<BufferGeometry, MeshStandardMaterial>
  /** The two tails as the simulation has them (0: left, 1: right), for the lab to look at. */
  readonly chains: readonly Chain[]
  /** How hard the two ends are pulled, 0..1: the knot tightens with it. */
  tension: number
  readonly released: boolean
  /**
   * Pulls the end of a tail (0: left, the giver's; 1: right, the recipient's) towards a point in the box's space.
   * `pull` is how hard, 0..1: that much ribbon is drawn out of the bow.
   */
  hold(tail: number, x: number, y: number, z: number, pull?: number): void
  drop(tail: number): void
  /** Where the end of a tail is, in the box's space. */
  end(tail: number, out: Vector3): Vector3
  /** The knot gives: the bow unravels and the ribbon slides off the box and falls, in one piece. */
  release(): void
  update(dt: number): void
  dispose(): void
}

/**
 * Light off the cloth where the key falls on it, for a white ribbon (see
 * `studioAlbedo`), measured in the lab for each weave. Satin's sheen adds
 * light of its own, so its cloth is the darkest for a given swatch.
 */
const CLOTH = { satin: { exposure: 2.1, gloss: 0 }, grosgrain: { exposure: 1.5, gloss: 0.034 }, lame: { exposure: 0.94, gloss: 0 } }

/** The cloth of each weave. On the low tier there is no sheen layer. */
function ribbonMaterial(look: Pick<Look, 'ribbon' | 'ribbonFinish'>, low: boolean): MeshStandardMaterial {
  const side = DoubleSide
  if (look.ribbonFinish === 'lame') {
    // Metal thread woven with silk: part mirror for the softboxes, part cloth that holds the colour in the shade.
    const metal = studioAlbedo(look.ribbon, CLOTH.lame.exposure, CLOTH.lame.gloss)
    if (low) return new MeshStandardMaterial({ color: metal, metalness: 0.55, roughness: 0.4, side })
    return new MeshPhysicalMaterial({
      color: metal,
      metalness: 0.55,
      roughness: 0.34,
      sheen: 1,
      sheenRoughness: 0.3,
      // The sheen is the metal's own colour, as on the satin: a pale one lifts the brass off its swatch.
      sheenColor: metal.clone(),
      side,
    })
  }
  if (look.ribbonFinish === 'grosgrain') {
    // Matte cotton tape.
    return new MeshStandardMaterial({ color: studioAlbedo(look.ribbon, CLOTH.grosgrain.exposure, CLOTH.grosgrain.gloss), roughness: 0.9, side })
  }
  // Satin. The film curve lifts a lit red towards orange, so the cloth is darker and deeper than its swatch.
  const cloth = studioAlbedo(look.ribbon, CLOTH.satin.exposure, CLOTH.satin.gloss)
  if (low) return new MeshStandardMaterial({ color: cloth, roughness: 0.34, side })
  return new MeshPhysicalMaterial({
    color: cloth,
    roughness: 0.4,
    sheen: 1,
    sheenRoughness: 0.35,
    // The sheen is of the cloth's own colour: a white one would wash a deep red out to pink.
    sheenColor: cloth.clone().lerp(new Color('#ffffff'), 0.04),
    specularIntensity: 0.6,
    side,
  })
}

type Drape = { n: number; p: Float32Array }
const drapes: { [tier: string]: Drape[] } = {}
// A hot reload may have changed how the drape is worked out: forget the old one.
import.meta.hot?.dispose(() => {
  for (const key of Object.keys(drapes)) delete drapes[key]
})

/** Where the two halves of the fallen ribbon rest on the floor: it climbs a hair from one end to the other. */
function liftTails(tails: Chain[], cap: number): void {
  tails[0].lift = FLOOR_LIFT
  tails[1].base = 2 * cap * FLOOR_LIFT
  tails[1].lift = -FLOOR_LIFT
}

/**
 * The two tails as they hang at rest: laid out straight from the knot and
 * left to fall over the edges of the box until they are still, in the same
 * world the live tails are in. It is the same for every look, so it is
 * worked out once for each tier and kept: mounting a box, or changing its
 * look, does not run the simulation.
 */
function drapeOf(low: boolean, seg: number, cap: number): Drape[] {
  const key = low ? 'low' : 'high'
  if (drapes[key]) return drapes[key]
  const tails: Chain[] = []
  // They fall over the two sides that face the camera, between the bands and the front corner.
  for (const [dx, dz] of [[-0.92, 0.38], [-0.38, 0.92]]) {
    const l = Math.hypot(dx, dz)
    const count = Math.round(TAIL_LENGTH / seg) + 1
    const points: number[] = []
    for (let j = 0; j < count; j++) {
      const d = TAIL_LENGTH * (1 - j / (count - 1))
      points.push((dx / l) * d, ANCHOR_Y + d * 0.02, (dz / l) * d)
    }
    const tail = createChain(points, count, seg)
    tail.rest.fill(seg, 0, count - 1)
    tail.pinEnd = true
    tails.push(tail)
  }
  liftTails(tails, cap)
  const sim = createSim(tails, { box: SHAPE, skin: SKIN, floor: FLOOR, rough: 1, band: BAND })
  // First in thick air, so they fall into place without swinging; then as the live tails are. Each until nothing
  // has moved for a quarter of a second, or a hundred frames have gone: mounting the first box must not
  // hitch. What is left of the settling after that (a few millimetres of slow creep where the tail lies over the
  // edge) the live tails do themselves, and the drape is taken from them again once they lie still (`update`).
  const seen = tails.map((tail) => tail.p.slice())
  for (let round = 0; round < 2; round++) {
    for (const tail of tails) tail.keep = round ? 0.985 : 0.93
    for (let i = 1; i <= 100; i++) {
      // (Reeled as the live tails are, to the last hair of their length.)
      for (const tail of tails) feed(tail, TAIL_LENGTH - chainLength(tail))
      sim.step(1 / 60)
      if (i % 15) continue
      let moved = 0
      tails.forEach((tail, t) => {
        for (let j = 0; j < tail.n * 3; j++) moved = Math.max(moved, Math.abs(tail.p[j] - seen[t][j]))
        seen[t].set(tail.p)
      })
      if (i >= 60 && moved < 2e-5) break
    }
  }
  return (drapes[key] = tails.map((tail) => ({ n: tail.n, p: tail.p.slice(0, tail.n * 3) })))
}

/**
 * The ribbon: two bands tied round the box, a bow of two loops and a knot on
 * top, and two loose tails. One mesh, one flat band throughout; its points
 * are moved on the CPU every frame, in buffers made once.
 *
 * The tails are chains (`ribbonSim`) that hang from the knot, lie on the box
 * and follow the hands. A smooth curve is drawn through each and the band is
 * swept along it with a frame that does not twist, turned flat where it
 * touches paper or floor. Pulling an end draws ribbon out of its loop. When
 * the knot gives, the loops are pulled through, the bands slide up the box
 * and off, and the two tails fall as one long ribbon.
 *
 * On the low tier the chains are coarser, the band has fewer rows, and the
 * satin is a plain glossy material without the sheen layer.
 */
export function createRibbon(look: Pick<Look, 'ribbon' | 'ribbonFinish'>, low = false): RibbonRig {
  // A tail at rest is 24 points on the high tier, 17 on the low; it grows as ribbon is fed into it.
  const detail = low ? { seg: TAIL_LENGTH / 16, sub: 2, loop: 15, knot: 9, arc: 4 } : { seg: TAIL_LENGTH / 23, sub: 3, loop: 27, knot: 13, arc: 6 }

  // The width of the bow runs across the screen; "front" is towards the camera.
  const right = new Vector3(1, 0, 0).applyAxisAngle(Y, -BOX_YAW)
  const front = new Vector3(0, 0, 1).applyAxisAngle(Y, -BOX_YAW)

  const cap = Math.ceil((TAIL_LENGTH + PAYOUT + RELEASE_FEED) / detail.seg) + 4
  // How the tails are draped: where they start, and what a tail that was pulled about and let go finds its way back to.
  const draped = drapeOf(low, detail.seg, cap)
  const tails = draped.map((drape) => {
    const tail = createChain(Array.from(drape.p), cap, detail.seg)
    // (Its segments are of the one length, whatever the settled points measure to the last hair.)
    tail.rest.fill(detail.seg, 0, drape.n - 1)
    tail.pinEnd = true
    return tail
  })
  liftTails(tails, cap)
  const world = { box: SHAPE, skin: SKIN, floor: FLOOR, rough: 1, band: BAND }
  const sim = createSim(tails, world)
  /** Where each tail's points were a frame ago. */
  const seen = tails.map((tail) => tail.p.slice())

  // The four arms of the bands: from the knot to an edge of the top, round it, and down the side to the floor.
  const arms = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([ax, az], i) => {
    const skin = WRAP_SKIN[i]
    const flat = HALF + skin - WRAP_RADIUS
    const turn = (WRAP_RADIUS * Math.PI) / 2
    const length = flat + turn + HULL.h + skin - WRAP_RADIUS
    const stops = [0, flat]
    for (let j = 1; j <= detail.arc; j++) stops.push(flat + (turn * j) / detail.arc)
    stops.push(length)
    return { ax, az, skin, flat, turn, length, stops, row: 0 }
  })

  // Rows of two vertices, piece after piece; the cut at the end of each tail has one more vertex.
  const tailRows = (cap - 1) * detail.sub + 1
  let rowCount = 0
  for (const arm of arms) {
    arm.row = rowCount
    rowCount += arm.stops.length
  }
  const tailRow = [rowCount, rowCount + tailRows]
  rowCount += tailRows * 2
  const loopRow = [rowCount, rowCount + detail.loop]
  rowCount += detail.loop * 2
  const knotRow = rowCount
  rowCount += detail.knot
  const notchVertex = rowCount * 2
  const notchRows = Math.max(1, Math.round(NOTCH / (detail.seg / detail.sub)))

  const position = new Float32Array((rowCount * 2 + 2) * 3)
  const normal = new Float32Array((rowCount * 2 + 2) * 3)
  const uv = new Float32Array((rowCount * 2 + 2) * 2)
  const index: number[] = []
  const strip = (first: number, rows: number, cut = -1) => {
    for (let r = 0; r < rows; r++) {
      const v = (first + r) * 2
      uv.set([0, r, 1, r], v * 2)
      if (r === rows - 1) break
      // The swallowtail: the first rows of a tail meet in the middle instead of running straight across.
      if (r < notchRows && cut >= 0) index.push(v, cut, v + 2, v + 1, v + 3, cut)
      else index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
    }
  }
  for (const arm of arms) strip(arm.row, arm.stops.length)
  for (let i = 0; i < 2; i++) {
    strip(tailRow[i], tailRows, notchVertex + i)
    strip(loopRow[i], detail.loop)
    uv.set([0.5, notchRows], (notchVertex + i) * 2)
  }
  strip(knotRow, detail.knot)
  for (let i = 1; i < normal.length; i += 3) normal[i] = 1

  const geometry = new BufferGeometry()
  const aPosition = new BufferAttribute(position, 3).setUsage(DynamicDrawUsage)
  const aNormal = new BufferAttribute(normal, 3).setUsage(DynamicDrawUsage)
  geometry.setAttribute('position', aPosition)
  geometry.setAttribute('normal', aNormal)
  geometry.setAttribute('uv', new BufferAttribute(uv, 2))
  geometry.setIndex(index)

  const material = ribbonMaterial(look, low)
  // Where the band lies on the paper or the floor it is drawn in front of it, whatever the depth buffer can tell apart.
  material.polygonOffset = true
  material.polygonOffsetFactor = -1
  material.polygonOffsetUnits = -2
  patchStandard(material, {
    key: low ? 'box-ribbon-low' : 'box-ribbon',
    uniforms: { uWeave: { value: look.ribbonFinish === 'grosgrain' ? 1 : look.ribbonFinish === 'lame' ? 0.35 : 0 } },
    vertexPars: 'varying vec2 vRib;',
    vertexEnd: 'vRib = uv;',
    fragmentPars: `${noiseGlsl}\nvarying vec2 vRib;\nuniform float uWeave;`,
    fragment: /* glsl */ `
    {
      float across = 1.0 - abs(vRib.x * 2.0 - 1.0);
      // The band is slightly crowned, which draws the light into a streak along it.
      // Woven cloth (grosgrain, lamé) shows its threads; satin is smooth.
      float thread = uWeave * sin(vRib.x * 190.0);
      normal = bumpNormal(normal, -vViewPosition, 0.014 * sqrt(across) + 0.0007 * thread, 1.0);
      diffuseColor.rgb *= (0.86 + 0.14 * across) * (1.0 + 0.03 * thread);
    }`,
  })

  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false

  const state = {
    tension: 0,
    /** How much of each loop is left, and how fast it is going (after the release). */
    loop: [1, 1],
    loopSpeed: [0, 0],
    knot: 1,
    /** Seconds since the release; -1 while tied. */
    since: -1,
    flung: false,
    welded: false,
    wrapsDone: false,
    still: false,
    held: [false, false],
    homing: [false, false],
    calm: [0, 0],
    landing: [false, false],
    lain: [0, 0],
    /** 0..1 over the first moments of a hold: the end goes to the hand, it does not jump there. */
    grip: [0, 0],
    pull: [0, 0],
    drawn: [0, 0],
    fed: [0, 0],
    target: [new Vector3(), new Vector3()],
    /** The face of the band where the two halves meet, once they are one ribbon. */
    face: new Vector3(0, 1, 0),
  }

  /** Writes a row: the band's middle, the unit direction across it, and half its width. */
  const put = (row: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, half: number) => {
    const o = row * 6
    position[o] = x - sx * half
    position[o + 1] = y - sy * half
    position[o + 2] = z - sz * half
    position[o + 3] = x + sx * half
    position[o + 4] = y + sy * half
    position[o + 5] = z + sz * half
  }

  /** The normals of a piece, from the band as it lies: across it, then along it. */
  const shade = (first: number, rows: number) => {
    for (let r = 0; r < rows; r++) {
      const o = (first + r) * 6
      const before = (first + Math.max(0, r - 1)) * 6
      const after = (first + Math.min(rows - 1, r + 1)) * 6
      const ax = position[o + 3] - position[o]
      const ay = position[o + 4] - position[o + 1]
      const az = position[o + 5] - position[o + 2]
      for (let side = 0; side < 6; side += 3) {
        const lx = position[after + side] - position[before + side]
        const ly = position[after + side + 1] - position[before + side + 1]
        const lz = position[after + side + 2] - position[before + side + 2]
        const nx = ay * lz - az * ly
        const ny = az * lx - ax * lz
        const nz = ax * ly - ay * lx
        const l = Math.sqrt(nx * nx + ny * ny + nz * nz)
        if (l > 1e-9) {
          normal[o + side] = nx / l
          normal[o + side + 1] = ny / l
          normal[o + side + 2] = nz / l
        } else if (r > 0) {
          // Keep the last good normal where the band has no length or no width.
          normal[o + side] = normal[o + side - 6]
          normal[o + side + 1] = normal[o + side - 5]
          normal[o + side + 2] = normal[o + side - 4]
        }
      }
    }
  }

  /** An arm of the bands, as much of it as is still on the box: `left` of its length, measured from the knot. */
  const buildArm = (i: number, left: number) => {
    const { ax, az, skin, flat, turn, length, stops, row } = arms[i]
    const top = HULL.h + skin
    for (let j = 0; j < stops.length; j++) {
      const s = Math.min(stops[j], left * length)
      let out = s
      let y = top
      if (s > flat + turn) {
        out = flat + WRAP_RADIUS
        y = top - WRAP_RADIUS - (s - flat - turn)
      } else if (s > flat) {
        const a = (s - flat) / WRAP_RADIUS
        out = flat + WRAP_RADIUS * Math.sin(a)
        y = top - WRAP_RADIUS * (1 - Math.cos(a))
      }
      put(row + j, ax * out, y, az * out, -az, 0, ax, WIDTH / 2)
    }
    shade(row, stops.length)
  }

  const buildBow = () => {
    const { lean, yaw, rise } = LOOP
    for (let side = 0; side < 2; side++) {
      const out = side === 0 ? -1 : 1
      const q = state.loop[side]
      // The loop lies in a plane that leans back from the camera, rises away from the knot and opens towards the camera.
      a3.copy(right).multiplyScalar(out * Math.cos(rise) * Math.cos(yaw)).addScaledVector(front, Math.cos(rise) * Math.sin(yaw)).addScaledVector(Y, Math.sin(rise))
      b3.copy(Y).multiplyScalar(Math.cos(lean)).addScaledVector(front, -Math.sin(lean))
      b3.addScaledVector(a3, -b3.dot(a3)).normalize()
      c3.crossVectors(a3, b3).multiplyScalar(out)
      // A pulled loop is drawn flat as well as short.
      const reach = LOOP.out * q
      const stand = LOOP.up * q * (0.55 + 0.45 * q)
      for (let i = 0; i < detail.loop; i++) {
        const t = i / (detail.loop - 1)
        const x = reach * Math.sin(Math.PI * t)
        // Out along the top, back along the bottom.
        const y = stand * (0.42 * Math.sin(2 * Math.PI * t) + 0.58 * Math.sin(Math.PI * t))
        // Gathered where it goes into the knot, and opening a little towards the camera at its far end.
        const open = 0.22 * Math.sin(Math.PI * t) * Math.sin(Math.PI * t)
        const co = Math.cos(open)
        const si = Math.sin(open) * out
        const gather = 0.5 + 0.5 * smooth(0, 0.3, Math.sin(Math.PI * t)) * (0.35 + 0.65 * Math.min(1, q * 2.5))
        put(
          loopRow[side] + i,
          a3.x * x + b3.x * y,
          KNOT_Y + a3.y * x + b3.y * y,
          a3.z * x + b3.z * y,
          c3.x * co + a3.x * si,
          c3.y * co + a3.y * si,
          c3.z * co + a3.z * si,
          (WIDTH / 2) * 0.96 * gather * Math.min(1, q * 5),
        )
      }
      shade(loopRow[side], detail.loop)
    }
    // The knot: a turn of the band round the middle of the bow. It tightens under a pull.
    const k = state.knot * (1 - 0.14 * state.tension)
    for (let i = 0; i < detail.knot; i++) {
      const a = (i / (detail.knot - 1)) * Math.PI * 2
      const f = Math.sin(a) * 0.066 * k
      put(knotRow + i, front.x * f, KNOT_Y - 0.004 + Math.cos(a) * 0.046 * k, front.z * f, right.x, 0, right.z, 0.047 * Math.min(1, state.knot))
    }
    shade(knotRow, detail.knot)
  }

  // Scratch for one tail: the rows of its curve and the untwisted normal at each.
  const centre = new Float32Array(tailRows * 3)
  const frame = new Float32Array(tailRows * 3)
  const foldFar = new Float32Array(tailRows)
  const foldAxis = new Int8Array(tailRows)

  /** Keeps a vertex of the band off the paper and off the floor. */
  const clear = (o: number) => {
    const d = boxDistance(SHAPE, position[o], position[o + 1], position[o + 2], grad) - SKIN_BAND
    if (d < 0) {
      position[o] -= grad[0] * d
      position[o + 1] -= grad[1] * d
      position[o + 2] -= grad[2] * d
    }
    if (position[o + 1] < FLOOR_BAND) position[o + 1] = FLOOR_BAND
  }

  const buildTail = (i: number, dt: number) => {
    const c = tails[i]
    const other = tails[1 - i]
    const rows = splineRows(c.p, c.n, detail.sub, centre, state.welded ? other.p : undefined, (other.n - 2) * 3)
    const { face } = state
    transportFrames(centre, rows, face.x, face.y, face.z, frame, true)

    const first = tailRow[i]
    // Under the knot the tail is gathered; once the knot is gone it is as wide as anywhere.
    const gathered = 0.5 + 0.5 * (1 - Math.min(1, state.knot))
    let twist = 0
    /** How much further the last fold over an edge of the box still tells the ribbon which way to face. */
    let folded = 0

    // Where the tail goes over an edge of the box, and for each row how far along the ribbon the nearest such
    // place is, and which edge (1: along x, 2: y, 3: z). Rows near a fold are laid along it (see below).
    const step = detail.seg / detail.sub
    let far = 1
    let axis = 0
    for (let r = 0; r < rows; r++) {
      const d = boxDistance(SHAPE, centre[r * 3], centre[r * 3 + 1], centre[r * 3 + 2], grad)
      const g0 = Math.abs(grad[0])
      const g1 = Math.abs(grad[1])
      const g2 = Math.abs(grad[2])
      const least = Math.min(g0, g1, g2)
      if (d < 0.06 && least < 0.02 && g0 + g1 + g2 - least > 1.2) {
        far = 0
        axis = g0 === least ? 1 : g1 === least ? 2 : 3
      } else far += step
      foldFar[r] = far
      foldAxis[r] = axis
    }
    far = 1
    for (let r = rows - 1; r >= 0; r--) {
      if (foldFar[r] === 0) {
        far = 0
        axis = foldAxis[r]
      } else far += step
      if (far < foldFar[r]) {
        foldFar[r] = far
        foldAxis[r] = axis
      }
    }
    let tx = 0
    let ty = 0
    let tz = 1
    for (let r = rows - 1; r >= 0; r--) {
      const k = r * 3
      const before = Math.max(0, r - 1) * 3
      const after = Math.min(rows - 1, r + 1) * 3
      const dx = centre[after] - centre[before]
      const dy = centre[after + 1] - centre[before + 1]
      const dz = centre[after + 2] - centre[before + 2]
      const dl = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (dl > 1e-9) {
        tx = dx / dl
        ty = dy / dl
        tz = dz / dl
      }
      let x = centre[k]
      let y = centre[k + 1]
      let z = centre[k + 2]
      let nx = frame[k]
      let ny = frame[k + 1]
      let nz = frame[k + 2]
      if (state.welded && r === rows - 1) {
        // The joint: both halves take the run of the ribbon through it, so their last rows are the same row.
        const mine = (c.n - 2) * 3
        const theirs = (other.n - 2) * 3
        tx = other.p[theirs] - c.p[mine]
        ty = other.p[theirs + 1] - c.p[mine + 1]
        tz = other.p[theirs + 2] - c.p[mine + 2]
        const tl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1
        tx /= tl
        ty /= tl
        tz /= tl
        const along = face.x * tx + face.y * ty + face.z * tz
        nx = face.x - along * tx
        ny = face.y - along * ty
        nz = face.z - along * tz
        const nl = Math.sqrt(nx * nx + ny * ny + nz * nz)
        if (nl > 1e-4) {
          nx /= nl
          ny /= nl
          nz /= nl
        } else {
          // The remembered face lies along the ribbon: take the carried frame, which is never lost.
          nx = frame[k]
          ny = frame[k + 1]
          nz = frame[k + 2]
        }
      }
      const bx = ty * nz - tz * ny
      const by = tz * nx - tx * nz
      const bz = tx * ny - ty * nx

      // The frame is turned about the ribbon's run, a little more with every row, towards the face the ribbon
      // must show, and keeps that turn where nothing says otherwise:
      //  - on the paper or the floor it lies flat, either face up;
      //  - over an edge of the box it is folded along that edge, like any flat strip: on both sides of the
      //    fold its face is square to the edge as well as to its run. That still holds for the stretch it
      //    hangs free past the edge, on its way to a hand.
      let d = boxDistance(SHAPE, x, y, z, grad)
      if (d < SKIN_BAND) {
        // The curve through the chain's points cuts a corner a little where they go round one: the middle of
        // the band is kept off the box like the rest of it.
        x += grad[0] * (SKIN_BAND - d)
        y += grad[1] * (SKIN_BAND - d)
        z += grad[2] * (SKIN_BAND - d)
        d = SKIN_BAND
      }
      const g0 = Math.abs(grad[0])
      const g1 = Math.abs(grad[1])
      const g2 = Math.abs(grad[2])
      const least = Math.min(g0, g1, g2)
      if (d < 0.06 && least < 0.02 && g0 + g1 + g2 - least > 1.2) {
        // Nearest an edge, and well round it: that edge is the fold.
        edge[0] = g0 === least ? 1 : 0
        edge[1] = g0 !== least && g1 === least ? 1 : 0
        edge[2] = g0 !== least && g1 !== least ? 1 : 0
        folded = FOLD_REACH
      }
      const onBox = 1 - smooth(0.019, 0.034, d)
      const onFloor = 1 - smooth(0.012, 0.05, y - FLOOR)
      const touch = Math.max(onBox, onFloor)
      let ux = 0
      let uy = 0
      let uz = 0
      let weight = 0
      if (folded === FOLD_REACH || (folded > 0 && touch < 0.5)) {
        ux = edge[1] * tz - edge[2] * ty
        uy = edge[2] * tx - edge[0] * tz
        uz = edge[0] * ty - edge[1] * tx
        weight = 1.6 * smooth(0, 0.12, folded)
      } else if (touch > 0) {
        const g = onBox >= onFloor ? grad : UP
        const along = g[0] * tx + g[1] * ty + g[2] * tz
        ux = g[0] - along * tx
        uy = g[1] - along * ty
        uz = g[2] - along * tz
        weight = touch
      }
      folded -= detail.seg / detail.sub
      if (weight > 0 && ux * ux + uy * uy + uz * uz > 0.09) {
        let turn = Math.atan2(ux * bx + uy * by + uz * bz, ux * nx + uy * ny + uz * nz) - twist
        turn -= Math.PI * Math.round(turn / Math.PI)
        twist += turn * Math.min(1, weight * (low ? 0.5 : 0.36))
      }
      const co = Math.cos(twist)
      const si = Math.sin(twist)
      // Across the band: its run crossed with its (turned) face.
      const sx = bx * co - nx * si
      const sy = by * co - ny * si
      const sz = bz * co - nz * si

      const fromKnot = ((rows - 1 - r) * detail.seg) / detail.sub
      const width = gathered + (1 - gathered) * smooth(0, 0.16, fromKnot)
      const half = (WIDTH / 2) * 0.94 * width
      put(first + r, x, y, z, sx, sy, sz, half)
      const o = (first + r) * 6
      // A flat strip that goes over an edge at a slant is folded along the edge, not square to its own run:
      // one side of it reaches the edge before the other. Near a fold the rows are laid along the edge (their
      // ends slid along the ribbon's run, so its sides stay straight); then a row is all on one side of the
      // fold, and the band is not torn between two faces.
      const lay = foldAxis[r] > 0 ? 1 - smooth(0.05, 0.17, foldFar[r]) : 0
      if (lay > 0) {
        const a = foldAxis[r] - 1
        const across = a === 0 ? sx : a === 1 ? sy : sz
        const along = a === 0 ? tx : a === 1 ? ty : tz
        if (Math.abs(across) > 0.38) {
          // (Less so the nearer the ribbon runs to along the edge: there it is the simulation that keeps it
          // on one face.)
          const slide = Math.min(1.6, Math.max(-1.6, along / across)) * half * lay * smooth(0.38, 0.6, Math.abs(across))
          position[o] -= tx * slide
          position[o + 1] -= ty * slide
          position[o + 2] -= tz * slide
          position[o + 3] += tx * slide
          position[o + 4] += ty * slide
          position[o + 5] += tz * slide
        }
      }
      clear(o)
      clear(o + 3)

      if (i === 1 && state.welded && r === rows - 1 - detail.sub) {
        // The joint takes after the ribbon next to it, so it too comes to lie flat. (The second half is built last:
        // both have used the same face this frame.)
        const fx = nx * co + bx * si
        const fy = ny * co + by * si
        const fz = nz * co + bz * si
        // (At the same rate whatever the frame rate.)
        const blend = (fx * face.x + fy * face.y + fz * face.z < 0 ? -1 : 1) * (1 - Math.exp(-13 * dt))
        face.set(face.x + fx * blend, face.y + fy * blend, face.z + fz * blend).normalize()
      }
    }
    // Rows the chain has not grown into yet wait at the knot.
    const e = (first + rows - 1) * 6
    for (let r = rows; r < tailRows; r++) position.copyWithin((first + r) * 6, e, e + 6)
    shade(first, rows)

    // The point of the cut.
    const cut = (first + notchRows) * 6
    const v = (notchVertex + i) * 3
    for (let k = 0; k < 3; k++) {
      position[v + k] = (position[cut + k] + position[cut + 3 + k]) / 2
      normal[v + k] = normal[cut + k]
    }
  }

  const build = (dt: number) => {
    buildBow()
    buildTail(0, dt)
    buildTail(1, dt)
    aPosition.needsUpdate = true
    aNormal.needsUpdate = true
  }

  for (let i = 0; i < 4; i++) buildArm(i, 1)
  build(0)

  return {
    mesh,
    chains: tails,
    get tension() {
      return state.tension
    },
    set tension(value: number) {
      state.tension = value
    },
    get released() {
      return state.since >= 0
    },
    hold(tail, x, y, z, pull = 0) {
      if (state.since >= 0) return
      state.held[tail] = true
      state.pull[tail] = pull
      state.target[tail].set(x, y, z)
    },
    drop(tail) {
      if (state.since >= 0) return
      state.held[tail] = false
      state.pull[tail] = 0
    },
    end(tail, out) {
      return out.fromArray(tails[tail].p, 0)
    },
    release() {
      if (state.since < 0) state.since = 0
    },
    update(dt) {
      // Nothing to do once it lies still, or for a box that was opened before this screen saw it.
      if (state.still || !mesh.visible) return
      const tied = state.since < 0

      if (tied) {
        for (let i = 0; i < 2; i++) {
          const tail = tails[i]
          const anchor = (tail.n - 1) * 3
          tail.pinStart = state.held[i]
          // The paper holds a tail where it is draped, but not one that is pulled, or one on its way back.
          let astray = 0
          if (!state.held[i]) {
            const home = draped[i]
            const count = Math.min(home.n, tail.n - 1)
            // How far its points have moved since the last frame (not what the solver still pushes at them,
            // which is never quite nothing where the ribbon rests over an edge).
            const was = seen[i]
            let speed = 0
            for (let j = 0; j < count * 3; j++) {
              astray = Math.max(astray, Math.abs(home.p[j] - tail.p[j]))
              speed = Math.max(speed, Math.abs(tail.p[j] - was[j]))
            }
            was.set(tail.p)
            // (At rest for a fifth of a second, not for one frame: a swing stands still for a moment at each end.)
            state.calm[i] = speed < 0.0003 ? state.calm[i] + dt : 0
            if (!state.homing[i]) state.homing[i] = astray > 0.04
            // Drawn back, it comes to rest a centimetre or two short: where the draw and the tail's own wish to
            // slide square to the edge balance. Let go there it would swing, and have to be fetched again, for
            // ever. So the last of the way it is laid down: point by point into the drape it had, which is a
            // pose it stays in.
            if (state.homing[i] && (state.landing[i] || (astray <= 0.025 && state.calm[i] >= 0.2 && tail.n === home.n))) {
              state.landing[i] = true
              const ease = 1 - Math.exp(-dt * 20)
              for (let j = 0; j < home.n * 3; j++) {
                tail.p[j] += (home.p[j] - tail.p[j]) * ease
                tail.prev[j] = tail.p[j]
              }
              // (The simulation still tugs at it between frames; within a few millimetres it is put down.)
              if (astray < 0.006) {
                tail.p.set(home.p)
                tail.prev.set(home.p)
                state.homing[i] = state.landing[i] = false
              }
            } else if (state.homing[i]) {
              for (let j = 0; j < count; j++) {
                const k = j * 3
                const hx = home.p[k] - tail.p[k]
                const hy = home.p[k + 1] - tail.p[k + 1]
                const hz = home.p[k + 2] - tail.p[k + 2]
                // A gentle draw, however far it has to go, and a firm one over the last few centimetres:
                // with nothing holding it, the tail would rather slide square to the edge than stop short of home.
                const gain = Math.min(400, 5 / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1))
                push(tail, j, hx * gain, hy * gain, hz * gain, dt)
              }
            }
            // A tail that has lain still for three seconds, about where it is draped, is the drape: the last
            // of its settling is kept (for this box and the next), so "home" is a pose it truly stays in.
            state.lain[i] = !state.homing[i] && state.calm[i] > 0 ? state.lain[i] + dt : 0
            if (state.lain[i] > 3 && astray > 0.0005 && astray < 0.012 && tail.n === home.n) {
              home.p.set(tail.p.subarray(0, home.n * 3))
              state.lain[i] = 0
            }
          } else state.homing[i] = state.landing[i] = false
          tail.grip = state.held[i] || state.homing[i] ? 0 : 1
          // On its way back it does not swing about.
          tail.keep = state.homing[i] ? 0.95 : 0.985
          let least = 0
          if (state.held[i]) {
            state.grip[i] = Math.min(1, state.grip[i] + dt / 0.35)
            const ease = 1 - Math.exp(-dt * (4 + 24 * state.grip[i] * state.grip[i]))
            const goal = state.target[i]
            const x = tail.p[0] + (goal.x - tail.p[0]) * ease
            const y = tail.p[1] + (goal.y - tail.p[1]) * ease
            const z = tail.p[2] + (goal.z - tail.p[2]) * ease
            place(tail, 0, x, y, z)
            // A taut ribbon is as long as the way to the hand.
            const ax = x - tail.p[anchor]
            const ay = y - tail.p[anchor + 1]
            const az = z - tail.p[anchor + 2]
            least = Math.sqrt(ax * ax + ay * ay + az * az) * 1.03
          } else state.grip[i] = 0

          // Pulling an end draws ribbon out of the bow: the tail gets longer and its loop smaller.
          state.drawn[i] += (state.pull[i] - state.drawn[i]) * (1 - Math.exp(-dt * 14))
          const length = chainLength(tail)
          const want = Math.max(TAIL_LENGTH + PAYOUT * state.drawn[i], least)
          // The way to the hand may lead round the box, which is further than straight there. A held ribbon
          // never stretches: what it is drawn out beyond its length, it gets.
          const short = state.held[i] ? Math.max(0, chainSpan(tail) - length * 1.01) : 0
          feed(tail, Math.min(4 * dt, Math.max(-1.4 * dt, want - length)) + short)
          // (The left tail is tied to the right loop, as in any bow.)
          state.loop[1 - i] = 1 - TIGHTEN * state.drawn[i]
        }
      } else {
        const t = (state.since += dt)

        // The loops are pulled through the knot: a spring, cut off when they are gone.
        for (let i = 0; i < 2; i++) {
          for (let half = 0; half < 2; half++) {
            state.loopSpeed[i] += (70 * (0 - state.loop[i]) - 6 * state.loopSpeed[i]) * (dt / 2)
            state.loop[i] = Math.max(0, state.loop[i] + state.loopSpeed[i] * (dt / 2))
          }
        }
        // The knot slackens, then there is none.
        state.knot = t < 0.1 ? 1 + (0.3 * t) / 0.1 : Math.max(0, 1.3 * (1 - (t - 0.1) / 0.24))

        // What was in the loops and round the box runs out through the knot into the two halves.
        // It comes as fast as the tail takes it: a tail that is slack at the knot gets none.
        if (!state.welded) {
          for (let i = 0; i < 2; i++) {
            const tail = tails[i]
            const last = tail.n - 1
            const near = Math.max(0, last - 5)
            let rope = 0
            for (let j = near; j < last; j++) rope += tail.rest[j]
            const ox = tail.p[last * 3] - tail.p[near * 3]
            const oy = tail.p[last * 3 + 1] - tail.p[near * 3 + 1]
            const oz = tail.p[last * 3 + 2] - tail.p[near * 3 + 2]
            const drawn = Math.sqrt(ox * ox + oy * oy + oz * oz)
            const more = Math.min(RELEASE_FEED - state.fed[i], 5 * dt * smooth(0.9, 0.98, drawn / rope))
            if (more > 0) {
              feed(tail, more)
              state.fed[i] += more
            }
          }
        }

        // The bands slide up the sides, over the edges and into the knot, the back ones a moment later.
        if (!state.wrapsDone) {
          for (let i = 0; i < 4; i++) {
            const u = Math.min(1, Math.max(0, (t - (i % 2) * 0.05) / (WRAP_GONE - 0.08)))
            buildArm(i, 1 - u * u * (3 - 2 * u))
          }
          state.wrapsDone = t > WRAP_GONE
        }

        if (!state.flung && t >= FLING_AT) {
          state.flung = true
          // Satin on paper: once it runs, nothing holds it. And loose, it shows its body: it falls in curves, not in folds.
          world.rough = 0.05
          // Sliding off, it goes over edges and corners however it comes: nothing lies on the box for long now.
          world.band = 0
          for (const tail of tails) {
            tail.grip = 0
            tail.body = 0.3
            tail.curl = 0.8
            // A ribbon in the air is slowed by it: it floats down, it does not drop.
            tail.keep = 0.968
          }
          // The ends go with the hands that pulled them, or just jump if nobody did.
          tails.forEach((tail, i) => {
            const anchor = (tail.n - 1) * 3
            a3.set(tail.p[0] - tail.p[anchor], 0, tail.p[2] - tail.p[anchor + 2]).normalize()
            const hard = state.held[i] ? 1 : 0.45
            tail.pinStart = false
            kick(tail, (a3.x * 1.5 + front.x * 0.9) * hard, 0.9 * hard, (a3.z * 1.5 + front.z * 0.9) * hard, (s) => 1 - 0.75 * s)
          })
        }
        if (!state.welded && t >= WELD_AT) {
          state.welded = true
          // Nothing holds the middle now: the two halves are one ribbon, and it goes after its ends.
          for (const tail of tails) {
            tail.pinEnd = false
            kick(tail, front.x * 1.3, 1.6, front.z * 1.3, (s) => s * s)
          }
          sim.weld(0, 1)
        }
        // It is drawn off the box towards the people who pulled, and left to settle.
        const drawOff = t < WELD_AT ? 0 : 2.6 * (1 - smooth(0.9, 1.5, t))
        sim.pull[0] = front.x * drawOff
        sim.pull[2] = front.z * drawOff
        const flutter = t < FLING_AT ? 0 : 1.2 * (1 - smooth(1.4, 2.4, t))
        sim.gust[0] = right.x * flutter
        sim.gust[2] = right.z * flutter
        if (t > CALM_AFTER) {
          // The floor takes hold of it and the air goes out of it over a second, not at a stroke.
          const calm = smooth(CALM_AFTER, CALM_AFTER + 1, t)
          world.rough = 0.05 + 0.95 * calm
          tails[0].keep = tails[1].keep = 0.968 - 0.068 * calm
        }
        if (t > REST_AFTER) state.still = true
      }

      sim.step(dt)
      build(dt)
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}

/** The ribbon in the scene; the rig is moved by the box. */
export function Ribbon({ rig }: { rig: RibbonRig }): JSX.Element {
  return <primitive object={rig.mesh} />
}
