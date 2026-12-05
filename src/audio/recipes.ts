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

export const recipes: Record<string, Recipe> = { rustle, rip, zip, whack, crack, whoosh, burst, chime, thump, join }
