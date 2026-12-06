import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { DRAPE } from '../../../shared/drapeData'
import { settleDrape } from './drape'

/**
 * `shared/drapeData.ts` is baked from the simulation, not written by hand:
 *
 *   BAKE_DRAPE=1 npx vitest run src/scene/box/drape.test.ts
 *
 * Run it after any change to how the ribbon lies on the box (ribbonSim, the
 * constants in drape.ts, the size of the box). Without BAKE_DRAPE this test
 * settles the tails again and fails if the baked drape is no longer theirs.
 */
const bake = process.env.BAKE_DRAPE === '1'

describe('the baked drape', () => {
  const settled = { high: settleDrape(false), low: settleDrape(true) }

  it.runIf(bake)('is written from the simulation', () => {
    const tier = (tails: Float32Array[]) =>
      '[\n' + tails.map((p) => `    [${Array.from(p, (v) => Number(v.toFixed(5))).join(', ')}],`).join('\n') + '\n  ]'
    const file = `// Generated: BAKE_DRAPE=1 npx vitest run src/scene/box/drape.test.ts. Do not edit by hand.

/**
 * How the two tails of the ribbon hang at rest on each tier, in the box's own
 * space: the points of each chain (x, y, z, ...), from its loose end to the
 * knot, the giver's (left) tail first. Settled by the ribbon's own simulation
 * (src/scene/box/drape.ts), so a box is mounted without running it, and the
 * server's elf knows where the tail it takes is.
 */
export const DRAPE: { high: number[][]; low: number[][] } = {
  high: ${tier(settled.high)},
  low: ${tier(settled.low)},
}
`
    writeFileSync(fileURLToPath(new URL('../../../shared/drapeData.ts', import.meta.url)), file)
  })

  it.skipIf(bake)('is the drape the tails settle into', () => {
    for (const key of ['high', 'low'] as const) {
      expect(DRAPE[key]).toHaveLength(2)
      for (let tail = 0; tail < 2; tail++) {
        const baked = DRAPE[key][tail]
        const now = settled[key][tail]
        expect(baked).toHaveLength(now.length)
        let off = 0
        for (let j = 0; j < now.length; j++) off = Math.max(off, Math.abs(baked[j] - now[j]))
        // To the millimetre. (If this fails, how the ribbon lies has changed: bake the drape again.)
        expect(off).toBeLessThan(0.001)
      }
    }
  })
})
