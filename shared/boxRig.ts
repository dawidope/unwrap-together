import { DRAPE } from './drapeData.ts'
import type { TailPoint } from './protocol.ts'

const mm = (v: number) => Math.round(v * 1000) / 1000

/**
 * Where the end of the giver's tail of the ribbon (the left one, over the
 * box's -x face) hangs while nobody holds it, in the box's own space: taken
 * from the baked drape, half way between the two tiers' (a screen on either
 * sees the elf take the tail from within a centimetre or two of where it
 * hangs there). The server's elf starts its hand from here.
 */
export const GIVER_TAIL_REST: TailPoint = [
  mm((DRAPE.high[0][0] + DRAPE.low[0][0]) / 2),
  mm((DRAPE.high[0][1] + DRAPE.low[0][1]) / 2),
  mm((DRAPE.high[0][2] + DRAPE.low[0][2]) / 2),
]
