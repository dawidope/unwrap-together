import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { LOOKS } from '../../looks'
import { createRibbon } from './Ribbon'

describe('ribbon tails', () => {
  for (const low of [false, true]) {
    it(`after a pull and a release both tails return to rest (${low ? 'low' : 'high'} tier)`, () => {
      const rig = createRibbon(LOOKS['bone-cinnabar'], low)
      const end = new Vector3()
      const home = [0, 1].map((tail) => rig.end(tail, new Vector3()).clone())
      // Nothing moves a ribbon nobody touches: no pop on the first steps.
      for (let i = 0; i < 30; i++) rig.update(1 / 60)
      for (let tail = 0; tail < 2; tail++) expect(rig.end(tail, end).distanceTo(home[tail])).toBeLessThan(0.004)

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

      // Within four seconds each is back where it hung, held by the paper again, and still.
      for (let i = 0; i < 240; i++) rig.update(1 / 60)
      for (let tail = 0; tail < 2; tail++) {
        const chain = rig.chains[tail]
        expect(rig.end(tail, end).distanceTo(home[tail])).toBeLessThan(0.05)
        expect(chain.grip).toBe(1)
        const before = rig.end(tail, new Vector3()).clone()
        for (let i = 0; i < 30; i++) rig.update(1 / 60)
        // (Still, but for the last creep of a ribbon settling over an edge: millimetres, over seconds.)
        expect(rig.end(tail, end).distanceTo(before)).toBeLessThan(0.004)
        expect(chain.grip).toBe(1)
      }
      rig.dispose()
    })
  }
})
