import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { LOOKS } from '../../looks'
import { createRibbon } from './Ribbon'

/** The furthest any point of either tail is from where it was in `was`; `was` is brought up to date. */
function moved(rig: ReturnType<typeof createRibbon>, was: Float32Array[]): number {
  let most = 0
  rig.chains.forEach((chain, t) => {
    for (let j = 0; j < chain.n * 3; j++) most = Math.max(most, Math.abs(chain.p[j] - was[t][j]))
    was[t].set(chain.p)
  })
  return most
}

describe('ribbon tails', () => {
  for (const low of [false, true]) {
    const tier = low ? 'low' : 'high'

    it(`a ribbon nobody touches does not move (${tier} tier)`, () => {
      const rig = createRibbon(LOOKS['bone-cinnabar'], low)
      const start = rig.chains.map((chain) => chain.p.slice())
      const was = rig.chains.map((chain) => chain.p.slice())
      let fastest = 0
      for (let i = 0; i < 300; i++) {
        rig.update(1 / 60)
        fastest = Math.max(fastest, moved(rig, was))
      }
      // Five seconds: no point ever faster than a twentieth of a millimetre a frame (3 mm a second), and none
      // further than a millimetre from where the baked drape put it.
      expect(fastest).toBeLessThan(5e-5)
      expect(moved(rig, start)).toBeLessThan(0.001)
      rig.dispose()
    })

    it(`after a pull and a release both tails return to rest (${tier} tier)`, () => {
      const rig = createRibbon(LOOKS['bone-cinnabar'], low)
      const end = new Vector3()
      const home = [0, 1].map((tail) => rig.end(tail, new Vector3()).clone())

      // Both ends are pulled out and down, in front of their faces, for a second, then let go.
      const hands = [new Vector3(-1.3, 0.3, 0.45), new Vector3(-0.35, 0.3, 1.3)]
      for (let i = 0; i < 60; i++) {
        for (let tail = 0; tail < 2; tail++) rig.hold(tail, hands[tail].x, hands[tail].y, hands[tail].z, 0.8)
        rig.update(1 / 60)
      }
      for (let tail = 0; tail < 2; tail++) {
        expect(rig.end(tail, end).distanceTo(hands[tail])).toBeLessThan(0.02)
        rig.drop(tail)
      }

      // Within four seconds each is back where it hung, to the millimetre, and held by the paper again.
      for (let i = 0; i < 240; i++) rig.update(1 / 60)
      for (let tail = 0; tail < 2; tail++) {
        expect(rig.end(tail, end).distanceTo(home[tail])).toBeLessThan(0.002)
        expect(rig.chains[tail].grip).toBe(1)
      }

      // And it stays: over the next five seconds what little it moves dies away (the second half second is
      // no livelier than the first), no point is ever faster than a twentieth of a millimetre a frame, none
      // ends more than two millimetres from where it was, and the paper never lets go again.
      const start = rig.chains.map((chain) => chain.p.slice())
      const was = rig.chains.map((chain) => chain.p.slice())
      const window = [0, 0]
      let fastest = 0
      for (let i = 0; i < 300; i++) {
        rig.update(1 / 60)
        const step = moved(rig, was)
        fastest = Math.max(fastest, step)
        if (i < 60) window[i < 30 ? 0 : 1] = Math.max(window[i < 30 ? 0 : 1], step)
        for (let tail = 0; tail < 2; tail++) expect(rig.chains[tail].grip).toBe(1)
      }
      expect(window[1]).toBeLessThanOrEqual(window[0] + 1e-6)
      expect(fastest).toBeLessThan(5e-5)
      expect(moved(rig, start)).toBeLessThan(0.002)
      rig.dispose()
    })
  }
})
