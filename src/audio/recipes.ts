// Synthesis recipes. Each recipe schedules nodes into a Voice and returns its duration in seconds.
// `r` is the playback rate: frequencies scale by r, durations by 1/r.

export interface Voice {
  ac: AudioContext
  out: AudioNode
  noise: AudioBuffer
  t0: number
  g: number
  r: number
  /** register a node for disconnect after the voice ends */
  add<T extends AudioNode>(n: T): T
}
export type Recipe = (v: Voice) => number

const rnd = (a: number, b: number) => a + Math.random() * (b - a)

function noiseSrc(v: Voice, dur: number) {
  const s = v.add(v.ac.createBufferSource())
  s.buffer = v.noise
  s.loop = true
  s.start(v.t0, rnd(0, 1.5))
  s.stop(v.t0 + dur + 0.05)
  return s
}
function filt(v: Voice, type: BiquadFilterType, f: number, q = 1) {
  const n = v.add(v.ac.createBiquadFilter())
  n.type = type
  n.frequency.value = f
  n.Q.value = q
  return n
}
function amp(v: Voice, peak = 1) {
  const n = v.add(v.ac.createGain())
  n.gain.value = 0
  n.connect(v.out)
  return { node: n, peak: peak * v.g }
}
/** attack/decay envelope with exponential tail */
function env(v: Voice, g: GainNode, peak: number, at: number, dec: number, start = 0) {
  const t = v.t0 + start
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(peak, t + at)
  g.gain.exponentialRampToValueAtTime(0.0001, t + at + dec)
}
function tone(v: Voice, type: OscillatorType, f0: number, f1: number, dur: number, start = 0) {
  const o = v.add(v.ac.createOscillator())
  o.type = type
  o.frequency.setValueAtTime(f0, v.t0 + start)
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, v.t0 + start + dur)
  o.start(v.t0 + start)
  o.stop(v.t0 + start + dur + 0.05)
  return o
}
function sweep(v: Voice, type: BiquadFilterType, from: number, to: number, dur: number, q: number) {
  const f = filt(v, type, from, q)
  f.frequency.setValueAtTime(from, v.t0)
  f.frequency.exponentialRampToValueAtTime(to, v.t0 + dur)
  return f
}

function noiseHit(v: Voice, type: BiquadFilterType, f0: number, f1: number, q: number, peak: number, at: number, dec: number, start = 0) {
  const d = at + dec
  const src = noiseSrc(v, d + start)
  const f = v.add(v.ac.createBiquadFilter())
  f.type = type
  f.Q.value = q
  f.frequency.setValueAtTime(f0, v.t0 + start)
  f.frequency.exponentialRampToValueAtTime(f1, v.t0 + start + d)
  const a = amp(v)
  env(v, a.node, peak * v.g, at, dec, start)
  src.connect(f).connect(a.node)
  return d + start
}

function chimeCluster(v: Voice, base: number, peak: number, start: number, dec: number) {
  const detunes = [0, 5, -7]
  detunes.forEach((c, i) => {
    const o = tone(v, 'sine', base * v.r * 2 ** (c / 1200), base * v.r * 2 ** (c / 1200), dec, start)
    const a = amp(v)
    env(v, a.node, (peak * v.g) / (1 + i * 0.3), 0.004, dec, start)
    o.connect(a.node)
  })
  return start + dec
}

const rustle: Recipe = (v) => {
  const d = 0.45 / v.r
  const src = noiseSrc(v, d)
  const bp = filt(v, 'bandpass', 3200 * v.r, 0.7)
  const a = amp(v)
  const g = a.node.gain
  g.setValueAtTime(0.0001, v.t0)
  const steps = 14
  for (let i = 1; i <= steps; i++) {
    const x = i / steps
    g.linearRampToValueAtTime(a.peak * 0.35 * rnd(0.2, 1) * Math.sin(Math.PI * x), v.t0 + d * x)
  }
  g.linearRampToValueAtTime(0.0001, v.t0 + d + 0.02)
  src.connect(bp).connect(a.node)
  return d + 0.05
}

const rip: Recipe = (v) => {
  const d = 0.35 / v.r
  const src = noiseSrc(v, d)
  const f = sweep(v, 'bandpass', 1200 * v.r, 6000 * v.r, d, 1.2)
  const a = amp(v)
  env(v, a.node, a.peak * 0.5, 0.03 / v.r, d - 0.03 / v.r)
  src.connect(f).connect(a.node)
  return d + 0.05
}

const zip: Recipe = (v) => {
  const d = 0.28 / v.r
  const src = noiseSrc(v, d)
  const f = sweep(v, 'bandpass', 900 * v.r, 7000 * v.r, d, 4)
  const a = amp(v)
  env(v, a.node, a.peak * 0.4, d * 0.7, d * 0.3)
  src.connect(f).connect(a.node)
  return d + 0.05
}

const whack: Recipe = (v) => {
  const o = tone(v, 'sine', 150 * v.r, 45 * v.r, 0.22 / v.r)
  const a = amp(v)
  env(v, a.node, a.peak * 0.9, 0.004, 0.22 / v.r)
  o.connect(a.node)
  const d = noiseHit(v, 'lowpass', 2500 * v.r, 400 * v.r, 0.7, 0.35, 0.002, 0.05 / v.r)
  return Math.max(0.27 / v.r, d) + 0.05
}

const crack: Recipe = (v) =>
  Math.max(
    noiseHit(v, 'bandpass', 4200 * v.r, 1800 * v.r, 1.5, 0.55, 0.002, 0.09 / v.r),
    noiseHit(v, 'highpass', 2500 * v.r, 2500 * v.r, 0.7, 0.25, 0.002, 0.04 / v.r, 0.03 / v.r),
  ) + 0.05

const whoosh: Recipe = (v) => {
  const d = 0.25 / v.r
  const src = noiseSrc(v, d)
  const f = sweep(v, 'bandpass', 400 * v.r, 2200 * v.r, d, 0.9)
  f.frequency.exponentialRampToValueAtTime(500 * v.r, v.t0 + d)
  const a = amp(v)
  env(v, a.node, a.peak * 0.4, d * 0.45, d * 0.55)
  src.connect(f).connect(a.node)
  return d + 0.05
}

/** A few dry ticks, thinning out: paper and paste giving way. */
function crackle(v: Voice, start: number, span: number, count: number, peak: number) {
  let end = start
  for (let i = 0; i < count; i++) {
    const x = i / count
    const at = start + span * (x * x + rnd(0, 0.5 / count))
    const f = rnd(2600, 6200) * v.r
    end = Math.max(end, noiseHit(v, 'bandpass', f, f * 0.7, 2.2, peak * (1 - 0.75 * x) * rnd(0.5, 1), 0.001, rnd(0.012, 0.03) / v.r, at))
  }
  return end
}

/** A heavier crack, for a hard blow or a shell that is nearly through: a woody knock under the snap, and it goes on splitting. */
const splinter: Recipe = (v) => {
  const o = tone(v, 'triangle', 330 * v.r, 120 * v.r, 0.09 / v.r)
  const a = amp(v)
  env(v, a.node, a.peak * 0.4, 0.003, 0.09 / v.r)
  const lp = filt(v, 'lowpass', 1400 * v.r, 0.7)
  o.connect(lp).connect(a.node)
  return (
    Math.max(
      noiseHit(v, 'bandpass', 3400 * v.r, 1300 * v.r, 1.3, 0.5, 0.002, 0.12 / v.r),
      noiseHit(v, 'highpass', 2200 * v.r, 2200 * v.r, 0.7, 0.22, 0.002, 0.05 / v.r, 0.025 / v.r),
      crackle(v, 0.06 / v.r, 0.2 / v.r, 5, 0.26),
    ) + 0.05
  )
}

/** The breath before the break: air drawn in, rising, and cut off. As long as the build-up of the burst. */
const inhale: Recipe = (v) => {
  const d = 0.42 / v.r
  const src = noiseSrc(v, d)
  const f = sweep(v, 'bandpass', 320 * v.r, 2600 * v.r, d, 1.1)
  const a = amp(v)
  const g = a.node.gain
  g.setValueAtTime(0.0001, v.t0)
  g.exponentialRampToValueAtTime(a.peak * 0.3, v.t0 + d * 0.96)
  g.linearRampToValueAtTime(0.0001, v.t0 + d + 0.015)
  src.connect(f).connect(a.node)
  // A low note rising under it.
  const o = tone(v, 'sine', 98 * v.r, 196 * v.r, d)
  const oa = amp(v)
  oa.node.gain.setValueAtTime(0.0001, v.t0)
  oa.node.gain.exponentialRampToValueAtTime(oa.peak * 0.2, v.t0 + d * 0.95)
  oa.node.gain.linearRampToValueAtTime(0.0001, v.t0 + d + 0.02)
  o.connect(oa.node)
  // The shell creaks as it goes.
  crackle(v, d * 0.35, d * 0.6, 6, 0.12)
  return d + 0.08
}

const burst: Recipe = (v) => {
  const sw = 0.5 / v.r
  const src = noiseSrc(v, sw + 0.4 / v.r)
  const f = sweep(v, 'bandpass', 500 * v.r, 5000 * v.r, sw, 0.8)
  const a = amp(v)
  const g = a.node.gain
  g.setValueAtTime(0.0001, v.t0)
  g.linearRampToValueAtTime(a.peak * 0.45, v.t0 + sw * 0.5)
  g.exponentialRampToValueAtTime(0.0001, v.t0 + sw + 0.4 / v.r)
  src.connect(f).connect(a.node)
  // The body of it: a deep drop, with an octave above that a phone's speaker can carry.
  const o = tone(v, 'sine', 84 * v.r, 28 * v.r, 0.95 / v.r)
  const sa = amp(v)
  env(v, sa.node, sa.peak * 0.68, 0.008, 0.95 / v.r)
  o.connect(sa.node)
  const o2 = tone(v, 'sine', 190 * v.r, 62 * v.r, 0.5 / v.r)
  const sa2 = amp(v)
  env(v, sa2.node, sa2.peak * 0.26, 0.006, 0.5 / v.r)
  o2.connect(sa2.node)
  // The shell itself: one dull thud of paper, then it goes on crackling as the pieces fly.
  noiseHit(v, 'lowpass', 1800 * v.r, 260 * v.r, 0.7, 0.3, 0.003, 0.16 / v.r)
  let end = Math.max(sw + 0.4 / v.r, crackle(v, 0.05 / v.r, 1.1 / v.r, 16, 0.2))
  const notes = [1046.5, 1318.5, 1568, 2093, 2637]
  notes.forEach((n, i) => {
    end = Math.max(end, chimeCluster(v, n, 0.1, (0.04 + i * 0.07) / v.r, 1.1 / v.r))
  })
  return end + 0.05
}

/**
 * The slow motion beginning: a soft chord of voices, swelling and dying
 * away, with a few small bells over it. Meant to be started at the break
 * (at full speed, so it keeps its pitch while time slows).
 */
const shimmer: Recipe = (v) => {
  const from = 0.1 / v.r
  const swell = 0.45 / v.r
  const hold = 2.3 / v.r
  // D major, open: the voices are pairs of sines a few cents apart, each with a slow vibrato.
  const chord = [293.66, 440, 587.33, 739.99, 880]
  chord.forEach((f, i) => {
    for (const cents of [-6, 7]) {
      const hz = f * v.r * 2 ** (cents / 1200)
      const o = tone(v, i < 2 ? 'triangle' : 'sine', hz, hz, swell + hold, from)
      const lfo = tone(v, 'sine', rnd(4.2, 5.6), rnd(4.2, 5.6), swell + hold, from)
      const depth = v.add(v.ac.createGain())
      depth.gain.value = hz * 0.004
      lfo.connect(depth).connect(o.frequency)
      const lp = filt(v, 'lowpass', 1500 * v.r, 0.5)
      const a = amp(v)
      const g = a.node.gain
      const peak = (0.05 * v.g) / (1 + i * 0.22)
      g.setValueAtTime(0.0001, v.t0 + from)
      g.linearRampToValueAtTime(peak, v.t0 + from + swell)
      g.exponentialRampToValueAtTime(0.0001, v.t0 + from + swell + hold)
      o.connect(lp).connect(a.node)
    }
  })
  // Small bells, scattered.
  const high = [1174.66, 1479.98, 1760, 2349.32, 2959.96]
  let end = from + swell + hold
  for (let i = 0; i < 9; i++) {
    const at = from + (0.15 + i * 0.21 + rnd(0, 0.09)) / v.r
    end = Math.max(end, bell(v, high[Math.floor(rnd(0, high.length))], 0.04 * (1 - i * 0.07), at, rnd(0.5, 0.9)))
  }
  return end + 0.1
}

const chime: Recipe = (v) => chimeCluster(v, 1318.5, 0.22, 0, 1.2 / v.r) + 0.05

const thump: Recipe = (v) => {
  const o = tone(v, 'sine', 95 * v.r, 50 * v.r, 0.18 / v.r)
  const a = amp(v)
  env(v, a.node, a.peak * 0.6, 0.006, 0.18 / v.r)
  o.connect(a.node)
  return 0.25 / v.r
}

const join: Recipe = (v) => {
  let end = 0
  ;[660, 880].forEach((f, i) => {
    const s = (i * 0.12) / v.r
    const o = tone(v, 'sine', f * v.r, f * v.r, 0.4 / v.r, s)
    const a = amp(v)
    env(v, a.node, a.peak * 0.25, 0.01, 0.4 / v.r, s)
    o.connect(a.node)
    end = s + 0.45 / v.r
  })
  return end
}

/** One struck bell: a fundamental and a few overtones, the higher ones dying first. */
function bell(v: Voice, f: number, peak: number, start: number, ring: number) {
  const partials = [
    { ratio: 1, level: 1, ring: 1 },
    { ratio: 2, level: 0.38, ring: 0.62 },
    { ratio: 3.01, level: 0.14, ring: 0.36 },
    { ratio: 4.18, level: 0.06, ring: 0.2 },
  ]
  for (const p of partials) {
    const d = (ring * p.ring) / v.r
    const o = tone(v, 'sine', f * p.ratio * v.r, f * p.ratio * v.r, d + 0.02, start)
    const a = amp(v)
    env(v, a.node, peak * p.level * v.g, 0.012, d, start)
    o.connect(a.node)
  }
  return start + ring / v.r
}

/**
 * Sleigh bells, shaken a few times and left to settle: each shake is a handful of small high
 * bells, slightly out of tune with one another, and the faint tick of the clappers.
 */
const bells: Recipe = (v) => {
  const pitches = [2637, 3136, 3520, 4186, 4699, 5274]
  const shakes = [0, 0.12, 0.23, 0.37, 0.52, 0.7, 0.92, 1.2]
  let end = 0
  shakes.forEach((at, i) => {
    const start = at / v.r
    // The shaking dies away.
    const level = 0.1 * (1 - i * 0.09) * rnd(0.7, 1)
    for (let k = 0; k < 3; k++) {
      const f = pitches[Math.floor(rnd(0, pitches.length))] * rnd(0.985, 1.015) * v.r
      const ring = rnd(0.1, 0.22) / v.r
      const o = tone(v, 'sine', f, f, ring + 0.02, start + k * 0.006)
      const a = amp(v)
      env(v, a.node, (level * v.g) / (1 + k * 0.5), 0.002, ring, start + k * 0.006)
      o.connect(a.node)
      end = Math.max(end, start + ring + 0.03)
    }
    noiseHit(v, 'highpass', 6500 * v.r, 6500 * v.r, 0.7, level * 0.3, 0.001, 0.03 / v.r, start)
  })
  return end + 0.05
}

/** A soft chord of bells for the reveal: C major, rolled from the bottom, left to ring. */
const reveal: Recipe = (v) => {
  const notes = [523.25, 659.25, 783.99, 1046.5]
  let end = bell(v, 261.63, 0.045, 0, 2.6)
  notes.forEach((f, i) => {
    end = Math.max(end, bell(v, f, 0.075 - i * 0.009, (i * 0.11) / v.r, 2.4 - i * 0.2))
  })
  return end + 0.1
}

export const recipes: Record<string, Recipe> = {
  rustle, rip, zip, whack, crack, splinter, whoosh, inhale, burst, shimmer, chime, thump, join, bells, reveal,
}
