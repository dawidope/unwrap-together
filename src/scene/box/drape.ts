import { FLOOR_Y } from '../GroundShadow'
import { HULL } from './layout'
import { chainLength, createChain, createSim, feed, type BoxShape, type Chain, type World } from './ribbonSim'

/**
 * The world the loose ribbon lives in, and how its two tails come to hang at
 * rest. The live ribbon (`Ribbon.tsx`) and the baking of the drape
 * (`drape.test.ts`, which writes `shared/drapeData.ts`) both take it from here,
 * so the pose that is baked is one the live tails stay in.
 */

/** The width of the ribbon. */
export const WIDTH = 0.15
/** The paper, as the ribbon feels it: its edges are a little round, so the band wraps them instead of creasing. */
export const SHAPE: BoxShape = { half: HULL.w / 2, top: HULL.h, radius: 0.02 }
/** How far off the paper the loose ribbon's points stay. */
export const SKIN = 0.014
/** Half the width of a tail: what the simulation keeps clear of an edge the tail runs along. */
export const BAND = (WIDTH / 2) * 0.94
/** Where the loose ribbon comes to rest on the floor. */
export const FLOOR = FLOOR_Y + 0.007
/** Each point of the fallen ribbon rests this much higher than the last, so it can lie across itself. */
const FLOOR_LIFT = 0.00022
/** Height at which the tails come out from under the knot. */
export const ANCHOR_Y = HULL.h + 0.034
/** A tail, from the knot to its end, while nobody pulls. */
export const TAIL_LENGTH = 1.2
/** Ribbon a full pull draws out of a loop; a pull of 1 moves the hand as far (`PULL_REACH` in hands). */
export const PAYOUT = 0.5
/** Ribbon each half gets when the knot gives: what was left in its loop and round the box. */
export const RELEASE_FEED = 0.8

/** The length of a segment of a tail on each tier (24 points at rest on the high one, 17 on the low), and the points there is room for. */
export function tailDetail(low: boolean): { seg: number; cap: number } {
  const seg = TAIL_LENGTH / (low ? 16 : 23)
  return { seg, cap: Math.ceil((TAIL_LENGTH + PAYOUT + RELEASE_FEED) / seg) + 4 }
}

/** What the tails lie on. A new object each time: the live ribbon changes its own as the opening goes on. */
export function tailWorld(): World & { rough: number; band: number } {
  return { box: SHAPE, skin: SKIN, floor: FLOOR, rough: 1, band: BAND }
}

/** Where the two halves of the fallen ribbon rest on the floor: it climbs a hair from one end to the other. */
export function liftTails(tails: Chain[], cap: number): void {
  tails[0].lift = FLOOR_LIFT
  tails[1].base = 2 * cap * FLOOR_LIFT
  tails[1].lift = -FLOOR_LIFT
}

/**
 * The two tails as they come to hang: laid out straight from the knot and
 * left to fall over the edges of the box, in the live tails' own world, until
 * nothing has moved by a thousandth of a millimetre for a second (or two
 * minutes have gone). This takes a few hundred milliseconds, so it is not run
 * when a box is mounted: it is baked (`drape.test.ts`).
 */
export function settleDrape(low: boolean): Float32Array[] {
  const { seg, cap } = tailDetail(low)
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
    const tail = createChain(points, cap, seg)
    tail.rest.fill(seg, 0, count - 1)
    tail.pinEnd = true
    tails.push(tail)
  }
  liftTails(tails, cap)
  const sim = createSim(tails, tailWorld())
  const seen = tails.map((tail) => tail.p.slice())
  /** Runs until nothing has moved for a second (or two minutes have gone). Returns how far anything went. */
  const settle = (): number => {
    const from = tails.map((tail) => tail.p.slice())
    for (let i = 1; i <= 7200; i++) {
      // (Reeled as the live tails are, to the last hair of their length.)
      for (const tail of tails) feed(tail, TAIL_LENGTH - chainLength(tail))
      sim.step(1 / 60)
      if (i % 60) continue
      let moved = 0
      tails.forEach((tail, t) => {
        for (let j = 0; j < tail.n * 3; j++) moved = Math.max(moved, Math.abs(tail.p[j] - seen[t][j]))
        seen[t].set(tail.p)
      })
      if (i >= 240 && moved < 1e-6) break
    }
    let went = 0
    tails.forEach((tail, t) => {
      for (let j = 0; j < tail.n * 3; j++) went = Math.max(went, Math.abs(tail.p[j] - from[t][j]))
    })
    return went
  }
  // First in thick air, so they fall into place without swinging; then exactly as the live tails are.
  for (const tail of tails) tail.keep = 0.93
  settle()
  for (const tail of tails) tail.keep = 0.985
  settle()
  // A mounted ribbon starts from the baked numbers alone: five decimals, and at rest (the simulation's own
  // memory of where each point was a step ago is not baked). Started like that the tails shift once more, by
  // less each time: it is done over until they stay within a fiftieth of a millimetre of where they were put.
  for (let again = 0; again < 20; again++) {
    for (const tail of tails) {
      for (let j = 0; j < tail.n * 3; j++) tail.p[j] = Math.round(tail.p[j] * 1e5) / 1e5
      tail.prev.set(tail.p)
    }
    const start = tails.map((tail) => tail.p.slice(0, tail.n * 3))
    if (settle() < 2e-5) return start
  }
  return tails.map((tail) => tail.p.slice(0, tail.n * 3))
}
