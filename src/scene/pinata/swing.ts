/** A swipe shorter than this, in CSS px along its path, is not a swing. */
export const MIN_SWIPE_PX = 40
/** The speed, in px per ms, that counts as a full-power swing. */
export const FULL_POWER_SPEED = 2.2

/** Speed is measured over windows of this many ms, */
const WINDOW_MS = 60
/** and never over less than this, so two samples a millisecond apart cannot fake a fast swing. */
const MIN_SPAN_MS = 30

/**
 * Turns the pointer samples of one swipe into a swing.
 *
 * `power` is the fastest stretch of the swipe over 2.2 px/ms, clamped to 0..1;
 * `dir` is the unit vector from the first sample to the last, in screen axes
 * (y down). Returns null when the path is under 40 px long.
 */
export function swipeToSwing(
  points: { x: number; y: number; t: number }[],
): { power: number; dir: [number, number] } | null {
  const n = points.length
  if (n < 2) return null

  // Length of the path up to each sample.
  const along = new Float32Array(n)
  for (let i = 1; i < n; i++) {
    along[i] = along[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
  }
  if (along[n - 1] < MIN_SWIPE_PX) return null

  let peak = 0
  let from = 0
  for (let i = 1; i < n; i++) {
    while (points[i].t - points[from].t > WINDOW_MS) from++
    if (from === i) continue
    const span = Math.max(points[i].t - points[from].t, MIN_SPAN_MS)
    peak = Math.max(peak, (along[i] - along[from]) / span)
  }

  let dx = points[n - 1].x - points[0].x
  let dy = points[n - 1].y - points[0].y
  if (Math.hypot(dx, dy) < 1) {
    // The swipe came back to where it began: use its last stroke.
    dx = points[n - 1].x - points[n - 2].x
    dy = points[n - 1].y - points[n - 2].y
  }
  const d = Math.hypot(dx, dy) || 1

  return { power: Math.min(1, peak / FULL_POWER_SPEED), dir: [dx / d, dy / d] }
}
