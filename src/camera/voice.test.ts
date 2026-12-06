import { describe, expect, it } from 'vitest'
import {
  DUCK_DB, DUCK_FLOOR, Ducker, JitterBuffer, Level, Resampler, decodeUlaw, encodeUlawSample, shouldDuck, ulawDecode, ulawEncode, voiceRelayPlan,
} from './voice'

const sine = (rate: number, hz: number, amp: number, seconds: number) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate))

/** `x` fed to `r` in chunks of `size` (the whole of it in one by default), what came out joined. */
function chunked(r: Resampler, x: Float32Array, size = x.length): Float32Array {
  const out: number[] = []
  for (let i = 0; i < x.length; i += size) {
    const n = r.process(x.subarray(i, i + size))
    for (let k = 0; k < n; k++) out.push(r.out[k])
  }
  return Float32Array.from(out)
}

/** The amplitude of `hz` in `x` (a whole number of periods long), by one bin of a DFT. */
function amplitudeAt(x: Float32Array, rate: number, hz: number): number {
  let re = 0
  let im = 0
  for (let i = 0; i < x.length; i++) {
    re += x[i] * Math.cos((2 * Math.PI * hz * i) / rate)
    im -= x[i] * Math.sin((2 * Math.PI * hz * i) / rate)
  }
  return (2 / x.length) * Math.hypot(re, im)
}

const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length)

describe('G.711 μ-law', () => {
  it('knows the standard values', () => {
    expect(ulawEncode(0)).toBe(0xff)
    expect(ulawEncode(32_767)).toBe(0x80)
    expect(ulawEncode(-32_768)).toBe(0x00)
    expect(ulawDecode(0xff)).toBe(0)
    expect(ulawDecode(0x7f)).toBe(0)
    expect(ulawDecode(0x80)).toBe(32_124)
    expect(ulawDecode(0x00)).toBe(-32_124)
  })

  it('every byte comes back as itself (the two zeros as one)', () => {
    for (let b = 0; b < 256; b++) expect(ulawEncode(ulawDecode(b))).toBe(b === 0x7f ? 0xff : b)
  })

  it('a round trip of any 16-bit sample is within half a step of its segment', () => {
    let worst = 0
    for (let x = -32_768; x <= 32_767; x++) {
      const err = Math.abs(ulawDecode(ulawEncode(x)) - x)
      // Segment e spans 2^(e+7) - 132 and up, in steps of 2^(e+3): half a step is at most (|x| + 132) / 32.
      expect(err).toBeLessThanOrEqual((Math.abs(x) + 132) / 32)
      if (Math.abs(x) < 32_000) worst = Math.max(worst, err / (Math.abs(x) + 132))
    }
    expect(worst).toBeGreaterThan(0.02) // the bound is close, not loose
  })

  it('speech-level float samples come back at G.711 quality (about 38 dB SNR)', () => {
    const x = sine(16_000, 440, 0.3, 0.5)
    const bytes = Uint8Array.from(x, encodeUlawSample)
    const y = new Float32Array(x.length)
    decodeUlaw(bytes, y)
    const noise = rms(x.map((v, i) => v - y[i]))
    expect(20 * Math.log10(rms(x) / noise)).toBeGreaterThan(33)
    // Out of range is clipped, not wrapped.
    expect(encodeUlawSample(1.7)).toBe(encodeUlawSample(1))
    expect(encodeUlawSample(-3)).toBe(encodeUlawSample(-1))
  })
})

describe('Resampler', () => {
  it('48 kHz to 16 kHz: a third of the samples, the same tone, the same level', () => {
    const x = sine(48_000, 440, 0.5, 1)
    const y = chunked(new Resampler(48_000, 16_000), x, 128)
    expect(Math.abs(y.length - 16_000)).toBeLessThanOrEqual(2)
    const steady = y.subarray(4_000, 4_000 + 8_000) // 220 whole periods at 16 kHz
    expect(amplitudeAt(steady, 16_000, 440)).toBeCloseTo(0.5, 1)
    expect(rms(steady)).toBeCloseTo(0.5 / Math.SQRT2, 1)
  })

  it('16 kHz to 48 kHz: three times the samples, the same tone, the same level', () => {
    const x = sine(16_000, 440, 0.5, 1)
    const y = chunked(new Resampler(16_000, 48_000), x, 640)
    expect(Math.abs(y.length - 48_000)).toBeLessThanOrEqual(3)
    const steady = y.subarray(12_000, 12_000 + 24_000)
    const a = amplitudeAt(steady, 48_000, 440)
    expect(a).toBeCloseTo(0.5, 1)
    // What is left beside the tone (images of the 16 kHz steps) is small: under -40 dB of it.
    const rest = Math.sqrt(Math.max(0, rms(steady) ** 2 - a ** 2 / 2))
    expect(rest / (a / Math.SQRT2)).toBeLessThan(0.01)
  })

  it('cut into chunks or not, the output is the same', () => {
    const x = sine(48_000, 1_000, 0.4, 0.2)
    const whole = chunked(new Resampler(48_000, 16_000), x)
    const parts = chunked(new Resampler(48_000, 16_000), x, 128)
    expect(parts.length).toBe(whole.length)
    for (let i = 0; i < whole.length; i++) expect(parts[i]).toBeCloseTo(whole[i], 5)
    const odd = chunked(new Resampler(16_000, 44_100), sine(16_000, 300, 0.4, 0.2), 640)
    const oddWhole = chunked(new Resampler(16_000, 44_100), sine(16_000, 300, 0.4, 0.2))
    expect(odd.length).toBe(oddWhole.length)
    for (let i = 0; i < odd.length; i++) expect(odd[i]).toBeCloseTo(oddWhole[i], 5)
  })

  it('allocates nothing in the steady state: the same output buffer, stretch after stretch', () => {
    for (const [from, to, size] of [[48_000, 16_000, 128], [44_100, 16_000, 128], [16_000, 48_000, 640], [16_000, 44_100, 640]]) {
      const r = new Resampler(from, to)
      const x = sine(from, 440, 0.5, 2)
      // One buffer, longer than a stretch, used over and over: the length to take is given, no view is made.
      const buf = new Float32Array(size * 2).fill(9)
      let total = 0
      let out: Float32Array | null = null
      for (let i = 0; i + size <= x.length; i += size) {
        buf.set(x.subarray(i, i + size))
        const n = r.process(buf, size)
        out ??= r.out
        expect(r.out).toBe(out)
        for (let k = 0; k < n; k++) expect(Math.abs(r.out[k])).toBeLessThan(0.6) // never the 9s past `size`
        total += n
      }
      expect(Math.abs(total - (x.length * to) / from)).toBeLessThanOrEqual(3)
    }
  })

  it('keeps what 16 kHz cannot carry out (no aliasing), and copes with 44.1 kHz', () => {
    const high = chunked(new Resampler(48_000, 16_000), sine(48_000, 12_000, 0.5, 0.5), 128)
    expect(rms(high.subarray(1_000))).toBeLessThan(0.02)
    const y = chunked(new Resampler(44_100, 16_000), sine(44_100, 440, 0.5, 1), 128)
    expect(Math.abs(y.length - 16_000)).toBeLessThanOrEqual(2)
    expect(amplitudeAt(y.subarray(4_000, 12_000), 16_000, 440)).toBeCloseTo(0.5, 1)
  })
})

describe('JitterBuffer', () => {
  const RATE = 48_000
  const ms = (n: number) => (RATE * n) / 1000
  const block = (n: number, from = 0) => Float32Array.from({ length: n }, (_, i) => (from + i + 1) / 1e6)

  it('waits for ~150 ms before it plays, silent till then', () => {
    const j = new JitterBuffer(RATE)
    const out = new Float32Array(128)
    for (let i = 0; i < 3; i++) j.push(block(ms(40), i * ms(40)))
    expect(j.bufferedMs).toBe(120)
    expect(j.pull(out)).toBe(0)
    expect(out.every((v) => v === 0)).toBe(true)
    expect(j.playing).toBe(false)
    j.push(block(ms(40), 3 * ms(40)))
    expect(j.pull(out)).toBe(128)
    expect(j.playing).toBe(true)
    expect(out[0]).toBeCloseTo(1 / 1e6, 9)
    expect(out[127]).toBeCloseTo(128 / 1e6, 9)
  })

  it('runs dry: plays what is left, then silence, and waits for the target again', () => {
    const j = new JitterBuffer(RATE)
    j.push(block(ms(160) + 50))
    const out = new Float32Array(128)
    let played = 0
    while (j.bufferedMs > 0) played += j.pull(out)
    expect(played).toBe(ms(160) + 50)
    // The last pull was short: its end is silence.
    expect(j.underruns).toBe(1)
    expect(out[49]).not.toBe(0)
    expect(out.subarray(50).every((v) => v === 0)).toBe(true)
    expect(j.playing).toBe(false)
    j.push(block(ms(100)))
    expect(j.pull(out)).toBe(0)
    j.push(block(ms(60)))
    expect(j.pull(out)).toBe(128)
    expect(j.underruns).toBe(1)
  })

  it('drops the oldest when more than ~400 ms piles up, back to the target', () => {
    const j = new JitterBuffer(RATE)
    for (let i = 0; i < 10; i++) j.push(block(ms(40), i * ms(40)))
    expect(j.bufferedMs).toBe(400)
    expect(j.overflows).toBe(0)
    j.push(block(ms(40), 10 * ms(40)))
    expect(j.overflows).toBe(1)
    expect(j.bufferedMs).toBe(150)
    // What stays is the newest: the next sample out is the one 150 ms before the end.
    const out = new Float32Array(1)
    j.pull(out)
    expect(out[0]).toBeCloseTo((ms(440) - ms(150) + 1) / 1e6, 9)
  })

  it('in step with the sender, it neither runs dry nor drops anything', () => {
    const j = new JitterBuffer(RATE)
    const out = new Float32Array(128)
    let pulled = 0
    let lo = Infinity
    let hi = 0
    for (let chunk = 0; chunk < 250; chunk++) {
      j.push(block(ms(40)))
      // 40 ms of playing between two chunks, quantum by quantum.
      while (pulled < (chunk + 1) * ms(40) - ms(150)) {
        pulled += 128
        j.pull(out)
        if (j.playing) {
          lo = Math.min(lo, j.bufferedMs)
          hi = Math.max(hi, j.bufferedMs)
        }
      }
    }
    expect(j.underruns).toBe(0)
    expect(j.overflows).toBe(0)
    expect(lo).toBeGreaterThan(100)
    expect(hi).toBeLessThan(200)
  })
})

describe('Ducker and Level', () => {
  const RATE = 48_000
  const run = (d: Ducker, loud: boolean, ms: number) => {
    let g = 1
    for (let i = 0; i < (RATE * ms) / 1000; i++) g = d.next(loud)
    return g
  }

  it('goes down 10 dB fast while ducking, and back up over ~300 ms', () => {
    expect(DUCK_DB).toBe(-10)
    const d = new Ducker(RATE)
    expect(run(d, false, 100)).toBe(1)
    run(d, true, 5)
    expect(d.db).toBeCloseTo(DUCK_DB / 2, 0)
    expect(run(d, true, 10)).toBeCloseTo(10 ** (DUCK_DB / 20), 6)
    expect(run(d, true, 1000)).toBeCloseTo(0.316, 3)
    run(d, false, 150)
    expect(d.db).toBeCloseTo(DUCK_DB / 2, 0)
    expect(run(d, false, 151)).toBe(1)
  })

  it('the level jumps to a peak at once and falls back over ~150 ms', () => {
    const l = new Level(RATE)
    expect(l.feed(Float32Array.from([0.1, -0.6, 0.2]))).toBeCloseTo(0.6, 6)
    expect(l.feed(new Float32Array(RATE * 0.15))).toBeCloseTo(0.6 / Math.E, 3)
    expect(l.feed(Float32Array.from([0.9]))).toBeCloseTo(0.9, 6)
  })
})

describe('shouldDuck', () => {
  it('the far end talking alone: duck', () => {
    expect(shouldDuck(0.3, 0.01)).toBe(true)
    expect(shouldDuck(0.12, 0)).toBe(true)
    expect(shouldDuck(0.4, 0.15)).toBe(true)
  })

  it('both silent, or only noise coming in: no duck', () => {
    expect(shouldDuck(0, 0)).toBe(false)
    expect(shouldDuck(0.026, 0.005)).toBe(false) // the e2e log's "both at -18 dB" case: noise and tails
    expect(shouldDuck(DUCK_FLOOR, 0)).toBe(false)
    expect(shouldDuck(0.04, 0.003)).toBe(false)
  })

  it('this side talking, with its own voice coming back faintly (residual echo): no duck', () => {
    expect(shouldDuck(0.08, 0.4)).toBe(false)
    expect(shouldDuck(0.2, 0.3)).toBe(false)
  })

  it('both talking at once, about as loud: no duck (neither side is cut down)', () => {
    expect(shouldDuck(0.3, 0.3)).toBe(false)
    expect(shouldDuck(0.3, 0.16)).toBe(false)
  })
})

describe('voiceRelayPlan', () => {
  const base = { link: 'fallback' as const, seat: 'giver' as const, live: true, here: true, mic: { live: true, enabled: true } }

  it('on the flipbook, with a person on the other seat: hears, and sends a live mic', () => {
    expect(voiceRelayPlan(base)).toEqual({ play: true, send: true })
    expect(voiceRelayPlan({ ...base, seat: 'recipient' })).toEqual({ play: true, send: true })
  })

  it('a muted mic sends nothing, and no mic (or one that ended) neither; the other side is still heard', () => {
    expect(voiceRelayPlan({ ...base, mic: { live: true, enabled: false } })).toEqual({ play: true, send: false })
    expect(voiceRelayPlan({ ...base, mic: { live: false, enabled: true } })).toEqual({ play: true, send: false })
    expect(voiceRelayPlan({ ...base, mic: null })).toEqual({ play: true, send: false })
  })

  it('nothing when the call goes device to device, or is not on the flipbook yet, or at all', () => {
    for (const link of ['p2p', 'connecting', 'idle'] as const) expect(voiceRelayPlan({ ...base, link })).toEqual({ play: false, send: false })
  })

  it('nothing for a spectator, without a person on the other seat (away, or the elf), or after the live opening', () => {
    expect(voiceRelayPlan({ ...base, seat: null })).toEqual({ play: false, send: false })
    expect(voiceRelayPlan({ ...base, here: false })).toEqual({ play: false, send: false })
    expect(voiceRelayPlan({ ...base, live: false })).toEqual({ play: false, send: false })
  })
})
