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
  points: readonly { x: number; y: number; t: number }[],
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

type Sample = { x: number; y: number; t: number }

/** A finger that has moved less than this, in px, is still resting, not swiping. */
export const SWIPE_SLOP_PX = 10
/** A swipe is read at the latest this long after the finger got going, even if it stays down. */
export const SWIPE_MAX_MS = 450

/**
 * Collects the samples of one touch and decides when it has become a swing.
 *
 * People rest a finger, aim, and then whip. So the clock does not start at
 * touch-down: while the finger stays within the slop of where it came down,
 * the start of the path keeps moving up to the present. Once it leaves, the
 * swipe has 450 ms; if by then it has gone nowhere, it starts over as well.
 */
export class SwipeTracker {
  private points: Sample[] = []
  private moving = false

  begin(p: Sample): void {
    this.points = [p]
    this.moving = false
  }

  /** Adds a sample. Returns true when the swipe has had its time: call `end()` now. */
  add(p: Sample): boolean {
    const { points } = this
    if (!points.length) return false
    if (!this.moving) {
      if (Math.hypot(p.x - points[0].x, p.y - points[0].y) < SWIPE_SLOP_PX) {
        // Still resting: the swipe, when it comes, starts here and now.
        points[0] = { x: points[0].x, y: points[0].y, t: p.t }
        return false
      }
      this.moving = true
    }
    points.push(p)
    if (p.t - points[0].t <= SWIPE_MAX_MS) return false
    if (swipeToSwing(points)) return true
    this.begin(p)
    return false
  }

  /** The path so far, for the hit test. Valid until the next `begin` or `end`. */
  path(): readonly Sample[] {
    return this.points
  }

  /** Reads the swing, if the path amounts to one, and forgets the path. */
  end(): { power: number; dir: [number, number] } | null {
    const swing = swipeToSwing(this.points)
    this.points = []
    this.moving = false
    return swing
  }
}

/**
 * Whether a path of samples passes through a circle, all in the same 2D
 * units. Tests the segments between samples, not only the samples: a fast
 * flick leaves them far apart.
 */
export function pathCrossesCircle(points: readonly Sample[], cx: number, cy: number, r: number): boolean {
  const rr = r * r
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)]
    const b = points[i]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = dx * dx + dy * dy
    // The point of the segment nearest the centre.
    const k = len > 0 ? Math.min(1, Math.max(0, ((cx - a.x) * dx + (cy - a.y) * dy) / len)) : 0
    const nx = a.x + dx * k - cx
    const ny = a.y + dy * k - cy
    if (nx * nx + ny * ny <= rr) return true
  }
  return false
}
