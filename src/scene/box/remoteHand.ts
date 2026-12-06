/**
 * The other person's hand, as the room reports it: a point in the box's own
 * space, a few dozen times a second, over a network that delivers unevenly.
 * The reports are kept for a moment and played back a little late (a jitter
 * buffer), so the hand moves evenly between them instead of jumping from one
 * to the next. Plain numbers, nothing allocated after `createTrack`.
 */

/** Reports kept. At 25 a second that is a third of a second, more than the buffer ever waits. */
const KEPT = 8
/** With nothing new for this long the hand is gone (as long as a pull is shown without news of it). */
export const TRACK_STALE_MS = 450
/** A late report: the hand carries on at its last speed for this long, then waits. */
const CARRY_MS = 100
/** How far behind the reports the hand is shown: between these, and about a report and a half. */
const DELAY_MIN_MS = 80
const DELAY_MAX_MS = 180

export type Track = {
  /** A report: where the hand was (box space), and when it arrived (ms). */
  push(at: number, x: number, y: number, z: number): void
  /** Where the hand is shown at `now`. False if there is no hand to show. */
  sample(now: number, out: { x: number; y: number; z: number }): boolean
  /** The hand let go. */
  clear(): void
  /** How far behind the reports the hand is shown, in ms. */
  readonly delay: number
}

export function createTrack(): Track {
  const at = new Float64Array(KEPT)
  const p = new Float32Array(KEPT * 3)
  /** Reports held, oldest at `first`. */
  let count = 0
  let first = 0
  /** The usual time between reports. */
  let every = 0

  const slot = (i: number) => (first + i) % KEPT
  const delay = () => (every > 0 ? Math.min(DELAY_MAX_MS, Math.max(DELAY_MIN_MS, every * 1.6 + 16)) : 100)

  return {
    get delay() {
      return delay()
    },
    push(t, x, y, z) {
      if (count > 0) {
        const gap = t - at[slot(count - 1)]
        // After a silence it is a new hand: no line is drawn from where the old one was.
        if (gap > TRACK_STALE_MS || gap < 0) count = 0
        // (A report that is merely late says nothing about how often they come.)
        else if (gap <= 250) every = every > 0 ? every * 0.8 + gap * 0.2 : gap
      }
      if (count === KEPT) {
        first = (first + 1) % KEPT
        count--
      }
      const s = slot(count)
      at[s] = t
      p[s * 3] = x
      p[s * 3 + 1] = y
      p[s * 3 + 2] = z
      count++
    },
    sample(now, out) {
      if (count === 0) return false
      const last = slot(count - 1)
      if (now - at[last] > TRACK_STALE_MS) {
        count = 0
        return false
      }
      const t = now - delay()
      // The report before `t` and the one after it.
      let i = count - 1
      while (i > 0 && at[slot(i)] > t) i--
      const a = slot(i)
      let b = a
      let f = 0
      if (i < count - 1) {
        b = slot(i + 1)
        f = at[b] > at[a] ? Math.min(1, Math.max(0, (t - at[a]) / (at[b] - at[a]))) : 1
      } else if (count > 1) {
        // Past the last report: on from it, the way it was going, for a moment.
        const before = slot(count - 2)
        const span = at[a] - at[before]
        b = a
        if (span > 0) {
          const carried = Math.min(CARRY_MS, Math.max(0, t - at[a])) / span
          out.x = p[a * 3] + (p[a * 3] - p[before * 3]) * carried
          out.y = p[a * 3 + 1] + (p[a * 3 + 1] - p[before * 3 + 1]) * carried
          out.z = p[a * 3 + 2] + (p[a * 3 + 2] - p[before * 3 + 2]) * carried
          return true
        }
      }
      out.x = p[a * 3] + (p[b * 3] - p[a * 3]) * f
      out.y = p[a * 3 + 1] + (p[b * 3 + 1] - p[a * 3 + 1]) * f
      out.z = p[a * 3 + 2] + (p[b * 3 + 2] - p[a * 3 + 2]) * f
      return true
    },
    clear() {
      count = 0
    },
  }
}
