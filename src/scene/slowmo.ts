/**
 * How fast scene time runs: 1 is real time, 0.1 is the slow motion of the
 * burst. Every animated part of a scene multiplies its time step by
 * `timeScale.value`; the audio engine reads it too (`setTimeScaleSource`).
 */
export const timeScale: { value: number } = { value: 1 }

/** A point of a slow-motion curve: `at` milliseconds from the start, time runs at `scale`. */
export type SlowMoKey = { at: number; scale: number }

/** Time drops to a tenth in 120 ms, holds for 2.4 s and comes back over 600 ms. */
export const BURST_SLOWMO: readonly SlowMoKey[] = [
  { at: 0, scale: 1 },
  { at: 120, scale: 0.1 },
  { at: 2520, scale: 0.1 },
  { at: 3120, scale: 1 },
]

/** The scale `ms` into a timeline: eased between its points, held before the first and after the last. */
export function scaleAt(timeline: readonly SlowMoKey[], ms: number): number {
  if (timeline.length === 0) return 1
  if (ms <= timeline[0].at) return timeline[0].scale
  for (let i = 1; i < timeline.length; i++) {
    const a = timeline[i - 1]
    const b = timeline[i]
    if (ms < b.at) {
      const t = (ms - a.at) / (b.at - a.at)
      return a.scale + (b.scale - a.scale) * t * t * (3 - 2 * t)
    }
  }
  return timeline[timeline.length - 1].scale
}

let run = 0

/**
 * Plays a slow-motion curve on `timeScale` in real time and resolves when it
 * is over. Starting another one takes over from the one in flight, whose
 * promise still resolves.
 */
export function playSlowMo(timeline: readonly SlowMoKey[] = BURST_SLOWMO): Promise<void> {
  const mine = ++run
  const started = performance.now()
  const end = timeline.length ? timeline[timeline.length - 1].at : 0

  return new Promise((resolve) => {
    const tick = () => {
      if (mine !== run) return resolve()
      const ms = performance.now() - started
      timeScale.value = scaleAt(timeline, ms)
      if (ms >= end) return resolve()
      requestAnimationFrame(tick)
    }
    tick()
  })
}

/** Stops any curve in flight and puts time back to real time. */
export function resetTimeScale(): void {
  run++
  timeScale.value = 1
}
