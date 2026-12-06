import { RIBBON_THRESHOLD } from '../../../shared/rules'

/** A pull that has not been repeated for this long has been let go. */
export const PULL_STALE_MS = 450
/** What the screen shows of a pull is written again only when it has moved by this much. */
const STEP = 0.02

type Seat = 'giver' | 'recipient'
type Timer = ReturnType<typeof setTimeout>

/**
 * Takes each end's pull as it is reported (25 times a second from your own
 * hand, as often again from the room) and writes what the screen shows of it
 * far less often: when it has moved by a fiftieth, crossed the mark, or gone.
 * A pull nobody repeats is written as 0 after `PULL_STALE_MS`; one timer an
 * end does that, set again only as it runs out, not for every report.
 */
export function createPullNotes(
  write: (role: Seat, value: number) => void,
  setT: (fn: () => void, ms: number) => Timer = setTimeout,
  clearT: (t: Timer) => void = clearTimeout,
  now: () => number = Date.now,
) {
  const ends = {
    giver: { shown: 0, at: 0, timer: undefined as Timer | undefined },
    recipient: { shown: 0, at: 0, timer: undefined as Timer | undefined },
  }

  const show = (role: Seat, value: number) => {
    const end = ends[role]
    if (end.shown === value) return
    end.shown = value
    write(role, value)
  }

  const watch = (role: Seat, ms: number) => {
    const end = ends[role]
    end.timer = setT(() => {
      end.timer = undefined
      const left = PULL_STALE_MS - (now() - end.at)
      if (end.shown === 0) return
      if (left > 0) watch(role, left)
      else show(role, 0)
    }, ms)
  }

  return {
    note(role: Seat, amount: number): void {
      const end = ends[role]
      end.at = now()
      const moved = Math.abs(amount - end.shown) >= STEP - 1e-9
      const crossed = amount >= RIBBON_THRESHOLD !== end.shown >= RIBBON_THRESHOLD
      if (moved || crossed || amount === 0) show(role, amount)
      if (end.shown > 0 && end.timer === undefined) watch(role, PULL_STALE_MS)
    },
    stop(): void {
      for (const role of ['giver', 'recipient'] as const) {
        if (ends[role].timer !== undefined) clearT(ends[role].timer)
        ends[role].timer = undefined
      }
    },
  }
}
