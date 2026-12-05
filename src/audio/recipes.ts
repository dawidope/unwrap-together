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
  const o = tone(v, 'sine', 90 * v.r, 32 * v.r, 0.7 / v.r)
  const sa = amp(v)
  env(v, sa.node, sa.peak * 0.85, 0.01, 0.7 / v.r)
  o.connect(sa.node)
  let end = sw + 0.4 / v.r
  const notes = [1046.5, 1318.5, 1568, 2093, 2637]
  notes.forEach((n, i) => {
    end = Math.max(end, chimeCluster(v, n, 0.1, (0.04 + i * 0.07) / v.r, 1.1 / v.r))
  })
  return end + 0.05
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
    const level = 0.12 * (1 - i * 0.09) * rnd(0.7, 1)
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
  let end = bell(v, 261.63, 0.07, 0, 2.6)
  notes.forEach((f, i) => {
    end = Math.max(end, bell(v, f, 0.11 - i * 0.012, (i * 0.075) / v.r, 2.4 - i * 0.2))
  })
  return end + 0.1
}

export const recipes: Record<string, Recipe> = { rustle, rip, zip, whack, crack, whoosh, burst, chime, thump, join, bells, reveal }
