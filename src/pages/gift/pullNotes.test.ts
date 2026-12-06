import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPullNotes } from './pullNotes'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function notes() {
  const writes: [string, number][] = []
  const timers = { set: 0, cleared: 0 }
  const n = createPullNotes(
    (role, value) => writes.push([role, value]),
    (fn, ms) => { timers.set++; return setTimeout(fn, ms) },
    (t) => { timers.cleared++; clearTimeout(t) },
  )
  return { n, writes, timers }
}

describe('pull notes', () => {
  it('a steady hand, reported 25 times a second, is written once and its timer set only as it runs out', async () => {
    const { n, writes, timers } = notes()
    for (let i = 0; i < 100; i++) {
      n.note('giver', 0.7 + 0.004 * Math.sin(i))
      await vi.advanceTimersByTimeAsync(40)
    }
    expect(writes).toEqual([['giver', 0.7 + 0.004 * Math.sin(0)]])
    // Four seconds: a timer every 450 ms or so, not one (and a cancel) for each of the hundred reports.
    expect(timers.set).toBeLessThanOrEqual(12)
    expect(timers.cleared).toBe(0)
  })

  it('writes when what is shown has moved by a fiftieth, and always on the way to nothing', () => {
    const { n, writes } = notes()
    n.note('recipient', 0.5)
    n.note('recipient', 0.51)
    n.note('recipient', 0.519)
    n.note('recipient', 0.52)
    n.note('recipient', 0.505)
    n.note('recipient', 0.005)
    n.note('recipient', 0)
    n.note('recipient', 0)
    expect(writes).toEqual([['recipient', 0.5], ['recipient', 0.52], ['recipient', 0.005], ['recipient', 0]])
  })

  it('never hides which side of the mark a pull is on', () => {
    const { n, writes } = notes()
    n.note('giver', 0.795)
    n.note('giver', 0.8)
    n.note('giver', 0.805)
    n.note('giver', 0.799)
    expect(writes.map((w) => w[1])).toEqual([0.795, 0.8, 0.799])
  })

  it('a pull that is not repeated is let go after 450 ms, counted from the last report', async () => {
    const { n, writes } = notes()
    n.note('giver', 0.6)
    await vi.advanceTimersByTimeAsync(300)
    n.note('giver', 0.6)
    await vi.advanceTimersByTimeAsync(449)
    expect(writes).toEqual([['giver', 0.6]])
    await vi.advanceTimersByTimeAsync(2)
    expect(writes).toEqual([['giver', 0.6], ['giver', 0]])
    // The two ends are told apart.
    n.note('recipient', 0.3)
    n.note('giver', 0.3)
    await vi.advanceTimersByTimeAsync(200)
    n.note('giver', 0.3)
    await vi.advanceTimersByTimeAsync(300)
    expect(writes.slice(2)).toEqual([['recipient', 0.3], ['giver', 0.3], ['recipient', 0]])
  })

  it('stops its timers when the page goes', async () => {
    const { n, writes } = notes()
    n.note('giver', 0.6)
    n.stop()
    await vi.advanceTimersByTimeAsync(1000)
    expect(writes).toEqual([['giver', 0.6]])
  })
})
