/**
 * How a string of length `length` hangs between two points `span` apart on the level, the second
 * `rise` higher than the first (or lower, if negative): a catenary.
 *
 * Fills `out` with `count + 1` points as (x, y) pairs, x from 0 to `span` in even steps and y
 * measured from the first point. A string no longer than the straight line between the points is
 * drawn as that line. Returns the length of the curve as drawn.
 */
export function hang(span: number, rise: number, length: number, count: number, out: Float32Array): number {
  const straight = Math.hypot(span, rise)
  const taut = length <= straight * 1.0001 || span < 1e-6
  let a = 0
  let x0 = 0
  if (!taut) {
    // sinh(u) / u = k, with u = span / 2a: how much longer the string is than its span, level for level.
    const k = Math.sqrt(length * length - rise * rise) / span
    let u = Math.sqrt(6 * (k - 1))
    for (let i = 0; i < 24; i++) {
      const f = Math.sinh(u) / u - k
      const d = (Math.cosh(u) * u - Math.sinh(u)) / (u * u)
      const next = u - f / d
      if (!(next > 0)) break
      if (Math.abs(next - u) < 1e-9) {
        u = next
        break
      }
      u = next
    }
    a = span / (2 * u)
    // The lowest point of the curve, which may lie outside the two ends.
    x0 = span / 2 - a * Math.atanh(rise / length)
  }
  const base = taut ? 0 : Math.cosh(-x0 / a)
  let drawn = 0
  for (let i = 0; i <= count; i++) {
    const x = (span * i) / count
    const y = taut ? (rise * i) / count : a * (Math.cosh((x - x0) / a) - base)
    out[i * 2] = x
    out[i * 2 + 1] = y
    if (i) drawn += Math.hypot(x - out[i * 2 - 2], y - out[i * 2 - 1])
  }
  return drawn
}
