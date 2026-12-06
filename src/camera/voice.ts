/**
 * The voice through the room, for when the call cannot go device to device: the sums, kept apart from
 * the browser so they can be tested, and shared with the audio worklet that runs them (voiceWorklet.ts).
 * 16 kHz mono, G.711 μ-law (8 bits a sample, 16 KB/s), in 40 ms chunks; played back through a jitter
 * buffer that waits for ~150 ms before it plays, and never lets more than ~400 ms pile up.
 * What runs on the audio thread (the resampler, the jitter buffer, the levels) allocates nothing per
 * render quantum: its buffers are made once and written over.
 */
import type { Link, SeatRole } from './rtcLogic'

// --- when ---

/**
 * Whether this side plays the other side's voice from the room, and sends its own: only while the call
 * is on the flipbook (not device to device), between the two seat holders, with a person (not the elf)
 * on the other seat. It sends only a live mic that is not muted; muted, it sends nothing at all.
 */
export function voiceRelayPlan(o: {
  link: Link
  /** This side's seat; null for a spectator, who neither sends nor hears. */
  seat: SeatRole | null
  /** The gift is being opened live (the only time there is a call). */
  live: boolean
  /** The other seat holder is here, and is a person. */
  here: boolean
  mic: { live: boolean; enabled: boolean } | null
}): { play: boolean; send: boolean } {
  const play = o.link === 'fallback' && o.seat !== null && o.live && o.here
  return { play, send: play && !!o.mic && o.mic.live && o.mic.enabled }
}

// --- G.711 μ-law ---

const BIAS = 0x84
const CLIP = 32_635

/** One 16-bit sample (−32768..32767) to its μ-law byte. */
export function ulawEncode(pcm: number): number {
  let x = Math.round(pcm)
  const sign = x < 0 ? 0x80 : 0
  if (x < 0) x = -x
  if (x > CLIP) x = CLIP
  x += BIAS
  let exponent = 7
  for (let mask = 0x4000; (x & mask) === 0 && exponent > 0; mask >>= 1) exponent--
  const mantissa = (x >> (exponent + 3)) & 0x0f
  return ~(sign | (exponent << 4) | mantissa) & 0xff
}

const DECODE = (() => {
  const t = new Int16Array(256)
  for (let b = 0; b < 256; b++) {
    const u = ~b & 0xff
    const v = ((((u & 0x0f) << 3) + BIAS) << ((u >> 4) & 0x07)) - BIAS
    t[b] = u & 0x80 ? -v : v
  }
  return t
})()

/** One μ-law byte to its 16-bit sample. */
export function ulawDecode(byte: number): number {
  return DECODE[byte & 0xff]
}

/** A float sample (−1..1, clipped) to its μ-law byte. */
export function encodeUlawSample(s: number): number {
  return ulawEncode((s > 1 ? 1 : s < -1 ? -1 : s) * 32_767)
}

/** The first `n` μ-law bytes to float samples (−1..1), into `out` (at least as long). */
export function decodeUlaw(bytes: Uint8Array, out: Float32Array, n = bytes.length): void {
  for (let i = 0; i < n; i++) out[i] = DECODE[bytes[i]] / 32_768
}

// --- resampling ---

/** Two biquads in a row: a 4th-order Butterworth low-pass (transposed direct form II). */
class LowPass {
  /** b0 b1 b2 a1 a2 of each stage, one after the other; and each stage's two state values. */
  private readonly k = new Float64Array(10)
  private readonly z = new Float64Array(4)
  constructor(cutoff: number, rate: number) {
    const w = (2 * Math.PI * cutoff) / rate
    const cos = Math.cos(w)
    ;[0.541_196_1, 1.306_563].forEach((q, s) => {
      const alpha = Math.sin(w) / (2 * q)
      const a0 = 1 + alpha
      this.k.set([(1 - cos) / 2 / a0, (1 - cos) / a0, (1 - cos) / 2 / a0, (-2 * cos) / a0, (1 - alpha) / a0], s * 5)
    })
  }
  run(x: number): number {
    const k = this.k
    const z = this.z
    let y = x
    for (let s = 0, c = 0, d = 0; s < 2; s++, c += 5, d += 2) {
      const out = k[c] * y + z[d]
      z[d] = k[c + 1] * y - k[c + 3] * out + z[d + 1]
      z[d + 1] = k[c + 2] * y - k[c + 4] * out
      y = out
    }
    return y
  }
}

/**
 * From one sample rate to another, for speech, a stretch at a time: a low-pass below the lower rate's
 * limit (before going down, after going up), then linear interpolation. It keeps its place between
 * stretches, so a stream cut into chunks comes out as one.
 */
export class Resampler {
  /** The last stretch's output, in `out[0..count)` (count as `process` returned it); written over by the next stretch. */
  out = new Float32Array(0)
  /** Input samples per output sample. */
  private readonly step: number
  /** Where the next output sample falls, in input samples from the start of the next stretch (−1 = the last one before it). */
  private t = 0
  private prev = 0
  private readonly pre: LowPass | null
  private readonly post: LowPass | null
  private scratch = new Float32Array(0)
  /** The longest stretch the buffers are made for so far. */
  private room = 0

  constructor(from: number, to: number) {
    this.step = from / to
    const cutoff = 0.42 * Math.min(from, to)
    this.pre = from > to ? new LowPass(cutoff, from) : null
    this.post = to > from ? new LowPass(cutoff, to) : null
  }

  /**
   * Resamples the next stretch, `input[0..n)`, into `out`; returns how many samples came out (about
   * n × to / from). Allocates only for a stretch longer than any before it, never in the steady state.
   */
  process(input: Float32Array, n = input.length): number {
    if (n <= 0) return 0
    if (n > this.room) {
      this.room = n
      this.scratch = new Float32Array(this.pre ? n : 0)
      // The next output sample is at t ≥ −1, so a stretch of n gives at most (n + 1) / step + 1 of them.
      this.out = new Float32Array(Math.ceil((n + 1) / this.step) + 2)
    }
    let x = input
    if (this.pre) {
      x = this.scratch
      for (let i = 0; i < n; i++) x[i] = this.pre.run(input[i])
    }
    const out = this.out
    let k = 0
    let t = this.t
    while (t < n - 1) {
      const i = Math.floor(t)
      const f = t - i
      const a = i < 0 ? this.prev : x[i]
      const y = a + (x[i + 1] - a) * f
      out[k++] = this.post ? this.post.run(y) : y
      t += this.step
    }
    this.t = t - n
    this.prev = x[n - 1]
    return k
  }
}

// --- the jitter buffer ---

/**
 * What has come of the other side's voice and is still to be played, at the playing rate. It waits
 * until `targetMs` is in before it plays (at the start, and again whenever it runs dry: silence till
 * then), and when more than `maxMs` piles up (a burst after a stall) the oldest goes, back to `targetMs`,
 * so the delay can never grow.
 */
export class JitterBuffer {
  readonly rate: number
  private readonly ring: Float32Array
  private readonly target: number
  private readonly max: number
  private r = 0
  private n = 0
  /** Playing, or waiting for the target to be in (at the start, and after running dry). */
  playing = false
  /** Times it ran dry while playing, and times the oldest had to go. */
  underruns = 0
  overflows = 0

  constructor(rate: number, o: { targetMs?: number; maxMs?: number } = {}) {
    this.rate = rate
    this.target = Math.round((rate * (o.targetMs ?? 150)) / 1000)
    this.max = Math.max(this.target, Math.round((rate * (o.maxMs ?? 400)) / 1000))
    this.ring = new Float32Array(this.max + Math.ceil(rate / 2))
  }

  get bufferedMs(): number {
    return (this.n * 1000) / this.rate
  }

  /** Takes `x[0..n)` (all of it by default). */
  push(x: Float32Array, n = x.length): void {
    const cap = this.ring.length
    for (let i = 0; i < n; i++) {
      this.ring[(this.r + this.n) % cap] = x[i]
      if (this.n < cap) this.n++
      else this.r = (this.r + 1) % cap
    }
    if (this.n > this.max) {
      this.r = (this.r + this.n - this.target) % cap
      this.n = this.target
      this.overflows++
    }
  }

  /** Fills `out` with what is next (silence where there is nothing to play). Returns the samples of voice in it. */
  pull(out: Float32Array): number {
    if (!this.playing) {
      if (this.n < this.target) {
        out.fill(0)
        return 0
      }
      this.playing = true
    }
    const cap = this.ring.length
    const k = Math.min(this.n, out.length)
    for (let i = 0; i < k; i++) out[i] = this.ring[(this.r + i) % cap]
    this.r = (this.r + k) % cap
    this.n -= k
    if (k < out.length) {
      out.fill(0, k)
      this.underruns++
      this.playing = false
    }
    return k
  }
}

// --- the echo: this side's voice goes down while the other side's is loud ---

/** How far this side's outgoing voice goes down while the incoming one is loud. */
export const DUCK_DB = -10
/**
 * The incoming level (a peak, see `Level`) it takes to duck at all: about −26 dBFS, well over the
 * background noise a far end's gain control lifts between words.
 */
export const DUCK_FLOOR = 0.05
/** ...and how many times this side's own mic level the incoming one must be. */
export const DUCK_OVER_OWN = 2

/**
 * Whether this side's outgoing voice goes down now: only while the other side is clearly the one
 * talking, its voice playing here well above the floor and well above what this side's own mic hears.
 * So it never ducks against noise, and never against this side's own voice coming back faintly from
 * the far end (residual echo), which would otherwise make it pump in time with the round trip.
 */
export function shouldDuck(incoming: number, own: number): boolean {
  return incoming > DUCK_FLOOR && incoming > DUCK_OVER_OWN * own
}

/** A peak level that jumps up at once and falls back over about `releaseMs`: someone is talking right now. */
export class Level {
  value = 0
  private readonly fall: number
  constructor(rate: number, releaseMs = 150) {
    this.fall = Math.exp(-1 / ((rate * releaseMs) / 1000))
  }
  /** Takes the next block of samples, `block[0..n)`; returns the level after it. */
  feed(block: Float32Array, n = block.length): number {
    let peak = 0
    for (let i = 0; i < n; i++) {
      const a = Math.abs(block[i])
      if (a > peak) peak = a
    }
    this.value = Math.max(peak, this.value * this.fall ** n)
    return this.value
  }
}

/**
 * The gain on this side's outgoing voice, sample by sample: down to DUCK_DB within `attackMs` while
 * `shouldDuck` says so, back up to nothing over `releaseMs` once it does not. Echo cancellers do not
 * all hear what the page plays through Web Audio; this keeps what they miss down.
 */
export class Ducker {
  /** The gain now, in dB (0 down to DUCK_DB). */
  db = 0
  private readonly down: number
  private readonly up: number
  constructor(rate: number, o: { attackMs?: number; releaseMs?: number } = {}) {
    this.down = -DUCK_DB / ((rate * (o.attackMs ?? 10)) / 1000)
    this.up = -DUCK_DB / ((rate * (o.releaseMs ?? 300)) / 1000)
  }
  next(loud: boolean): number {
    if (loud) this.db = Math.max(DUCK_DB, this.db - this.down)
    else if (this.db < 0) this.db = Math.min(0, this.db + this.up)
    return this.db === 0 ? 1 : 10 ** (this.db / 20)
  }
}
