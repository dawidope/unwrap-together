import type { TailPoint } from './protocol.ts'

/**
 * Where the end of the giver's tail of the ribbon (the left one, over the
 * box's -x face) hangs while nobody holds it, in the box's own space. The
 * drape itself is worked out by the ribbon's simulation on each screen; this
 * is that point written down for the server, whose elf takes the tail from
 * here. A test on the client (`hands.test.ts`) holds the two together.
 */
export const GIVER_TAIL_REST: TailPoint = [-0.695, 0.61, 0.254]
