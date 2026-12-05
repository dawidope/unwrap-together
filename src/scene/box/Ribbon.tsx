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
import { noiseGlsl, patchStandard } from '../pinata/glsl'
import { studioAlbedo } from '../theme'
import { BOX_YAW, HULL } from './layout'
import { SKIN, createChain, createSim, fling, place, type Chain } from './ribbonSim'

const WIDTH = 0.15
const HALF = HULL.w / 2 + SKIN
/** The knot sits in the middle of the top. */
const KNOT_Y = HULL.h + SKIN + 0.004
const TAIL_POINTS = 26
const TAIL_LENGTH = 1.2
const LOOP_POINTS = 22
const KNOT_POINTS = 13
/** A loop of the bow: how far out it reaches and how high it stands. */
const LOOP = { out: 0.36, up: 0.27, lean: 0.8 }
/** The bow is this much smaller when both ends are pulled hard. */
const TIGHTEN = 0.45
/** Seconds after the release at which the ribbon has come to rest. */
const REST_AFTER = 5

const Y = new Vector3(0, 1, 0)
const t3 = new Vector3()
const s3 = new Vector3()
const n3 = new Vector3()

export type RibbonRig = {
  mesh: Mesh<BufferGeometry, MeshStandardMaterial>
  /** How hard the two ends are pulled, 0..1: the bow tightens with it. */
  tension: number
  readonly released: boolean
  /** Pulls the end of a tail (0: left, the giver's; 1: right, the recipient's) towards a point in the box's space. */
  hold(tail: number, x: number, y: number, z: number): void
  drop(tail: number): void
  /** Where the end of a tail is, in the box's space. */
  end(tail: number, out: Vector3): Vector3
  /** The knot gives: the bow unravels and the ribbon falls off the box. */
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

/**
 * The ribbon: two bands tied round the box, a bow of two loops on top, and
 * two loose tails. One mesh; its points are moved on the CPU every frame.
 * On the low tier the satin is a plain glossy material, without the sheen layer.
 */
export function createRibbon(look: Pick<Look, 'ribbon' | 'ribbonFinish'>, low = false): RibbonRig {
  // The width of the bow runs across the screen; "front" is towards the camera.
  const right = new Vector3(1, 0, 0).applyAxisAngle(Y, -BOX_YAW)
  const front = new Vector3(0, 0, 1).applyAxisAngle(Y, -BOX_YAW)

  // The four arms of the bands: from the knot to an edge of the top, then down the side to the floor.
  const arms: Chain[] = []
  const armOut: Vector3[] = []
  for (const [ax, az, lift] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0.003], [0, -1, 0.003]] as const) {
    const points: number[] = []
    for (let j = 0; j <= 9; j++) points.push((ax * HALF * j) / 9, KNOT_Y + lift, (az * HALF * j) / 9)
    for (let j = 1; j <= 15; j++) points.push(ax * (HALF + lift), Math.max(0.005, HULL.h * (1 - j / 15)), az * (HALF + lift))
    const arm = createChain(points, [-az, 0, ax])
    arm.asleep = true
    arm.pinEnd = true
    arms.push(arm)
    armOut.push(new Vector3(ax, 0, az))
  }

  // The tails start out straight from the knot and are left to settle over the edge.
  const tails: Chain[] = []
  // They fall over the two sides that face the camera, between the bands and the front corner.
  for (const [dx, dz] of [[-0.92, 0.38], [-0.38, 0.92]]) {
    const dir = new Vector3(dx, 0, dz).normalize()
    const points: number[] = []
    for (let j = 0; j < TAIL_POINTS; j++) {
      const d = (TAIL_LENGTH * j) / (TAIL_POINTS - 1)
      points.push(dir.x * d, KNOT_Y + 0.012 + d * 0.02, dir.z * d)
    }
    s3.crossVectors(Y, dir)
    tails.push(createChain(points, [s3.x, s3.y, s3.z]))
  }
  const simulate = createSim([...tails, ...arms])
  for (let i = 0; i < 240; i++) simulate(1 / 120)

  const loops = [0, 1].map(() => ({ p: new Float32Array(LOOP_POINTS * 3), side: new Float32Array(LOOP_POINTS * 3) }))
  const knot = { p: new Float32Array(KNOT_POINTS * 3), side: new Float32Array(KNOT_POINTS * 3) }

  // One strip of two vertices per point, for every piece.
  const pieces = [
    ...arms.map((c) => ({ n: c.n, p: c.p, side: c.side, width: WIDTH, tail: false })),
    ...tails.map((c) => ({ n: c.n, p: c.p, side: c.side, width: WIDTH * 0.92, tail: true })),
    ...loops.map((l) => ({ n: LOOP_POINTS, p: l.p, side: l.side, width: WIDTH * 0.95, tail: false })),
    { n: KNOT_POINTS, p: knot.p, side: knot.side, width: WIDTH * 0.62, tail: false },
  ]
  const count = pieces.reduce((sum, piece) => sum + piece.n, 0)
  const position = new Float32Array(count * 6)
  const normal = new Float32Array(count * 6)
  const uv = new Float32Array(count * 4)
  const index: number[] = []
  let at = 0
  for (const piece of pieces) {
    for (let i = 0; i < piece.n; i++) {
      const v = at + i
      // Along the ribbon, tails count the distance to their loose end; the rest is far from any end.
      const along = piece.tail ? (TAIL_LENGTH * (piece.n - 1 - i)) / (piece.n - 1) : 10
      uv.set([0, along, 1, along], v * 4)
      if (i < piece.n - 1) index.push(v * 2, v * 2 + 1, v * 2 + 2, v * 2 + 1, v * 2 + 3, v * 2 + 2)
    }
    at += piece.n
  }
  const geometry = new BufferGeometry()
  const aPosition = new BufferAttribute(position, 3).setUsage(DynamicDrawUsage)
  const aNormal = new BufferAttribute(normal, 3).setUsage(DynamicDrawUsage)
  geometry.setAttribute('position', aPosition)
  geometry.setAttribute('normal', aNormal)
  geometry.setAttribute('uv', new BufferAttribute(uv, 2))
  geometry.setIndex(index)

  const material = ribbonMaterial(look, low)
  patchStandard(material, {
    key: low ? 'box-ribbon-low' : 'box-ribbon',
    uniforms: { uWeave: { value: look.ribbonFinish === 'grosgrain' ? 1 : look.ribbonFinish === 'lame' ? 0.35 : 0 } },
    vertexPars: 'varying vec2 vRib;',
    vertexEnd: 'vRib = uv;',
    fragmentPars: `${noiseGlsl}\nvarying vec2 vRib;\nuniform float uWeave;`,
    fragment: /* glsl */ `
    {
      float across = 1.0 - abs(vRib.x * 2.0 - 1.0);
      // The swallowtail cut at the end of a tail.
      if (vRib.y < 0.085 * across) discard;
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
    loop: 1,
    loopSpeed: 0,
    knot: 1,
    /** Seconds since the release; -1 while tied. */
    since: -1,
    undone: false,
    held: [false, false],
    target: [new Vector3(), new Vector3()],
  }

  const buildBow = () => {
    for (let side = 0; side < 2; side++) {
      const out = side === 0 ? -1 : 1
      const q = state.loop
      const lean = LOOP.lean
      for (let i = 0; i < LOOP_POINTS; i++) {
        const t = i / (LOOP_POINTS - 1)
        const x = q * LOOP.out * Math.sin(Math.PI * t) * out
        const y = q * LOOP.up * (0.42 * Math.sin(2 * Math.PI * t) + 0.58 * Math.sin(Math.PI * t))
        const up = y * Math.cos(lean)
        const back = -y * Math.sin(lean)
        loops[side].p[i * 3] = right.x * x + front.x * back
        loops[side].p[i * 3 + 1] = KNOT_Y + 0.03 + up
        loops[side].p[i * 3 + 2] = right.z * x + front.z * back
        // Across the band: square to the plane of the loop.
        loops[side].side[i * 3] = front.x * Math.cos(lean)
        loops[side].side[i * 3 + 1] = Math.sin(lean)
        loops[side].side[i * 3 + 2] = front.z * Math.cos(lean)
      }
    }
    const r = 0.052 * state.knot
    for (let i = 0; i < KNOT_POINTS; i++) {
      const a = (i / (KNOT_POINTS - 1)) * Math.PI * 2
      knot.p[i * 3] = front.x * Math.sin(a) * r * 1.25
      knot.p[i * 3 + 1] = KNOT_Y + 0.045 + Math.cos(a) * r * 0.8
      knot.p[i * 3 + 2] = front.z * Math.sin(a) * r * 1.25
      knot.side[i * 3] = right.x * state.knot
      knot.side[i * 3 + 1] = 0
      knot.side[i * 3 + 2] = right.z * state.knot
    }
  }

  const buildMesh = () => {
    let v = 0
    for (const piece of pieces) {
      const { n, p, side } = piece
      const half = piece.width / 2
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1) * 3
        const b = Math.min(n - 1, i + 1) * 3
        t3.set(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2])
        s3.set(side[i * 3], side[i * 3 + 1], side[i * 3 + 2])
        // Keep the last good normal where the ribbon runs along its own width.
        if (t3.lengthSq() > 1e-10 && n3.crossVectors(s3, t3).lengthSq() > 1e-10) n3.normalize()
        else n3.set(normal[v * 6 - 6] || 0, normal[v * 6 - 5] || 1, normal[v * 6 - 4] || 0)
        const k = i * 3
        const o = v * 6
        position[o] = p[k] - s3.x * half
        position[o + 1] = p[k + 1] - s3.y * half
        position[o + 2] = p[k + 2] - s3.z * half
        position[o + 3] = p[k] + s3.x * half
        position[o + 4] = p[k + 1] + s3.y * half
        position[o + 5] = p[k + 2] + s3.z * half
        normal[o] = normal[o + 3] = n3.x
        normal[o + 1] = normal[o + 4] = n3.y
        normal[o + 2] = normal[o + 5] = n3.z
        v++
      }
    }
    aPosition.needsUpdate = true
    aNormal.needsUpdate = true
  }

  buildBow()
  buildMesh()

  return {
    mesh,
    get tension() {
      return state.tension
    },
    set tension(value: number) {
      state.tension = value
    },
    get released() {
      return state.since >= 0
    },
    hold(tail, x, y, z) {
      state.held[tail] = true
      state.target[tail].set(x, y, z)
    },
    drop(tail) {
      state.held[tail] = false
    },
    end(tail, out) {
      const c = tails[tail]
      return out.fromArray(c.p, (c.n - 1) * 3)
    },
    release() {
      if (state.since < 0) state.since = 0
    },
    update(dt) {
      if (state.since > REST_AFTER) return

      if (state.since < 0) {
        // Pulling the ends draws ribbon out of the loops.
        const want = 1 - TIGHTEN * state.tension
        state.loop += (want - state.loop) * (1 - Math.exp(-dt * 14))
      } else {
        state.since += dt
        // The loops are pulled through the knot: a spring, cut off when they are gone.
        for (let i = 0; i < 2; i++) {
          state.loopSpeed += (170 * (0 - state.loop) - 13 * state.loopSpeed) * (dt / 2)
          state.loop = Math.max(0, state.loop + state.loopSpeed * (dt / 2))
        }
        state.knot = Math.max(0, 1 - state.since / 0.16)

        if (!state.undone && state.since > 0.1) {
          state.undone = true
          // The bands spring off the top and fall away to all four sides.
          arms.forEach((arm, i) => {
            arm.asleep = false
            arm.pinStart = false
            const out = armOut[i]
            fling(arm, out.x * 2.3, 1.5, out.z * 2.3, (t) => 1.15 - t)
          })
          // The tails go with the hands that pulled them.
          tails.forEach((tail) => {
            tail.pinStart = false
            const k = (tail.n - 1) * 3
            t3.set(tail.p[k], 0, tail.p[k + 2]).normalize()
            fling(tail, t3.x * 2.6, 1.2, t3.z * 2.6, (t) => 1.1 - 0.6 * t)
          })
        }
        if (state.since > 0.55) state.held[0] = state.held[1] = false
      }

      for (let i = 0; i < 2; i++) {
        const tail = tails[i]
        const k = (tail.n - 1) * 3
        tail.pinEnd = state.held[i]
        if (state.held[i]) {
          const ease = 1 - Math.exp(-dt * 24)
          const goal = state.target[i]
          place(
            tail,
            tail.n - 1,
            tail.p[k] + (goal.x - tail.p[k]) * ease,
            tail.p[k + 1] + (goal.y - tail.p[k + 1]) * ease,
            tail.p[k + 2] + (goal.z - tail.p[k + 2]) * ease,
          )
          // A taut ribbon is as long as the way to the hand; it does not stretch like rubber.
          const reach = Math.hypot(tail.p[k] - tail.p[0], tail.p[k + 1] - tail.p[1], tail.p[k + 2] - tail.p[2])
          tail.stretch = Math.max(1, (reach * 1.04) / TAIL_LENGTH)
        } else {
          tail.stretch += (1 - tail.stretch) * (1 - Math.exp(-dt * 6))
        }
      }

      simulate(dt)
      buildBow()
      buildMesh()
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
